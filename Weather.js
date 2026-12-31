// ============================================================
// VERA — Weather.js
// Morning email weather ticker — OpenWeatherMap + Open-Meteo
//
// Script Properties required:
//   WEATHER_API_KEY — free key from openweathermap.org
//
// Config tab required:
//   weather_location — city name (e.g. "Austin, TX")
//
// Data sources:
//   9am/6pm forecast + rain chance → OWM /data/2.5/forecast (free tier)
//   Air Quality Index              → OWM /data/2.5/air_pollution (free tier)
//   UV Index                       → Open-Meteo (no key required)
// ============================================================

// AQI scale — OWM air_pollution returns 1 (Good) … 5 (Very Poor)
var AQI_LABELS = ['', 'Good',    'Fair',    'Moderate', 'Poor',    'Very Poor'];
var AQI_COLORS = ['', '#43a047', '#8bc34a', '#f9a825',  '#e53935', '#7b1fa2'  ];

// ---- Helpers ------------------------------------------------

/**
 * Maps OpenWeatherMap weather[0].main string to an emoji.
 */
function weatherEmoji_(conditionMain) {
  var map = {
    'Clear':        '☀️',
    'Clouds':       '⛅',
    'Rain':         '🌧️',
    'Drizzle':      '🌦️',
    'Thunderstorm': '⛈️',
    'Snow':         '❄️',
    'Mist':         '🌫️',
    'Smoke':        '🌫️',
    'Haze':         '🌫️',
    'Dust':         '🌫️',
    'Fog':          '🌫️',
    'Sand':         '🌫️',
    'Ash':          '🌫️',
    'Squall':       '💨',
    'Tornado':      '🌪️',
  };
  return map[conditionMain] || '🌡️';
}

// ---- API calls ----------------------------------------------

/**
 * Converts a human-readable city name (any format) to lat/lon via OWM Geocoding API.
 * Returns { lat, lon } or null on any error.
 * Accepts formats like "Austin, TX", "Austin Texas", "Austin,US", "New York City", etc.
 */
function geocodeLocation_(location, apiKey) {
  // Normalize: remove spaces after commas ("Fairfax, VA" → "Fairfax,VA")
  var compact = location.replace(/,\s+/g, ',');

  // Coordinates do not change, so this is cached across executions for 6 hours — the
  // same trade geocodePackingDestination_ (WebApp.js) already makes against the same
  // kind of lookup. It saves the 1-2 geocode fetches that precede every forecast, on
  // the morning run, the nightly run and every dashboard load.
  //
  // SUCCESSES ONLY, below. Caching a null would blind weather for six hours off one
  // transient failure, and would suppress the recordApiHealth_ failure at the bottom
  // of this function that puts the source in the "SOME DATA IS NOT LIVE" banner.
  var geoCacheKey = 'owmgeo_' + compact.toLowerCase().replace(/[^a-z0-9]/g, '_').replace(/_+/g, '_');
  try {
    var geoCached = CacheService.getScriptCache().get(geoCacheKey);
    if (geoCached) {
      try { return JSON.parse(geoCached); } catch (e_) {}
    }
  } catch (e_) {}

  // Build candidate queries to try in order:
  // 1. Normalized form (e.g. "Fairfax,VA")
  // 2. If it looks like "City,ST" (2-letter suffix, no country yet), also try "City,ST,US"
  var candidates = [compact];
  if (/^[^,]+,[A-Za-z]{2}$/.test(compact)) {
    candidates.push(compact + ',US');
  }

  for (var i = 0; i < candidates.length; i++) {
    var url = 'https://api.openweathermap.org/geo/1.0/direct?q=' +
              encodeURIComponent(candidates[i]) +
              '&limit=1&appid=' + encodeURIComponent(apiKey);
    var response = fetchWithHealth_('openweathermap', url);
    if (!response) continue;   // failure already recorded by the wrapper
    try {
      var results = JSON.parse(response.getContentText());
      if (results && results.length > 0) {
        var coords = { lat: results[0].lat, lon: results[0].lon };
        try { CacheService.getScriptCache().put(geoCacheKey, JSON.stringify(coords), 21600); } catch (e_) {}
        return coords;
      }
    } catch (e) {
      Logger.log('geocodeLocation_ parse error for "' + candidates[i] + '": ' + e.message);
      recordApiHealth_('openweathermap', false, 'geocode parse error: ' + e.message, 200);
    }
  }

  Logger.log('Geocoding: no results for "' + location + '" (tried: ' + candidates.join(', ') + ')');
  recordApiHealth_('openweathermap', false, 'no geocoding results for "' + location + '"', 200);
  return null;
}

/**
 * Calls OWM /forecast with cnt=8 (next 24 h, 3-hour intervals).
 * Geocodes the city name first to get lat/lon (OWM recommends lat/lon over q= city name).
 * Returns parsed JSON or null.
 */
// Per-execution forecast memo, KEYED BY LOCATION. GAS gives every execution a fresh
// global scope, so this lives exactly as long as one run.
//
// The morning run fetched the same forecast twice — once for the ticker
// (Code.js, getWeatherTicker_ phase) and again for the day plan
// (getWeatherSummaryForPlanning_) — a geocode AND a forecast each time, for data that
// cannot change inside six minutes against a feed with three-hour granularity.
//
// Keyed rather than single-slot because the two callers legitimately ask for DIFFERENT
// cities: on a trip day the ticker resolves the trip location while the day plan
// deliberately uses the home weather_location. A one-slot cache would hand one of them
// the other's city.
var _weatherForecastCache_ = {};

function fetchWeatherForecast_(location, apiKey) {
  // Truthy check, NOT hasOwnProperty: only successes are memoised. Caching a null
  // would turn one transient OWM failure into no weather for the rest of the
  // execution, where today the day plan's fetch retries after the ticker's failed.
  // (getWeatherTicker_'s own local cache does memoise null — that is deliberate, so
  // its home-fallback does not refetch a known failure. It is left alone.)
  if (_weatherForecastCache_[location]) return _weatherForecastCache_[location];

  var coords = geocodeLocation_(location, apiKey);
  if (!coords) return null;
  var url = 'https://api.openweathermap.org/data/2.5/forecast?' +
            'lat=' + coords.lat + '&lon=' + coords.lon +
            '&appid=' + encodeURIComponent(apiKey) +
            '&units=imperial&cnt=8';
  var response = fetchWithHealth_('openweathermap', url);
  if (!response) return null;
  try {
    var parsed = JSON.parse(response.getContentText());
    if (parsed) _weatherForecastCache_[location] = parsed;
    return parsed;
  } catch (e) {
    Logger.log('fetchWeatherForecast_ parse error: ' + e.message);
    recordApiHealth_('openweathermap', false, 'forecast parse error: ' + e.message, 200);
    return null;
  }
}

/**
 * From a 3-hour forecast list, returns the entry whose local time hour
 * is closest to targetHour (0–23). Uses the city timezone offset from OWM.
 */
function findForecastSlot_(list, targetHour, tzOffsetSec) {
  var best     = null;
  var bestDiff = 999;
  list.forEach(function(entry) {
    var localTs   = entry.dt + tzOffsetSec;
    var localHour = Math.floor((localTs % 86400 + 86400) % 86400 / 3600);
    var diff = Math.abs(localHour - targetHour);
    if (diff < bestDiff) { bestDiff = diff; best = entry; }
  });
  return best;
}

/**
 * Calls OWM /air_pollution. Returns { index, label, color } or null.
 */
function fetchAQI_(lat, lon, apiKey) {
  var url = 'https://api.openweathermap.org/data/2.5/air_pollution?lat=' +
            lat + '&lon=' + lon + '&appid=' + encodeURIComponent(apiKey);
  var response = fetchWithHealth_('openweathermap-aqi', url);
  if (!response) return null;
  try {
    var data = JSON.parse(response.getContentText());
    var idx  = (data.list && data.list[0]) ? data.list[0].main.aqi : null;
    if (!idx) {
      recordApiHealth_('openweathermap-aqi', false, 'response contained no AQI index', 200);
      return null;
    }
    return { index: idx, label: AQI_LABELS[idx] || 'Unknown', color: AQI_COLORS[idx] || '#888888' };
  } catch (e) {
    Logger.log('fetchAQI_ error: ' + e.message);
    recordApiHealth_('openweathermap-aqi', false, 'AQI parse error: ' + e.message, 200);
    return null;
  }
}

// ---- HTML builder -------------------------------------------

/**
 * Assembles the ticker <tr> row from forecast data.
 * Returns '' if no meaningful data is available.
 */
function buildTickerHtml_(slot9am, slot6pm, rainPct, aqi, awayLabel9am, awayLabel6pm) {
  var sep     = '<span style="color:rgba(201,168,76,0.6);margin:0 10px;">|</span>';
  var muted   = '#8a8a8a';   // Issue #138: a dash in grey reads as "no data", not as a value
  var parts   = [];

  // A city tag only appears when that slot is NOT the home location — the
  // absence of a tag already means "this is your default city," so a home
  // reading never gets a redundant label.
  function awayTag(label) {
    return label ? ' <span style="color:#8ab4f8;font-size:11px;">(' + escapeHtml_(label) + ')</span>' : '';
  }

  // One place all day (a stay, not a travel day): one 📍 chip in front, not a tag on each slot.
  if (awayLabel9am && awayLabel9am === awayLabel6pm) {
    parts.push('<span style="display:inline-block;background:rgba(138,180,248,0.18);color:#cfe0ff;font-size:12px;font-weight:600;border-radius:10px;padding:1px 8px;">📍 ' + escapeHtml_(awayLabel9am) + '</span>');
    awayLabel9am = awayLabel6pm = null;
  }
  if (slot9am) {
    var e9 = weatherEmoji_(slot9am.weather[0].main);
    var t9 = Math.round(slot9am.main.temp);
    parts.push(e9 + '&nbsp;<strong style="color:#ffffff;">9AM</strong>&nbsp;' + t9 + '&deg;F' + awayTag(awayLabel9am));
  }
  if (slot6pm) {
    var e6 = weatherEmoji_(slot6pm.weather[0].main);
    var t6 = Math.round(slot6pm.main.temp);
    parts.push(e6 + '&nbsp;<strong style="color:#ffffff;">6PM</strong>&nbsp;' + t6 + '&deg;F' + awayTag(awayLabel6pm));
  }

  // Issue #138: rainPct is null when no forecast slot was available. Previously
  // this defaulted to 0 and rendered "Rain 0%" — a fabricated value presented
  // as fact. Show an explicit dash instead.
  if (rainPct === null || rainPct === undefined) {
    parts.push('🌧️&nbsp;Rain&nbsp;<strong style="color:' + muted + ';">&mdash;</strong>');
  } else {
    parts.push('🌧️&nbsp;Rain&nbsp;<strong style="color:#ffffff;">' + rainPct + '%</strong>');
  }

  if (aqi) {
    parts.push('🌿&nbsp;AQI&nbsp;<strong style="color:' + aqi.color + ';">' + aqi.label + '</strong>');
  } else {
    parts.push('🌿&nbsp;AQI&nbsp;<strong style="color:' + muted + ';">&mdash;</strong>');
  }

  // UV USED TO SIT HERE, FROM OPEN-METEO. Removed, not disabled: it answered
  // HTTP 429 "Daily API request limit exceeded" to a call VERA makes about ONCE A
  // DAY, because Open-Meteo rate-limits per IP and Apps Script egresses from Google
  // ranges shared with every Apps Script project. That quota is not VERA's to spend
  // or to fix.
  //
  // The chip degrading to a dash was never the cost. The cost was recordApiHealth_
  // marking open-meteo degraded, which put a line in "SOME DATA IS NOT LIVE" every
  // single morning for a third party's shared quota — the "alarm permanently about
  // correct behaviour" failure Watchdog.js's own header warns about, on the one
  // banner that has to stay worth reading. One fewer API, one fewer failure mode.
  //
  // openweathermap has UV only on One Call 3.0, a separate subscription; the three
  // endpoints VERA uses (forecast, air_pollution, geo) do not carry it.

  if (parts.length === 0) return '';

  return (
    '<tr>' +
    '<td style="background:#0d1b3e;padding:10px 24px;border-top:1px solid rgba(201,168,76,0.25);">' +
    '<p style="margin:0;text-align:center;font-size:13px;color:#cccccc;letter-spacing:0.3px;">' +
    parts.join(sep) +
    '</p>' +
    '</td>' +
    '</tr>'
  );
}

/**
 * Issue #138: replaces the silent empty string when weather cannot be fetched.
 * The ticker vanishing entirely was indistinguishable from "weather not
 * configured" — this says plainly that the data is missing and why.
 */
function buildWeatherUnavailableHtml_(reason) {
  return (
    '<tr>' +
    '<td style="background:#0d1b3e;padding:10px 24px;border-top:1px solid rgba(201,168,76,0.25);">' +
    '<p style="margin:0;text-align:center;font-size:13px;color:#8a8a8a;letter-spacing:0.3px;">' +
    '⚠️&nbsp;Weather <strong style="color:#e8b44a;">not live</strong>' +
    (reason ? '&nbsp;&mdash;&nbsp;' + reason : '') +
    '</p>' +
    '</td>' +
    '</tr>'
  );
}

// ---- Trip-aware location resolution ---------------------------

/**
 * True if today falls within any currently-detected trip (reuses
 * getUpcomingTravel_ — the same trip detection already powering the PTO/
 * Travel tab, including its 10-min cross-request cache). Extended-family
 * trips (someone else's travel, incidentally visible on a shared calendar)
 * don't count — only Ahmed's own.
 */
function isTodayOnATrip_() {
  var cfg    = readPTOConfig_();
  var travel = getUpcomingTravel_(cfg);
  var tz     = Session.getScriptTimeZone();
  var todayStr = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  return travel.some(function(t) {
    return !t.isExtendedFamily && todayStr >= t.startDate && todayStr <= t.endDate;
  });
}

/**
 * Resolves which location's weather to show for a given hour of today,
 * while traveling: prefers a timed event whose span covers that hour (so a
 * travel day can show a different city for 9AM vs 6PM), then falls back to
 * the day's first event with any location set. Returns null (caller falls
 * back to home) if nothing usable is found.
 *
 * @param {Array}  todayEvents  From getUpcomingEvents(), already
 *                               filtered to daysUntil===0 and chronologically sorted.
 * @param {number} targetHour   0-23, local time.
 */
function resolveTripWeatherLocation_(todayEvents, targetHour) {
  function hourOf(str) {
    var t = (str || '').split(' ')[1]; // "yyyy-MM-dd HH:mm z" -> "HH:mm"
    if (!t) return null;
    var h = parseInt(t.split(':')[0], 10);
    return isNaN(h) ? null : h;
  }

  var covering = (todayEvents || []).find(function(e) {
    if (e.isAllDay || !e.location) return false;
    var startH = hourOf(e.start), endH = hourOf(e.end);
    if (startH === null || endH === null) return false;
    return startH <= targetHour && targetHour <= endH;
  });
  if (covering) return covering.location;

  var firstWithLocation = (todayEvents || []).find(function(e) { return !!e.location; });
  return firstWithLocation ? firstWithLocation.location : null;
}

/**
 * Pure: "Westmont, IL" from "644 Baltimore Ave, Westmont, IL 60559" — the "City, ST" form the
 * geocoder reads best. '' when the address has no state or province part.
 */
function wxCityState_(addr) {
  var parts = String(addr || '').split(',').map(function(s) { return s.trim(); });
  for (var i = 1; i < parts.length; i++) {
    var m = /^([A-Z]{2})(?:\s+[A-Z0-9]{3,5}(?:[- ][A-Z0-9]{3,4})?)?$/.exec(parts[i]);
    if (m && parts[i - 1] && !/^\d/.test(parts[i - 1])) return parts[i - 1] + ', ' + m[1];
  }
  return '';
}

var WX_STAY_TYPES_ = /^(hotel|arranged_stay|stay|airbnb|rental|lodging)$/i;

/**
 * Pure: the stay covering today, as "City, ST". rows: Itinerary rows (ID, Trip Key, Type,
 * Title, Date, Start, End, Location, Notes, Metadata); iso: value → 'yyyy-MM-dd'. A stay covers
 * from its Date to its checkoutDate (Metadata), or just its Date. The latest one that started wins.
 */
function wxStayCity_(rows, todayIso, iso) {
  var best = null;
  (rows || []).forEach(function(r) {
    if (!WX_STAY_TYPES_.test(String(r[2] || '').trim())) return;
    var city = wxCityState_(r[7]);
    if (!city) return;
    var from = iso(r[4]), to = from;
    try { var md = JSON.parse(String(r[9] || '{}')); if (md && md.checkoutDate) to = String(md.checkoutDate).slice(0, 10); } catch (e) {}
    if (!from || from > todayIso || to < todayIso) return;
    if (!best || from > best.from) best = { from: from, city: city };
  });
  return best ? best.city : '';
}

/** Today's stay city from the Itinerary tab, or ''. */
function wxStayToday_() {
  var sh = getSpreadsheet().getSheetByName(TABS.ITINERARY);
  if (!sh || sh.getLastRow() < 2) return '';
  var tz = Session.getScriptTimeZone();
  var iso = function(v) { return v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : String(v || '').slice(0, 10); };
  return wxStayCity_(sh.getRange(2, 1, sh.getLastRow() - 1, ITINERARY_HEADERS.length).getValues(), Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'), iso);
}

// ---- Main entry point ----------------------------------------

/**
 * Builds and returns the weather ticker <tr> HTML string.
 * Returns '' (empty string) if not configured or if any error occurs,
 * so the morning email always sends even without weather data.
 *
 * @param {Array} [todayEvents] From getUpcomingEvents() (daysUntil===0).
 *                               When today falls within a detected trip, used
 *                               to localize the 9AM/6PM slots to wherever
 *                               that day's events actually are — falling back
 *                               to the home weather_location whenever there's
 *                               no trip, no usable event location, or the
 *                               resolved location fails to geocode/forecast.
 */
function getWeatherTicker_(todayEvents) {
  try {
    var cfg      = getConfigValues();
    var home     = (cfg['weather_location'] || '').trim();
    var apiKey   = PropertiesService.getScriptProperties().getProperty('WEATHER_API_KEY');

    // Genuinely not configured — stay silent. This is the one case where an
    // empty ticker is correct, because there is nothing the user expects to see.
    if (!home || !apiKey) return '';

    var loc9am = home, loc6pm = home;
    try {
      if (isTodayOnATrip_()) {
        // No located event today (most days of a long stay): where you're sleeping. Without
        // this, a day in Westmont showed the home town's weather (#279).
        var stay = '';
        try { stay = wxStayToday_(); } catch (stErr) { stay = ''; }
        loc9am = resolveTripWeatherLocation_(todayEvents, 9)  || stay || home;
        loc6pm = resolveTripWeatherLocation_(todayEvents, 18) || stay || home;
      }
    } catch (tripErr) {
      Logger.log('getWeatherTicker_: trip-location lookup failed, using home — ' + tripErr.message);
    }

    // Memoized per-location fetch with a fallback to home if a trip location
    // fails to geocode/forecast — "location can't be extracted" degrades to
    // the same behavior as not being on a trip at all, not a blank ticker.
    var cache = {};
    function rawForecast(loc) {
      if (!cache.hasOwnProperty(loc)) cache[loc] = fetchWeatherForecast_(loc, apiKey);
      return cache[loc];
    }
    // Resolves a forecast for the requested location, falling back to home if
    // it fails — and reports which location was ACTUALLY used, so the ticker
    // never labels a home-fallback reading as if it were the trip city.
    function forecastFor(loc) {
      var f = rawForecast(loc);
      if (f) return { forecast: f, usedLoc: loc };
      if (loc === home) return { forecast: null, usedLoc: home };
      return { forecast: rawForecast(home), usedLoc: home };
    }

    var r9 = forecastFor(loc9am);
    var r6 = (loc6pm === loc9am) ? r9 : forecastFor(loc6pm);

    if (!r9.forecast && !r6.forecast) {
      // Issue #138: configured but failing. Say so instead of vanishing.
      var health = getApiHealth_('openweathermap');
      return buildWeatherUnavailableHtml_(
        health.lastError ? health.lastError.substring(0, 80) : 'forecast fetch failed'
      );
    }

    var slot9am = r9.forecast ? findForecastSlot_(r9.forecast.list, 9,  r9.forecast.city.timezone) : null;
    var slot6pm = r6.forecast ? findForecastSlot_(r6.forecast.list, 18, r6.forecast.city.timezone) : null;

    // null (not 0) when there is no slot to read a probability from — buildTickerHtml_
    // renders that as a dash rather than inventing "Rain 0%".
    var rainPct = (slot9am && slot9am.pop !== undefined && slot9am.pop !== null)
      ? Math.round(slot9am.pop * 100)
      : null;

    // AQI/UV are point-in-place metrics — tied to the 9AM location (or the
    // 6PM one if there's no 9AM slot), same single-location basis as before
    // this change on any non-trip day.
    var primary = r9.forecast || r6.forecast;
    var lat = primary.city.coord.lat;
    var lon = primary.city.coord.lon;
    var aqi = fetchAQI_(lat, lon, apiKey);

    // Only label a slot when it actually ended up somewhere other than home —
    // no tag at all already means "this is your default city."
    var awayLabel9am = (r9.usedLoc !== home) ? r9.usedLoc : null;
    var awayLabel6pm = (r6.usedLoc !== home) ? r6.usedLoc : null;

    return buildTickerHtml_(slot9am, slot6pm, rainPct, aqi, awayLabel9am, awayLabel6pm);
  } catch (e) {
    Logger.log('getWeatherTicker_ error: ' + e.message);
    recordApiHealth_('openweathermap', false, 'ticker build error: ' + e.message, 0);
    return buildWeatherUnavailableHtml_('weather lookup errored');
  }
}

// ---- Debug helper -------------------------------------------

function testWeather() {
  var todayEvents = getUpcomingEvents().filter(function(e) { return e.daysUntil === 0; });
  var ticker = getWeatherTicker_(todayEvents);
  if (!ticker) {
    Logger.log('testWeather: no ticker returned — check weather_location Config row and WEATHER_API_KEY Script Property.');
  } else {
    Logger.log('testWeather: ticker HTML length = ' + ticker.length + ' chars.');
    Logger.log(ticker);
  }
}
