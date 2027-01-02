// ============================================================
// VERA — Web App Endpoint (Phase 2)
// WebApp.js — JSON API bridge for the React dashboard
// ============================================================
//
// HOW TO DEPLOY:
//   1. In Apps Script editor: Deploy > New deployment
//   2. Type: Web App
//   3. Execute as: Me
//   4. Who has access: Anyone
//   5. Click Deploy — copy the Web App URL
//   6. Set VERA_WEB_TOKEN in Script Properties (any random string)
//      All requests must include ?token=YOUR_TOKEN
//
// GET endpoints (all operations use GET to avoid CORS preflight):
//   ?action=status               → flag counts + last run date
//   ?action=flags                → all flags
//   ?action=flags&filter=active  → unacknowledged + unresolved only
//   ?action=tasks                → open tasks
//   ?action=summaries            → summaries tab
//   ?action=acknowledge&id=FLAG-xxx
//   ?action=snooze&id=FLAG-xxx&days=2
//   ?action=resolve&id=FLAG-xxx
//   ?action=chat&message=...&session=dashboard  → VERA chat (Phase 4)
//
// POST endpoints:
//   { action: 'acknowledge'|'snooze'|'resolve', id: '...', days?: N }
//   Telegram webhook POSTs are detected automatically (no token needed)
// ============================================================

// ---- Auth ------------------------------------------------------------------

function getWebToken_() {
  return PropertiesService.getScriptProperties().getProperty('VERA_WEB_TOKEN') || '';
}

/**
 * A request is allowed when its token is the owner's shared token (VERA_WEB_TOKEN) or
 * one of a person's sign-in codes (People.js, #218). Sets who is asking (_veraWho_).
 */
function isAuthorized_(e) {
  var token = (e && e.parameter && e.parameter.token) || '';
  if (!token) return false;                               // No token = locked
  return !!veraIdentify_(token);
}

// ---- Response helpers ------------------------------------------------------

/**
 * Converts every Date in a response to "yyyy-MM-dd" before it is serialised.
 *
 * Google Sheets hands back real Date objects for anything that looks like a
 * date, and most endpoints copy cells straight into their response objects. Any
 * that reached JSON.stringify came out as "2026-09-19T04:00:00.000Z" and landed
 * on screen that way — Important Dates, Household and others.
 *
 * Fixing it here rather than in each endpoint catches the ones nobody has
 * noticed yet, and keeps new endpoints from reintroducing it. The wire format
 * stays "yyyy-MM-dd": unambiguous, sortable as text, and still parseable by
 * `new Date(...)` for the client code that does arithmetic on it. Turning it
 * into a display format here would break that; display is the browser's job.
 */
function normalizeDatesForJson_(value, depth) {
  depth = depth || 0;
  if (depth > 12) return value;                       // guard against cycles
  if (value instanceof Date) return formatDateVal_(value);
  if (Array.isArray(value)) {
    return value.map(function(v) { return normalizeDatesForJson_(v, depth + 1); });
  }
  if (value && typeof value === 'object') {
    var out = {};
    Object.keys(value).forEach(function(k) {
      out[k] = normalizeDatesForJson_(value[k], depth + 1);
    });
    return out;
  }
  return value;
}

function jsonOut_(data) {
  return ContentService
    .createTextOutput(JSON.stringify(normalizeDatesForJson_(data)))
    .setMimeType(ContentService.MimeType.JSON);
}

function errOut_(msg, code) {
  return jsonOut_({ ok: false, error: msg, code: code || 400 });
}

// ---- doGet — all operations (GET avoids CORS preflight from file://) -------

function doGet(e) {
  if (!isAuthorized_(e)) return errOut_('Unauthorized', 401);

  const action = (e.parameter && e.parameter.action) || 'status';
  const guestNo = guestGate_(_veraWho_, action);   // GuestPage.js (#261): a guest's code opens the guest page only
  if (guestNo) return errOut_(guestNo, 403);
  const id     = e.parameter && e.parameter.id;
  const days   = e.parameter && e.parameter.days;

  try {
    switch (action) {
      case 'status':      return jsonOut_(webGetStatus_());
      case 'flags':       return jsonOut_(webGetFlags_(e));
      case 'tasks':       return jsonOut_(webGetTasks_());
      case 'get_google_tasks':     return jsonOut_(webGetGoogleTasks_());
      case 'google_task_lists':    return jsonOut_(webGoogleTaskLists_());   // GoogleTasks.js (#313)
      case 'event_colors':         return jsonOut_(webEventColors_());       // Neighborhood.js (#309)
      case 'api_keys':             return jsonOut_(peopleOwnerOnly_() || webApiKeys_());   // Settings.js: which keys are set, never their values
      case 'complete_google_task': return jsonOut_(webCompleteGoogleTask_(e));
      case 'summaries':   return jsonOut_(webGetSummaries_());
      case 'acknowledge':    return jsonOut_(webAcknowledge_(id));
      case 'snooze':         return jsonOut_(webSnooze_(id, days, e.parameter.until));
      case 'resolve':        return jsonOut_(webResolve_(id));
      case 'flags_quiet':     return jsonOut_(webFlagsQuiet_());                     // FlagQuiet.js (#258)
      case 'signal_learned':  return jsonOut_(webSignalLearned_());                  // SignalLearning.js (#260)
      case 'signal_keep':     return jsonOut_(webSignalKeep_(e));
      case 'learn_forget':    return jsonOut_(webLearnForget_(e));                    // Learning.js (B1)
      case 'id_check':        return jsonOut_(webIdCheck_());                         // IdCheck.js: duplicate IDs across the tabs
      case 'id_fix':          return jsonOut_(peopleOwnerOnly_() || webIdFix_(e));
      case 'learn_task':      return jsonOut_(webLearnTask_(e));                      // Learning.js (C): a recurring task's new repeat
      case 'learn_checkin':   return jsonOut_(peopleOwnerOnly_() || webLearnCheckin_(e));   // Learning.js (B2): Move it / Not now
      case 'signal_auto':     return jsonOut_(webSignalAuto_(e));
      case 'signal_regroup':  return jsonOut_(webSignalRegroup_(e));
      case 'flag_mute':       return jsonOut_(webFlagMute_(id));
      case 'flag_unmute':     return jsonOut_(webFlagUnmute_(id));
      case 'flag_raise_held': return jsonOut_(webFlagRaiseHeld_(e.parameter.i));
      case 'onhand_used':     return jsonOut_(webOnHandSet_({ parameter: { id: id, status: 'used' } }));   // a Used it on a Use soon flag
      case 'trip_details_save': return jsonOut_(webTripDetailsSave_(e.parameter));   // TripDetails.js (#280): answered on the flag
      case 'appt_title_rename': return jsonOut_(webApptTitleRename_(e.parameter));   // ApptTitles.js (#295): rename to the standard
      case 'appt_title_skip':   return jsonOut_(webApptTitleSkip_(e.parameter));     // …or not a doctor visit
      case 'todo_event_task':   return jsonOut_(webTodoEventTask_(e.parameter));     // TodoEvents.js (#304): a to-do event → a Task
      case 'todo_event_skip':   return jsonOut_(webTodoEventSkip_(e.parameter));     // …or not a to-do
      case 'yearly_steps':      return jsonOut_(webYearlySteps_());                  // YearlySteps.js (#311): Year-end and New year lists
      case 'yearly_step_set':   return jsonOut_(webYearlyStepSet_(e.parameter));     // …tick, untick, skip
      case 'yearly_step_run':   return jsonOut_(webYearlyStepRun_(e.parameter));     // …run or dry-run an automatic job
      case 'ai_drill':          return jsonOut_(webAiDrill_());                      // AiDrill.js (#267): the monthly AI-off drill
      case 'ai_drill_set':      return jsonOut_(webAiDrillSet_(e.parameter));        // …move this month's drill to another night
      case 'ai_drill_tonight':  return jsonOut_(webAiDrillTonight_());               // …run it (or the re-test) tonight
      case 'move_check':        return jsonOut_(webMoveCheck_(e.parameter));         // MoveChecklist.js (#291): tick a line after a move
      case 'pickup_add':        return jsonOut_(webPickupAdd_(e.parameter));          // Pickups.js (#287): watch a flight someone lands on
      case 'pickup_update':     return jsonOut_(webPickupUpdate_(e.parameter));       // …who drives, customs
      case 'pickup_stop':       return jsonOut_(webPickupStop_(e.parameter));         // …stop watching, off Joint Chaos
      case 'ahead':             return jsonOut_(webAhead_());                         // Ahead.js (#269): the week and the decisions
      case 'ahead_decide':      return jsonOut_(peopleOwnerOnly_() || webAheadDecide_(e.parameter));
      case 'ahead_good_call':   return jsonOut_(peopleOwnerOnly_() || webAheadGoodCall_(e.parameter));
      case 'ahead_block':       return jsonOut_(peopleOwnerOnly_() || webAheadBlock_(e.parameter));
      case 'complete_task':         return jsonOut_(webCompleteTask_(id));
      case 'add_task':              return jsonOut_(webAddTask_(e));
      case 'update_task':           return jsonOut_(webUpdateTask_(e));
      case 'flag_to_task':          return jsonOut_(webFlagToTask_(e.parameter));   // FlagsTasks.js
      case 'flag_to_idea':          return jsonOut_(webFlagToIdea_(e.parameter));   // FlagsTasks.js: a flag kept in Ideas
      case 'flag_to_note':          return jsonOut_(peopleOwnerOnly_() || webFlagToNote_(e.parameter));   // FlagsTasks.js: a flag saved as a note (owner only, like add_note)
      case 'reopen_task':           return jsonOut_(webReopenTask_(id));            // FlagsTasks.js
      case 'shopping':        return jsonOut_(webGetShopping_());
      case 'shopping_toggle': return jsonOut_(webToggleShoppingItem_(e));
      case 'shopping_add':    return jsonOut_(webAddShoppingItem_(e));
      case 'shopping_delete': return jsonOut_(webDeleteShoppingItem_(e));
      case 'shopping_update': return jsonOut_(webUpdateShoppingItem_(e));
      case 'shopping_move':   return jsonOut_(webShoppingMove_(e));                   // Learning.js: to the store you usually buy it at
      case 'projects':              return jsonOut_(webGetProjects_());
      case 'create_project':        return jsonOut_(webCreateProject_(e));
      case 'complete_project_task': return jsonOut_(webCompleteProjectTask_(e.parameter.row));
      case 'add_project_task':      return jsonOut_(webAddProjectTask_(e));
      case 'update_project_task':   return jsonOut_(webUpdateProjectTask_(e));
      case 'delete_project_task':   return jsonOut_(webDeleteProjectTask_(e));
      case 'close_project':         return jsonOut_(webCloseProject_(e));
      case 'set_project_owner':     return jsonOut_(webSetProjectOwner_(e));
      case 'set_project_target':    return jsonOut_(webSetProjectTarget_(e));
      case 'set_project_context':   return jsonOut_(webSetProjectContext_(e));
      case 'reorder_project_tasks': return jsonOut_(webReorderProjectTasks_(e));
      case 'goals':        return jsonOut_(webGetGoals_());
      case 'add_goal':    return jsonOut_(webAddGoal_(e));
      case 'update_goal': return jsonOut_(webUpdateGoal_(e));
      case 'delete_goal': return jsonOut_(webDeleteGoal_(e));
      case 'interests':        return jsonOut_(webGetInterests_());
      case 'interests_add':    return jsonOut_(webAddInterest_(e));
      case 'interests_delete': return jsonOut_(webDeleteInterest_(e));
      case 'pto':                   return jsonOut_(webGetPTO_());
      case 'pto_strategy':          return jsonOut_(webPtoStrategy_(e.parameter));   // PTOStrategy.js (#248)
      case 'pto_close':             return jsonOut_(webPtoClose_(e.parameter));      // PTOYear.js: last year's close / December preview
      case 'pto_days_off':          return jsonOut_(webPtoDaysOff_());               // DaysOff.js: both of you, next 6 months
      case 'debug_calendars':       return jsonOut_(webDebugCalendars_());
      case 'pto_trigger_buffer':    return jsonOut_(webTriggerBuffer_(e));
      case 'budget':                return jsonOut_(webGetBudget_());
      case 'budget_tracker':        return jsonOut_(webGetTrackerBudget_());
      case 'budget_model':          return jsonOut_(webGetBudgetModel_()); // Budget.js — reads Household Split by label (writes go through budget_write)
      case 'debug_tracker':         return jsonOut_(webDebugTracker_());
      case 'debug_slack':           return jsonOut_(webDebugSlack_());
      case 'debug_api_health':      return jsonOut_(webDebugApiHealth_());
      case 'maps_browser_key':      return jsonOut_(webMapsBrowserKey_());
      case 'system_documents':      return jsonOut_(webSystemDocuments_());  // System.js
      case 'system_api_health':     return jsonOut_(webSystemApiHealth_());  // System.js
      case 'whoami':                return jsonOut_(webWhoami_(e));         // People.js (#218); dash= for the first page (#261)
      case 'guest_home':            return jsonOut_(webGuestHome_(e));      // GuestPage.js (#261): a guest's page, or the owner's preview (as=)
      case 'guest_tick':            return jsonOut_(webGuestTick_(e));      // GuestPage.js: a sitter's job ticked
      case 'people_list':           return jsonOut_(webPeopleList_());      // People.js (#218), owner only
      case 'home_nightly':          return jsonOut_(webHomeNightly_());   // the full Home's System health tile
      case 'agent_health':          return jsonOut_(webAgentHealth_({ refresh: (e.parameter || {}).refresh === '1' }));  // AgentHealth.js (#247)
      case 'trip_id_check':         return jsonOut_(webTripIdCheck_());   // TripIds.js (#239): read only
      case 'trip_orphans':          return jsonOut_(webTripOrphans_());   // TripIds.js: keys that name no trip, read only
      case 'script_props':          return jsonOut_(webScriptProps_());   // ScriptProps.js: names only, owner
      case 'ai_settings':           return jsonOut_(webAiSettings_());    // AiGateway.js: System › AI (owner)
      case 'ai_busy':               return jsonOut_(webAiBusy_());        // AiSwitch.js: what is running or due (owner)
      case 'set_trip_working':      return jsonOut_(webSetTripWorking_(e.parameter));   // WorkTrips.js: who works on a Working/Business Trip
      case 'update_tracker_entry':  return jsonOut_(webUpdateTrackerEntry_(e));
      case 'bills':                 return jsonOut_(webGetBills_());
      case 'bill_estimates':        return jsonOut_(webBillEstimates_());
      case 'bills_toggle':          return jsonOut_(webToggleBill_(e));
      case 'calendar_bills':          return jsonOut_(webGetCalendarBills_());
      case 'bills_toggle_cal':        return jsonOut_(webToggleCalBill_(e));
      case 'bills_sync_transactions': return jsonOut_(webSyncBillsFromTransactions_(e.parameter));
      case 'tx_list':                 return jsonOut_(webGetTxList_());
      case 'recent_transactions':     return jsonOut_(webGetRecentTransactions_());
      case 'dest_weather':            return jsonOut_(webGetDestWeather_(e));
      case 'get_flight_insights':     return jsonOut_(webGetFlightInsights_(e));
      case 'airport_countries':       return jsonOut_(webAirportCountries_(e)); // travel card: which legs cross a border
      case 'airport_drive':           return jsonOut_(webAirportDrive_(e.parameter)); // AirportDrive.js — typical traffic to/from the airport at that hour
      case 'cashflow':                return jsonOut_(webGetCashflow_(e));
      case 'bills_schedule':          return jsonOut_(webGetBillsSchedule_()); // BillSchedule.js — tracker amounts + VERA's Bill Schedule
      case 'bills_reconcile':         return jsonOut_(webGetBillsReconcile_(e));
      case 'budget_actuals':          return jsonOut_(webGetBudgetActuals_(e)); // plan vs actual per Budget line, from the uploads
      case 'gift_cards':              return jsonOut_(webGetGiftCards_());    // GiftCards.js — Home Front › Savings › Gift cards (numbers masked)
      case 'gc_nudges':               return jsonOut_(webGcNudges_());        // GiftCards.js — balance per store, for the grocery run, the list and Which card
      case 'airport_ride':            return jsonOut_(webAirportRide_(e.parameter));   // AirportRide.js — drive & park, Uber or dropped off, for a trip from a home airport
      case 'drive_check':             return jsonOut_(webDriveCheck_());               // DriveSave.js — can VERA save to its Drive folders? (owner)
      case 'drive_setup':             return jsonOut_(webDriveSetup_());               // DriveSave.js — make the upload folders (owner)
      case 'ar_spot_photo':           return jsonOut_(webArSpotPhoto_(e.parameter));   // AirportRide.js — the photo of where you parked
      case 'subscriptions':           return jsonOut_(webGetSubscriptions_()); // Subscriptions.js — Home Front › Subscriptions: costs, card credits, Verizon perks, end dates
      case 'homes':                   return jsonOut_(hmForViewer_(webGetHomes_()));
      case 'pickups':                 return jsonOut_(webGetPickups_());   // Pickups.js (#287)
      case 'home_sheet':              return jsonOut_(webGetHomeSheet_(e));                 // Homes.js: a home's own cheat sheet
      case 'neighborhoods':           return jsonOut_(webGetNeighborhoods_());              // Neighborhoods.js (#273): a profile per community // Homes.js — Household › Homes (#271): a profile per property
      case 'eyes':                    return jsonOut_(webGetEyes_()); // Eyes.js — Health › Care › Eyes: glasses and contacts prescriptions, usual brands, orders, supply
      case 'eye_photo':               return jsonOut_(webEyePhoto_(e));
      case 'coverage':                return jsonOut_(webGetCoverage_()); // Coverage.js — Health › Care › Coverage: cards (from the cheat sheet), covered, FSA questions, perks
      case 'checkin':                 return jsonOut_(webGetCheckin_()); // FinSummary.js — the Summary page and the quarterly check-in
      case 'phone_plan':              return jsonOut_(webGetPhonePlan_()); // PhonePlan.js — reads the phone tracker
      case 'phone_bill_next':         return jsonOut_(webPhoneBillNext_());   // PhonePlan.js — the next bill to write and last month's choice
      case 'trip_tell':               return jsonOut_(webTripTell_(e.parameter || {}));   // TripTell.js — a trip's People to tell
      case 'employers':               return jsonOut_(webEmployers_());       // Employers.js — Career › Employer profiles: jobs, their CONFIG values, paydays, links
      case 'work_days':               return jsonOut_(webWorkDays_());        // WorkDays.js — office or home days: today, Did you go?, the weeks
      case 'tx_aliases':              return jsonOut_(webGetTxAliases_());
      case 'set_tx_alias':            return jsonOut_(webSetTxAlias_(e));
      case 'recipes':               return jsonOut_(webGetRecipes_());
      case 'recipe_to_shopping':    return jsonOut_(webRecipeToShopping_(e));
      case 'recipe_photos':         return jsonOut_(webRecipePhotos_());
      case 'meal_plan':             return jsonOut_(webGetMealPlan_(e));
      case 'set_meal':              return jsonOut_(webSetMeal_(e));
      case 'update_meal_status':    return jsonOut_(webUpdateMealStatus_(e));
      case 'suggest_meals':         return jsonOut_(webSuggestMeals_(e));
      // Meal Plan on hand (OnHand.js)
      case 'suggest_week':          return jsonOut_(webSuggestWeek_(e));
      case 'meal_cook':             return jsonOut_(webMealCook_(e));
      case 'meal_extras':           return jsonOut_(webMealExtras_(e));
      case 'made_extra':            return jsonOut_(webMadeExtra_(e));
      case 'onhand_add':            return jsonOut_(webOnHandAdd_(e));
      case 'onhand_set':            return jsonOut_(webOnHandSet_(e));
      case 'move_meal':             return jsonOut_(webMoveMeal_(e));
      case 'meal_ingredients':      return jsonOut_(webMealIngredients_(e));   // MealBoard.js: the week's shopping, by store
      case 'takeouts':              return jsonOut_(webGetTakeouts_());
      case 'homesteward':           return jsonOut_(webGetHomesteward_());
      case 'homesteward_service':   return jsonOut_(webRecordService_(e));
      case 'home_item_links':       return jsonOut_(webHomeItemLinks_(e));     // HomeSteward.js
      case 'update_home_item':      return jsonOut_(webUpdateHomeItem_(e));    // HomeSteward.js: edit an item in place
      case 'home_item_snooze':      return jsonOut_(webHomeItemSnooze_(e));    // HomeSteward.js
      case 'tech_item_save':        return jsonOut_(webTechItemSave_(e));      // TechGear.js
      case 'tech_support_lookup':   return jsonOut_(webTechSupportLookup_(e)); // TechGear.js
      case 'ideas':                 return jsonOut_(webGetIdeas_());
      case 'add_idea':              return jsonOut_(webAddIdea_(e));
      case 'update_idea':           return jsonOut_(webUpdateIdea_(e));
      case 'delete_idea':           return jsonOut_(webDeleteIdea_(e));
      case 'promote_idea':          return jsonOut_(webPromoteIdea_(e));
      case 'shelve_thought':        return jsonOut_(webShelveThought_(e));
      case 'delete_task':           return jsonOut_(webDeleteTask_(id));
      case 'add_bill':              return jsonOut_(webAddBill_(e));
      case 'update_bill':           return jsonOut_(webUpdateBill_(e));
      case 'delete_bill':           return jsonOut_(webDeleteBill_(e));
      case 'get_bank_accounts':     return jsonOut_(webGetBankAccounts_());
      case 'add_bank_account':      return jsonOut_(webAddBankAccount_(e));
      case 'update_bank_account':   return jsonOut_(webUpdateBankAccount_(e));
      case 'delete_bank_account':   return jsonOut_(webDeleteBankAccount_(e));
      case 'willa_homes':           return jsonOut_(webGetWillaHomes_()); // WillaHomes.js (#272): rentals and your own homes, read from WILLA, never written
      case 'net_worth':             return jsonOut_(webGetNetWorth_());   // NetWorth.js — reads the planner sheet, never writes it
      case 'planner_goals':         return jsonOut_(webGetPlannerGoals_()); // PlannerGoals.js — reads the planner sheet, never writes it
      case 'health_accounts':       return jsonOut_(webGetHealthAccounts_());       // HealthAccounts.js — reads the FSA sheet, never writes it
      case 'health_account_save':   return jsonOut_(webSaveHealthAccount_(e));
      case 'health_account_delete': return jsonOut_(webDeleteHealthAccount_(e));
      case 'generation_inputs':     return jsonOut_(webGetGenerationInputs_(e));   // GenerationInputs.js — what a packing list / Discover run was built from
      case 'add_recipe':            return jsonOut_(webAddRecipe_(e));
      case 'delete_recipe':         return jsonOut_(webDeleteRecipe_(e));
      case 'add_home_item':         return jsonOut_(webAddHomeItem_(e));
      case 'delete_home_item':      return jsonOut_(webDeleteHomeItem_(e));
      case 'itinerary':             return jsonOut_(webGetItinerary_(e));
      case 'add_itinerary_item':    return jsonOut_(webAddItineraryItem_(e));
      case 'update_itinerary_item': return jsonOut_(webUpdateItineraryItem_(e));
      case 'decide_trip_option':    return jsonOut_(webDecideTripOption_(e));
      case 'snooze_trip_decision':  return jsonOut_(webSnoozeTripDecision_(e));
      case 'reopen_trip_decision':  return jsonOut_(webReopenTripDecision_(e));
      case 'delete_itinerary_item': return jsonOut_(webDeleteItineraryItem_(e));
      case 'get_trip_meta':         return jsonOut_(webGetTripMeta_(e));
      case 'set_trip_meta':         return jsonOut_(webSetTripMeta_(e));
      case 'get_packing':           return jsonOut_(webGetPacking_(e));
      case 'add_packing_item':      return jsonOut_(webAddPackingItem_(e));
      case 'update_packing_item':   return jsonOut_(webUpdatePackingItem_(e));
      case 'delete_packing_item':   return jsonOut_(webDeletePackingItem_(e));
      case 'generate_packing':      return jsonOut_(webGeneratePacking_(e));
      case 'countries':             return jsonOut_(webGetCountries_());
      case 'places':                return jsonOut_(webGetPlaces_());
      case 'add_country':           return jsonOut_(webAddCountry_(e));
      case 'delete_country':        return jsonOut_(webDeleteCountry_(e));
      case 'get_bucket_list':       return jsonOut_(webGetBucketList_());
      case 'add_bucket_item':       return jsonOut_(webAddBucketItem_(e));
      case 'update_bucket_item':    return jsonOut_(webUpdateBucketItem_(e));
      case 'delete_bucket_item':    return jsonOut_(webDeleteBucketItem_(e));
      case 'flight_statuses':       return jsonOut_(webGetFlightStatuses_(e));
      case 'force_flight_statuses': return jsonOut_(webForceFlightStatuses_(e));
      case 'travel_legs':              return jsonOut_(webGetTravelLegs_(e));
      case 'recommendations':          return jsonOut_(webGetRecommendations_(e));
      case 'generate_recommendations': return jsonOut_(webGenerateRecommendations_(e));
      case 'set_trip_briefing':        return jsonOut_(webSetTripBriefing_(e));
      case 'update_recommendation':    return jsonOut_(webUpdateRecommendation_(e));
      case 'accept_recommendation':    return jsonOut_(webAcceptRecommendation_(e));
      case 'chat':                     return jsonOut_(webProcessChat_(e));
      case 'confirm_enrich':           return jsonOut_(webConfirmEnrich_(e));
      case 'generate_morning_routine': return jsonOut_(webGenerateMorningRoutine_(e));
      case 'morning_routine':          return jsonOut_(webGetMorningRoutine_());
      case 'morning_routine_toggle':   return jsonOut_(webToggleMorningRoutineItem_(e));
      case 'morning_routine_add':      return jsonOut_(webAddMorningRoutineItem_(e));
      case 'morning_routine_delete':   return jsonOut_(webDeleteMorningRoutineItem_(e));
      case 'morning_routine_move':     return jsonOut_(webMoveMorningRoutineItem_(e));
      case 'morning_routine_start':    return jsonOut_(webMorningRoutineStart_(e));   // Routine.js (#310): a set's start time
      case 'gym_log':                  return jsonOut_(webGetGymLog_());
      case 'run_log':                  return jsonOut_(webRunLog_());   // RunLog.js: the last 20 scheduled runs, owner only
      case 'gym_attend':               return jsonOut_(webLogGymAttend_(e, 'Yes'));
      case 'gym_skip':                 return jsonOut_(webLogGymAttend_(e, 'No'));
      case 'workout_add':              return jsonOut_(webWorkoutAdd_(e));
      // Habits / Year in Review (Issue #179)
      case 'get_year_review':          return jsonOut_(webGetYearReview_(e));
      case 'add_habit':                return jsonOut_(webAddHabit_(e));
      case 'update_habit':             return jsonOut_(webUpdateHabit_(e));
      case 'delete_habit':             return jsonOut_(webDeleteHabit_(e));
      case 'log_habit':                return jsonOut_(webLogHabit_(e));
      case 'unlog_habit':              return jsonOut_(webUnlogHabit_(e));
      case 'purchase_history':         return jsonOut_(webGetPurchaseHistory_());
      case 'pantry':                   return jsonOut_(webPantry_(e));
      case 'pantry_lists':             return jsonOut_(webPantryLists_());       // Pantry.js (#265): the shopping-list Doc, after the page shows
      case 'pantry_size':              return jsonOut_(webPantrySize_(e));       // Pantry.js (#265): usual size, how long it lasts, this time
      case 'pantry_staple':            return jsonOut_(webPantryStaple_(e));
      case 'pantry_add':               return jsonOut_(webPantryAdd_(e));
      case 'pantry_used':              return jsonOut_(webPantryUsed_(e));
      case 'pantry_to_home':           return jsonOut_(webPantryToHome_(e));   // HomePurchases.js
      case 'log_purchase_run':         return jsonOut_(webLogPurchaseRun_(e));
      case 'purchase_suggestions':     return jsonOut_(webGetPurchaseSuggestions_());
      // Career tab
      case 'career':                     return jsonOut_(webGetCareer_());
      case 'career_pipeline':            return jsonOut_(webGetCareerPipeline_());
      case 'career_credentials':         return jsonOut_(webCareerCredentials_()); // CareerCredentials.js
      case 'life_interests':             return jsonOut_(webLifeInterests_());          // Life.js
      case 'life_giving':                return jsonOut_(webLifeGiving_());             // Life.js
      case 'life_tax_giving':            return jsonOut_(webLifeTaxGiving_(e.parameter)); // Life.js
      case 'life_weekend_wishes':        return jsonOut_(webLifeWeekendWishes_());      // Life.js
      case 'life_growth':                return jsonOut_(webLifeGrowth_());             // LifeGrowth.js
      case 'agora':                      return jsonOut_(webAgora_(e.parameter));       // Agora.js
      case 'life_review':                return jsonOut_(webLifeReview_());             // LifeGrowth.js
      case 'coming_up':                  return jsonOut_(webComingUp_());               // ComingUp.js
      case 'coming_up_leave_by':         return jsonOut_(webComingUpLeaveBy_(e.parameter)); // ComingUp.js
      // Every career write is a POST (career_* below); the v1 GET writers are gone.
      // Prescriptions tab (Issue #116)
      case 'prescriptions':              return jsonOut_(webGetPrescriptions_());
      case 'add_prescription':           return jsonOut_(webAddPrescription_(e));
      case 'update_prescription':        return jsonOut_(webUpdatePrescription_(e));
      case 'delete_prescription':        return jsonOut_(webDeletePrescription_(e));
      case 'rx_refilled':                return jsonOut_(webRxRefilled_(e));
      // Credit Card Hub (Issues #115 + #117)
      // Address Book — the shared list of people we send things to
      case 'address_book':               return jsonOut_(webGetAddressBook_());
      case 'address_export':             return jsonOut_(webAddressExport_());   // People › Tools › Export (CSV)
      case 'cards':                      return jsonOut_(webGetCards_());
      case 'add_card':                   return jsonOut_(webAddCard_(e));
      case 'update_card':                return jsonOut_(webUpdateCard_(e));
      case 'delete_card':                return jsonOut_(webDeleteCard_(e));
      case 'add_card_reward':            return jsonOut_(webAddCardReward_(e));
      case 'update_card_reward':         return jsonOut_(webUpdateCardReward_(e));
      case 'delete_card_reward':         return jsonOut_(webDeleteCardReward_(e));
      case 'add_card_perk':              return jsonOut_(webAddCardPerk_(e));
      case 'update_card_perk':           return jsonOut_(webUpdateCardPerk_(e));
      case 'delete_card_perk':           return jsonOut_(webDeleteCardPerk_(e));
      case 'toggle_card_perk':           return jsonOut_(webToggleCardPerk_(e));
      // Is each card worth its fee? Credits from the bank into Perk Uses (CardWorth.js, Dec 29)
      case 'card_worth':                 return jsonOut_(webCardWorth_(e));
      case 'card_worth_import':          return jsonOut_(webCardWorthImport_());
      case 'card_worth_assign':          return jsonOut_(webCardWorthAssign_(e));
      case 'card_perk_skip':             return jsonOut_(webCardPerkSkip_(e));
      case 'mark_card_perk_used':        return jsonOut_(webMarkCardPerkUsed_(e));
      case 'clear_perk_review':          return jsonOut_(webClearPerkReview_(e));
      case 'add_loyalty_program':        return jsonOut_(webAddLoyaltyProgram_(e));
      case 'update_loyalty_program':     return jsonOut_(webUpdateLoyaltyProgram_(e));
      case 'delete_loyalty_program':     return jsonOut_(webDeleteLoyaltyProgram_(e));
      case 'add_rewards_goal':           return jsonOut_(webAddRewardsGoal_(e));
      case 'update_rewards_goal':        return jsonOut_(webUpdateRewardsGoal_(e));
      case 'delete_rewards_goal':        return jsonOut_(webDeleteRewardsGoal_(e));
      // Gift Ideas (Issue #105)
      case 'get_gift_data':              return jsonOut_(webGetGiftData_());
      case 'add_gift_person':            return jsonOut_(webAddGiftPerson_(e));
      case 'delete_gift_person':         return jsonOut_(webDeleteGiftPerson_(e));
      case 'add_gift_idea':              return jsonOut_(webAddGiftIdea_(e));
      case 'delete_gift_idea':           return jsonOut_(webDeleteGiftIdea_(e));
      case 'update_gift_idea':           return jsonOut_(webUpdateGiftIdea_(e));
      case 'gift_given':                 return jsonOut_(webGiftGiven_(e));
      case 'gift_bought':                return jsonOut_(webGiftBought_(e));   // idea → bought, for an occasion
      // Important Dates (Issue #80)
      case 'get_important_dates':        return jsonOut_(webGetImportantDates_());
      case 'add_important_date':         return jsonOut_(webAddImportantDate_(e));
      case 'update_important_date':      return jsonOut_(webUpdateImportantDate_(e));
      case 'delete_important_date':      return jsonOut_(webDeleteImportantDate_(e));
      case 'reach_out':                  return jsonOut_(peopleOwnerOnly_() || webGetReachOut_());   // ReachOut.js
      case 'preview_calendar_birthdays': return jsonOut_(webPreviewCalendarBirthdays_());
      case 'import_calendar_birthdays':  return jsonOut_(webImportCalendarBirthdays_(e));
      // Chores (Issue #124)
      case 'get_chores':    return jsonOut_(webGetChores_());
      case 'add_chore':     return jsonOut_(webAddChore_(e));
      case 'delete_chore':  return jsonOut_(webDeleteChore_(e));
      case 'toggle_chore':  return jsonOut_(webToggleChore_(e));
      case 'update_chore':  return jsonOut_(webUpdateChore_(e));
      case 'chore_upkeep_done':     return jsonOut_(webUpkeepDone_(e));
      case 'chore_upkeep_set':      return jsonOut_(webUpkeepSet_(e));
      case 'chores_upkeep_starter': return jsonOut_(webUpkeepStarter_());
      case 'gatherings':            return jsonOut_(webGetGatherings_());
      case 'homefront_coming_up':   return jsonOut_(webHomeFrontComingUp_());
      // Chores For Others (Issue #180)
      case 'get_chores_for_others':      return jsonOut_(webGetChoresForOthers_());
      case 'add_chore_for_others':       return jsonOut_(webAddChoreForOthers_(e));
      case 'complete_chore_for_others':  return jsonOut_(webCompleteChoreForOthers_(e));
      case 'update_chore_for_others':    return jsonOut_(webUpdateChoreForOthers_(e));
      case 'delete_chore_for_others':    return jsonOut_(webDeleteChoreForOthers_(e));
      case 'chore_for_others_paid':      return jsonOut_(webPayChoresForOthers_(e));
      // Coupons (Issue #173)
      case 'get_coupons':        return jsonOut_(webGetCoupons_(e));
      case 'delete_coupon':      return jsonOut_(webDeleteCoupon_(e));
      case 'mark_coupon_used':   return jsonOut_(webMarkCouponUsed_(e));
      // Mail/Package Counter (Issue #175)
      case 'get_mail_counter':   return jsonOut_(webGetMailCounter_());
      case 'reset_mail_counter': return jsonOut_(webResetMailCounter_());
      // Neighborhood Watch — Flyers (Issue #179)
      case 'get_flyers':             return jsonOut_(webGetFlyers_());
      case 'delete_flyer':           return jsonOut_(webDeleteFlyer_(e));
      case 'update_flyer_status':    return jsonOut_(webUpdateFlyerStatus_(e));
      case 'flyer_to_calendar':      return jsonOut_(webFlyerToCalendar_(e));
      // Neighborhood Watch — HOA Monitor (Issue #179)
      case 'get_hoa_config':     return jsonOut_(webGetHoaConfig_());
      case 'set_hoa_config':     return jsonOut_(webSetHoaConfig_(e));
      case 'get_hoa_scans':      return jsonOut_(webGetHoaScans_());
      case 'run_hoa_scan':       return jsonOut_(webRunHoaScan_(e));
      // Resell List (Issue #170)
      case 'get_resell_list':    return jsonOut_(webGetResellList_());
      case 'add_resell_item':    return jsonOut_(webAddResellItem_(e));
      case 'delete_resell_item': return jsonOut_(webDeleteResellItem_(e));
      case 'update_resell_item': return jsonOut_(webUpdateResellItem_(e));
      // Financial Goals (Issue #127)
      case 'financial_goals':        return jsonOut_(webGetFinancialGoals_());
      case 'add_financial_goal':     return jsonOut_(webAddFinancialGoal_(e));
      case 'update_financial_goal':  return jsonOut_(webUpdateFinancialGoal_(e));
      case 'delete_financial_goal':  return jsonOut_(webDeleteFinancialGoal_(e));
      case 'simulate_scenario':      return jsonOut_(webSimulateScenario_(e));
      case 'save_scenario':          return jsonOut_(webSaveScenario_(e));
      case 'seed_financial_goals':   return jsonOut_(webSeedFinancialGoals_());
      // Vehicles (Issue #125)
      case 'get_vehicles':              return jsonOut_(webGetVehicles_());
      case 'add_vehicle':               return jsonOut_(webAddVehicle_(e));
      case 'delete_vehicle':            return jsonOut_(webDeleteVehicle_(e));
      case 'vehicle_oil_change':        return jsonOut_(webVehicleOilChange_(e));
      case 'vehicle_service':           return jsonOut_(webVehicleService_(e));
      case 'vehicle_mileage':           return jsonOut_(webVehicleMileage_(e));
      case 'vehicle_tire_change':       return jsonOut_(webVehicleTireChange_(e));
      case 'vehicle_emission_inspect':  return jsonOut_(webVehicleEmissionInspect_(e));
      case 'vehicle_safety_inspect':    return jsonOut_(webVehicleSafetyInspect_(e));
      case 'vehicle_renew':             return jsonOut_(webVehicleRenew_(e.parameter || {}));        // Renewals.js (#245)
      case 'vehicle_body':              return jsonOut_(webVehicleBody_(e.parameter || {}));         // Renewals.js (#245)
      case 'vehicle_renewal_ics':       return jsonOut_(webVehicleRenewalIcs_(e.parameter || {}));   // Renewals.js (#245)
      // Contracts (Issue #146)
      case 'get_contracts':       return jsonOut_(webGetContracts_());
      case 'add_contract':        return jsonOut_(webAddContract_(e));
      case 'update_contract':     return jsonOut_(webUpdateContract_(e));
      case 'delete_contract':     return jsonOut_(webDeleteContract_(e));
      case 'log_contract_action': return jsonOut_(webLogContractAction_(e));
      case 'contract_shop_around': return jsonOut_(webContractShopAround_(e));
      // House Guests (Issue #150)
      case 'get_guests':    return jsonOut_(webGetGuests_());
      case 'guest_prep_check': return jsonOut_(webGuestPrepCheck_(e));
      case 'guest_people':  return jsonOut_(webGuestPeople_(e));
      case 'guest_prep_list': return jsonOut_(webGuestPrepList_(e));
      case 'get_todays_events': return jsonOut_(webGetTodaysEvents_());
      // Traveler Profiles / Visa Checker (Issue #123)
      case 'get_profiles':    return jsonOut_(webGetProfiles_());
      case 'save_profile':    return jsonOut_(webSaveProfile_(e));
      case 'delete_profile':  return jsonOut_(webDeleteProfile_(e));
      // Growth — Personal Development + Skill Building (Issue #88)
      case 'get_growth':      return jsonOut_(webGetGrowth_());
      case 'add_book':        return jsonOut_(webAddBook_(e));
      case 'update_book':     return jsonOut_(webUpdateBook_(e));
      case 'delete_book':     return jsonOut_(webDeleteBook_(e));
      case 'add_course':      return jsonOut_(webAddCourse_(e));
      case 'update_course':   return jsonOut_(webUpdateCourse_(e));
      case 'delete_course':   return jsonOut_(webDeleteCourse_(e));
      case 'add_skill':       return jsonOut_(webAddSkill_(e));
      case 'update_skill':    return jsonOut_(webUpdateSkill_(e));
      case 'delete_skill':    return jsonOut_(webDeleteSkill_(e));
      case 'record_practice': return jsonOut_(webRecordPractice_(e));
      // Experiments — Explore tab (Issue #130)
      case 'get_experiments':        return jsonOut_(webGetExperiments_());
      case 'add_experiment':         return jsonOut_(webAddExperiment_(e));
      case 'update_experiment':      return jsonOut_(webUpdateExperiment_(e));
      case 'delete_experiment':      return jsonOut_(webDeleteExperiment_(e));
      case 'add_experiment_checkin': return jsonOut_(webAddExperimentCheckin_(e));
      // Resources (Explore tab)
      case 'get_resources':         return jsonOut_(webGetResources_());
      case 'add_resource':          return jsonOut_(webAddResource_(e));
      case 'update_resource':       return jsonOut_(webUpdateResource_(e));
      case 'delete_resource':       return jsonOut_(webDeleteResource_(e));
      case 'fetch_resource_content':return jsonOut_(webFetchResourceContent_(e));
      // Family Wish Lists / Christmas Wish List Integration (Issue #106)
      case 'get_wish_lists':        return jsonOut_(webGetFamilyWishLists_());
      // Wish List (Issue #131)
      case 'get_wish_list':         return jsonOut_(webGetWishList_());
      case 'add_wish_item':         return jsonOut_(webAddWishItem_(e));
      case 'update_wish_item':      return jsonOut_(webUpdateWishItem_(e));
      case 'mark_wish_purchased':   return jsonOut_(webMarkWishPurchased_(e));
      case 'delete_wish_item':      return jsonOut_(webDeleteWishItem_(e));
      // Bucket List activities (Issue #113)
      case 'add_bucket_activity':    return jsonOut_(webAddBucketActivity_(e));
      case 'toggle_bucket_activity': return jsonOut_(webToggleBucketActivity_(e));
      case 'delete_bucket_activity': return jsonOut_(webDeleteBucketActivity_(e));
      // Pacing (Issue #139)
      case 'get_pacing_status':     return jsonOut_(webGetPacingStatus_());
      // Gym backfill (Issue #114)
      case 'gym_backfill':          return jsonOut_(webGymBackfill_(e));
      // Visa requirements (Issue #123)
      case 'get_visa_requirements': return jsonOut_(webGetVisaRequirements_(e.parameter));
      case 'trip_documents':        return jsonOut_(webGetTripDocuments_(e.parameter));
      case 'trip_reach':            return jsonOut_(webTripReach_(e.parameter));
      case 'trip_ideas':            return jsonOut_(webGetTripIdeas_());
      case 'trip_idea_decide':      return jsonOut_(webTripIdeaDecide_(e.parameter));
      case 'my_trips':              return jsonOut_(webMyTrips_());
      case 'planned_purchases':     return jsonOut_(webPlannedPurchases_());
      case 'fp_get':                return jsonOut_(webFpGet_(e.parameter));
      case 'cycle_get':             return jsonOut_(webCycleGet_());
      case 'tp_get':                return jsonOut_(webTpGet_());
      case 'te_get':                return jsonOut_(webTeGet_());
      case 'te_trip':               return jsonOut_(webTeTrip_(e.parameter));
      case 'luggage':               return jsonOut_(webLuggage_(e.parameter));
      case 'lu_bags':               return jsonOut_(webLuBags_());
      case 'lh_get':                return jsonOut_(webLhGet_());
      case 'lh_trip':               return jsonOut_(webLhTrip_(e.parameter));
      case 'pk_staples':            return jsonOut_(webPkStaples_());
      case 'pk_similar':            return jsonOut_(webPkSimilar_(e.parameter));
      case 'pk_outfits':            return jsonOut_(webPkOutfits_(e.parameter));
      case 'pk_buy':                return jsonOut_(webPkBuy_(e.parameter));
      case 'pk_checkout':           return jsonOut_(webPkCheckout_(e.parameter));
      case 'pk_review':             return jsonOut_(webPkReview_(e.parameter));
      case 'bucket_facts':          return jsonOut_(webBucketFacts_(e.parameter));
      case 'trip_readiness':        return jsonOut_(webTripReadiness_(e.parameter));
      case 'grocery_setup':         return jsonOut_(webGrocerySetup_(e.parameter));
      case 'grocery_month':         return jsonOut_(webGroceryMonth_(e.parameter));
      case 'gq_setup':              return jsonOut_(webGqSetup_(e.parameter));   // GroceryRun.js (#229)
      case 'my_trip_windows':       return jsonOut_(webMyTripWindows_(e.parameter));
      case 'aria_status':           return jsonOut_(webAriaStatus_(e.parameter));
      case 'trip_aria':             return jsonOut_(webTripAria_(e.parameter));
      case 'trip_weather':          return jsonOut_(webTripWeather_(e.parameter));
      case 'trip_sheet':            return jsonOut_(webTripSheet_(e.parameter));
      case 'trip_ics':              return jsonOut_(webTripIcs_(e.parameter));
      // Victoria PTO buffer
      case 'victoria_pto_trigger_buffer': return jsonOut_(webTriggerVictoriaBuffer_(e));
      // Skills — alias used by dashboard
      case 'record_skill_practice': return jsonOut_(webRecordSkillPractice_(e));
      // Financial scenarios
      case 'saved_scenarios':       return jsonOut_(webGetSavedScenarios_(e.parameter));
      case 'sync_life_plan_doc':    return jsonOut_(webSyncLifePlanDoc_());
      // Health Appointments (Issue #85)
      case 'health_appointments':        return jsonOut_(webGetHealthAppointments_());
      case 'add_health_appointment':     return jsonOut_(webAddHealthAppointment_(e));
      case 'update_health_appointment':  return jsonOut_(webUpdateHealthAppointment_(e));
      case 'delete_health_appointment':  return jsonOut_(webDeleteHealthAppointment_(e));
      case 'appt_contact':               return jsonOut_(webApptContact_(e));
      case 'appt_booked':                return jsonOut_(webApptBooked_(e));
      case 'appt_book':                  return jsonOut_(webApptBook_(e));
      case 'log_health_visit':           return jsonOut_(webLogHealthVisit_(e));
      // Trip Budget (Issue #96)
      case 'get_trip_budget':            return jsonOut_(webGetTripBudget_(e));
      case 'save_budget_item':           return jsonOut_(webSaveBudgetItem_(e));
      case 'delete_budget_item':         return jsonOut_(webDeleteBudgetItem_(e));
      case 'set_trip_budget_settings':   return jsonOut_(webSetTripBudgetSettings_(e));
      case 'import_budget_from_itinerary': return jsonOut_(webImportBudgetFromItinerary_(e));
      case 'copy_trip_budget':           return jsonOut_(webCopyTripBudget_(e));
      case 'list_trips_with_budgets':    return jsonOut_(webListTripsWithBudgets_());
      // Tax Documents (Issue #166)
      case 'get_tax_documents':   return jsonOut_(webGetTaxDocuments_(e));
      case 'add_tax_document':    return jsonOut_(webAddTaxDocument_(e));
      case 'update_tax_document': return jsonOut_(webUpdateTaxDocument_(e));
      case 'delete_tax_document': return jsonOut_(webDeleteTaxDocument_(e));
      case 'tax_needs':           return jsonOut_(webTaxNeeds_());
      case 'copy_tax_year':       return jsonOut_(webCopyTaxYear_(e));
      // Tax returns: the CPA's numbers against what lands (Tax.js, Dec 29)
      case 'get_tax_returns':     return jsonOut_(webGetTaxReturns_(e));
      case 'save_tax_return':     return jsonOut_(webSaveTaxReturn_(e));
      case 'delete_tax_return':   return jsonOut_(webDeleteTaxReturn_(e));
      case 'tax_return_match':    return jsonOut_(webTaxReturnMatch_(e));
      // Tax Preparer (Issue #174)
      case 'get_tax_preparer':    return jsonOut_(webGetTaxPreparer_(e));
      case 'save_tax_preparer':   return jsonOut_(webSaveTaxPreparer_(e));
      case 'delete_tax_preparer': return jsonOut_(webDeleteTaxPreparer_(e));
      // Notes (Issue #167): the owner's alone (#252), so every route asks first
      case 'get_notes':           return jsonOut_(peopleOwnerOnly_() || webGetNotes_(e));
      case 'get_note_categories': return jsonOut_(webGetNoteCategories_());
      case 'add_note':            return jsonOut_(peopleOwnerOnly_() || webAddNote_(e));
      case 'update_note':         return jsonOut_(peopleOwnerOnly_() || webUpdateNote_(e));
      case 'delete_note':         return jsonOut_(peopleOwnerOnly_() || webDeleteNote_(e));
      case 'pin_note':            return jsonOut_(peopleOwnerOnly_() || webPinNote_(e));
      case 'note_picture_view':   return jsonOut_(webNotePictureView_(e));   // Notes.js, owner-only inside
      // Household Cheat Sheet
      case 'get_household_info':    return jsonOut_(webGetHouseholdInfo_());
      case 'update_household_row':  return jsonOut_(webUpdateHouseholdRow_(e));
      case 'add_household_row':     return jsonOut_(webAddHouseholdRow_(e));
      case 'delete_household_row':  return jsonOut_(webDeleteHouseholdRow_(e));
      case 'household_section_checked': return jsonOut_(webHouseholdSectionChecked_(e));   // HouseholdInfo.js — "Still right ✓"
      // Trip Gift List (Issue #187)
      case 'get_trip_gifts':    return jsonOut_(webGetTripGifts_(e));
      case 'past_trips':        return jsonOut_(webListPastTrips_());
      case 'add_trip_gift':     return jsonOut_(webAddTripGift_(e));
      case 'update_trip_gift':  return jsonOut_(webUpdateTripGift_(e));
      case 'delete_trip_gift':  return jsonOut_(webDeleteTripGift_(e));
      case 'set_trip_gift_budget': return jsonOut_(webSetTripGiftBudget_(e));
      case 'trip_gift_history': return jsonOut_(webTripGiftHistory_());
      case 'trip_gift_check':   return jsonOut_(webTripGiftCheck_(e));
      case 'trip_gift_ideas':   return jsonOut_(webTripGiftIdeas_(e));
      // Trip list (TripList.js): Before we go / While we're there
      case 'trip_list':            return jsonOut_(webTripList_(e));
      case 'trip_list_add':        return jsonOut_(webTripListAdd_(e));
      case 'trip_list_update':     return jsonOut_(webTripListUpdate_(e));
      case 'trip_list_delete':     return jsonOut_(webTripListDelete_(e));
      case 'trip_list_to_agenda':  return jsonOut_(webTripListToAgenda_(e));
      case 'trip_list_to_packing': return jsonOut_(webTripListToPacking_(e));
      case 'trip_list_due':        return jsonOut_(webTripListDue_());
      case 'lists':                return jsonOut_(webLists_());   // Lists.js (#281): owner-only inside
      case 'mylists':              return jsonOut_(webMyLists_());   // MyLists.js (#284, #292): what this person sees
      case 'trip_money':           return jsonOut_(webTripMoney_(e));       // TripMoney.js (#289): a trip's Money view
      case 'ramadan':              return jsonOut_(webRamadan_());           // Ramadan.js (#302): the Home card
      case 'movement':             return jsonOut_(webMovement_());          // Movement.js (#307): every plan (Victoria: Ahmed's view only)
      case 'movement_import':      return jsonOut_(webMovementImport_());    // Movement.js: the repeating workouts as a draft plan
      case 'trip_list_save_rec':   return jsonOut_(webTripListSaveRec_(e));
      // Notification Map (Issue #188)
      // Settings is the owner's (#254): Victoria's sign-in can't read or change it.
      case 'get_notification_map': return jsonOut_(peopleOwnerOnly_() || webGetNotificationMap_());
      case 'set_notif_enabled':    return jsonOut_(peopleOwnerOnly_() || webSetNotifEnabled_(e));
      case 'set_notif_channel':    return jsonOut_(peopleOwnerOnly_() || webSetNotifChannel_(e));
      case 'set_notif_while_away': return jsonOut_(peopleOwnerOnly_() || webSetNotifWhileAway_(e));   // Away mode (#246)
      case 'set_notif_delivery':   return jsonOut_(peopleOwnerOnly_() || webSetNotifDelivery_(e));    // Where: slack | email | off (#250)
      case 'feature_flags':        return jsonOut_(webFeatureFlags_());       // Features.js (#254)
      case 'config_files':         return jsonOut_(webConfigFiles_());
      case 'config_calendars':     return jsonOut_(webConfigCalendars_());
      case 'away_status':          return jsonOut_(webAwayStatus_());            // Away mode (#246)
      // Config Editor (Issue #189)
      case 'get_config_rows':  return jsonOut_(peopleOwnerOnly_() || webGetConfigRows_());
      case 'test_travel_trips':  return jsonOut_(webTestTravelTrips_());
      case 'test_travel_trip':   return jsonOut_(webTestTravelTrip_(e));
      case 'test_travel_send':   return jsonOut_(webTestTravelSend_(e));
      case 'test_trip_email_send': return jsonOut_(webTestTripEmailSend_(e));
      // System › Checks › Tests (TestsPage.js): will each scheduled email go out, and a TEST copy of the two daily/weekly ones
      case 'tests_ready':        return jsonOut_(peopleOwnerOnly_() || webTestsReady_(e));
      case 'test_morning_send':  return jsonOut_(peopleOwnerOnly_() || webTestMorningSend_(e));
      case 'test_memo_send':     return jsonOut_(peopleOwnerOnly_() || webTestMemoSend_());
      case 'test_checkin_send':  return jsonOut_(peopleOwnerOnly_() || webTestCheckinSend_(e));
      case 'test_checkin_status': return jsonOut_(peopleOwnerOnly_() || webTestCheckinStatus_(e));
      case 'test_push_send':     return jsonOut_(peopleOwnerOnly_() || webTestPushSend_(e));
      case 'test_job_steps':     return jsonOut_(peopleOwnerOnly_() || webTestJobSteps_());
      case 'test_connections':   return jsonOut_(peopleOwnerOnly_() || webTestConnections_());
      case 'test_flags_dry':     return jsonOut_(peopleOwnerOnly_() || webTestFlagsDry_());
      case 'test_dates_read':    return jsonOut_(peopleOwnerOnly_() || webTestDatesRead_());
      case 'test_email_list':    return jsonOut_(peopleOwnerOnly_() || webTestEmailList_());
      case 'test_email_parse':   return jsonOut_(peopleOwnerOnly_() || webTestEmailParse_(e));
      case 'test_aria_roundtrip': return jsonOut_(peopleOwnerOnly_() || webTestAriaRoundtrip_());
      case 'set_config_value': return jsonOut_(peopleOwnerOnly_() || webSetConfigValue_(e));
      // Regression testing
      case 'regression_test':  return handleRegressionTest_(e);
      default:               return errOut_('Unknown action: ' + action);
    }
  } catch (err) {
    Logger.log('doGet error: ' + err.message + '\n' + err.stack);
    try { sendSlackLog_('\ud83d\udd34 WebApp error (doGet/' + (action || '?') + '): ' + err.message); } catch (se) {}
    return errOut_('Server error: ' + err.message, 500);
  }
}

// ---- doPost — Telegram webhook + write operations --------------------------

function doPost(e) {
  // ── Diagnostic trace (temporary) — records every POST so debug_slack can show it ──
  try {
    var trace = {
      t: new Date().toISOString(),
      postDataType: e && e.postData ? (e.postData.type || 'null') : 'no_postData',
      hasParamPayload: !!(e && e.parameter && e.parameter.payload),
      hasParamCommand: !!(e && e.parameter && e.parameter.command),
      contentsLen: e && e.postData && e.postData.contents ? e.postData.contents.length : 0,
      contentsHead: e && e.postData && e.postData.contents ? e.postData.contents.substring(0, 120) : '',
    };
    veraStateProps_('SLACK').setProperty('SLACK_LAST_POST', JSON.stringify(trace));
  } catch (traceErr) { Logger.log('trace error: ' + traceErr.message); }

  // ── Slack form-encoded payloads (Block Kit interactions + slash commands) ──
  // Slack sends application/x-www-form-urlencoded. GAS *sometimes* populates
  // e.parameter from it; other times it doesn't. Route to handleSlackFormPost_
  // when either (a) e.parameter has payload/command, or (b) the Content-Type
  // header signals form-encoded — the fallback parser inside will handle it.
  var isFormEncoded = e && e.postData && (
    (e.parameter && (e.parameter.payload || e.parameter.command)) ||
    (e.postData.type && e.postData.type.indexOf('x-www-form-urlencoded') !== -1)
  );
  if (isFormEncoded) {
    // Slack's posts carry no VERA token; when SLACK_VERIFICATION_TOKEN is set, theirs must match (#218).
    if (!slackPostOk_(e, null)) return errOut_('Unauthorized', 401);
    return handleSlackFormPost_(e);
  }

  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (parseErr) {
    return errOut_('Invalid JSON body: ' + parseErr.message);
  }

  // ── Slack Events API (JSON body: event_callback or url_verification) ──────
  if (body && (body.type === 'event_callback' || body.type === 'url_verification')) {
    if (!slackPostOk_(e, body)) return errOut_('Unauthorized', 401);   // #218
    if (body.type === 'url_verification') {
      return ContentService.createTextOutput(body.challenge || '')
        .setMimeType(ContentService.MimeType.TEXT);
    }
    return handleSlackEvent_(body);
  }

  // Telegram sends webhook POSTs without a token — detect by update_id field.
  // processTelegramUpdate_ sends "⏳ Thinking..." immediately via UrlFetchApp so
  // the user sees instant feedback, then edits the message with Claude's real answer.
  // Deduplication (CacheService) inside processTelegramUpdate_ prevents retry loops.
  // Telegram was replaced by Slack entirely. processTelegramUpdate_/Queue_ no longer exist.
  // Safely ignore any stray Telegram webhook POSTs rather than crashing with ReferenceError.
  if (body && body.update_id !== undefined) {
    Logger.log('doPost: received stale Telegram update_id=' + body.update_id + ' — ignoring (Slack-only now)');
    return jsonOut_({ ok: true });
  }

  // VERA dashboard actions require auth
  if (!isAuthorized_(e)) return errOut_('Unauthorized', 401);

  const action = body && body.action;
  const guestNo = guestGate_(_veraWho_, action);   // GuestPage.js (#261)
  if (guestNo) return errOut_(guestNo, 403);

  try {
    switch (action) {
      case 'chat':                       return jsonOut_(webProcessChat_(body));
      // People & access (#218, People.js): owner only, checked inside.
      case 'people_add':                 return jsonOut_(webPeopleAdd_(body));
      case 'people_code':                return jsonOut_(webPeopleNewCode_(body));
      case 'people_signout':             return jsonOut_(webPeopleSignOut_(body));
      case 'people_view':                return jsonOut_(webPeopleSetView_(body));
      case 'people_rename':              return jsonOut_(webPeopleRename_(body));   // People.js: list, Access column, together
      case 'people_add_guest':           return jsonOut_(webPeopleAddGuest_(body));     // People.js (#261): a code that ends
      case 'people_guest_update':        return jsonOut_(webPeopleGuestUpdate_(body));  // dates, parts, extra jobs; Renew
      case 'people_end':                 return jsonOut_(webPeopleEnd_(body));          // a guest's code stops now
      case 'access_sync':                return jsonOut_(webAccessSync_(body));
      // System › Checks › Script Properties (ScriptProps.js): owner only, checked inside.
      case 'settings_move':              return jsonOut_(webSettingsMove_());
      case 'script_props_clean':         return jsonOut_(webScriptPropsClean_());
      case 'script_props_move_notes':    return jsonOut_(webScriptPropsMoveNotes_());   // ScriptProps.js: running notes to the VERA State tab
      case 'ai_settings_set':            return jsonOut_(webAiSettingsSet_(body));     // AiGateway.js (owner)
      case 'ai_test':                    return jsonOut_(webAiTest_(body));            // AiGateway.js (owner): one tiny call to a provider
      case 'ai_switch_undo':             return jsonOut_(webAiSwitchUndo_());          // AiSwitch.js (owner): undo the last switch, 5 minutes
      case 'ai_switch_cancel':           return jsonOut_(webAiSwitchCancel_());        // AiSwitch.js (owner): drop a queued switch
      // System › Checks › Trip IDs (TripIds.js): owner only, checked inside.
      case 'trip_orphan_fix':            return jsonOut_(webTripOrphanFix_(body));
      case 'trip_meta_repair':           return jsonOut_(webTripMetaRepair_(body));

      // Projects — POST because the context is free-form prose, which a query
      // string mangles. These handlers read `e.parameter` when present and the
      // body otherwise, so the GET routes keep working unchanged.
      case 'draft_project_tasks':        return jsonOut_(webDraftProjectTasks_(body));
      case 'create_project':             return jsonOut_(webCreateProject_(body));
      case 'append_project_tasks':       return jsonOut_(webAppendProjectTasks_(body));
      case 'set_project_context':        return jsonOut_(webSetProjectContext_(body));

      case 'acknowledge':                return jsonOut_(webAcknowledge_(body.id));
      case 'snooze':                     return jsonOut_(webSnooze_(body.id, body.days, body.until));
      case 'resolve':                    return jsonOut_(webResolve_(body.id));
      // Takeouts (Issue #112)
      case 'add_takeout_restaurant':     return jsonOut_(webAddTakeoutRestaurant_(body));
      case 'delete_takeout_restaurant':  return jsonOut_(webDeleteTakeoutRestaurant_(body));
      case 'add_takeout_item':           return jsonOut_(webAddTakeoutItem_(body));
      case 'delete_takeout_item':        return jsonOut_(webDeleteTakeoutItem_(body));
      case 'takeout_ordered':            return jsonOut_(webTakeoutOrdered_(body));
      case 'update_takeout_item':        return jsonOut_(webUpdateTakeoutItem_(body));
      case 'update_takeout_restaurant':  return jsonOut_(webUpdateTakeoutRestaurant_(body));
      // Purchase History (Issue #111)
      case 'log_purchase_run':           return jsonOut_(webLogPurchaseRun_(body));
      case 'receipt_scan':               return jsonOut_(webReceiptScan_(body));
      // Notes (#252, Notes.js): each one owner-only inside
      // Quick list (#281, Lists.js): each one owner-only inside
      case 'list_file':                  return jsonOut_(webListFile_(body));
      // Lists (#284, #292; MyLists.js): each checks who may see the list.
      // Vehicle upkeep (#290; VehicleUpkeep.js)
      case 'vehicle_upkeep_save':        return jsonOut_(webVehicleUpkeepSave_(body));
      case 'vehicle_upkeep_delete':      return jsonOut_(webVehicleUpkeepDelete_(body));
      case 'vehicle_upkeep_log':         return jsonOut_(webVehicleUpkeepLog_(body));
      case 'vehicle_upkeep_undo':        return jsonOut_(webVehicleUpkeepUndo_(body));
      case 'trip_money_spend':           return jsonOut_(webTripMoneySpend_(body));     // TripMoney.js (#289)
      case 'trip_money_spend_delete':    return jsonOut_(webTripMoneySpendDelete_(body));
      case 'trip_money_settings':        return jsonOut_(webTripMoneySettings_(body));
      case 'trip_money_line_payer':      return jsonOut_(webTripMoneyLinePayer_(body));
      case 'trip_money_paid':            return jsonOut_(webTripMoneyPaid_(body));
      case 'trip_money_receipt':         return jsonOut_(webTripMoneyReceipt_(body));
      case 'ramadan_shift':              return jsonOut_(webRamadanShift_(body));     // Ramadan.js (#302): moon sighting
      case 'ramadan_zakat_paid':         return jsonOut_(webRamadanZakatPaid_());
      case 'movement_save':              return jsonOut_(webMovementSave_(body));     // Movement.js (#307)
      case 'movement_pause':             return jsonOut_(webMovementPause_(body));
      case 'movement_delete':            return jsonOut_(webMovementDelete_(body));
      case 'movement_end_old':           return jsonOut_(webMovementEndOld_(body));
      case 'mylist_save':                return jsonOut_(webMyListSave_(body));
      case 'mylist_delete':              return jsonOut_(webMyListDelete_(body));
      case 'mylist_add':                 return jsonOut_(webMyListAdd_(body));
      case 'mylist_item':                return jsonOut_(webMyListItem_(body));
      case 'mylist_tick':                return jsonOut_(webMyListTick_(body));
      case 'mylist_remove':              return jsonOut_(webMyListRemove_(body));
      case 'mylist_take':                return jsonOut_(webMyListTake_(body));
      case 'mylist_export':              return jsonOut_(webMyListExport_(body));
      case 'list_undo':                  return jsonOut_(webListUndo_(body));
      case 'list_tick':                  return jsonOut_(webListTick_(body));
      case 'list_clear':                 return jsonOut_(webListClear_(body));
      case 'list_keep':                  return jsonOut_(webListKeep_(body));
      case 'note_capture':               return jsonOut_(webNoteCapture_(body));
      case 'note_undo':                  return jsonOut_(webNoteUndo_(body));
      case 'notes_retag':                return jsonOut_(webNotesRetag_(body));
      case 'note_link_preview':          return jsonOut_(webNoteLinkPreview_(body));
      case 'note_picture':               return jsonOut_(webNotePicture_(body));
      case 'receipt_log':                return jsonOut_(webReceiptLog_(body));
      case 'gq_scan':                    return jsonOut_(webGqScan_(body));        // GroceryRun.js (#229): a receipt, no list needed
      case 'gq_log':                     return jsonOut_(webGqLog_(body));
      case 'meal_apply':                 return jsonOut_(webMealApply_(body));
      case 'meal_ingredients_add':       return jsonOut_(webMealIngredientsAdd_(body));   // MealBoard.js: each to its store's list
      // Coupons (Issue #173)
      case 'extract_coupon':             return jsonOut_(webExtractCoupon_(body));
      case 'save_coupon':                return jsonOut_(webSaveCoupon_(body));
      // Address Book — POST because nearly every field is optional free text and
      // makeUrl drops falsy values from a query string, so a blank would never
      // arrive. A JSON body carries '' faithfully. See the note above the handlers.
      // Career tab v2 (issue #216, Career.js) — POST: free text and blanks survive a JSON body.
      case 'career_save_constraints':    return jsonOut_(webCareerSaveConstraints_(body));
      case 'career_ladder_switch':       return jsonOut_(peopleOwnerOnly_() || webCareerLadderSwitch_(body));   // Career.js — a new job on the ladder (Employer profiles)
      case 'career_save_rung':           return jsonOut_(webCareerSaveRung_(body));
      case 'career_delete_rung':         return jsonOut_(webCareerDeleteRung_(body));
      case 'career_advance':             return jsonOut_(webCareerAdvance_(body));
      case 'career_save_intent':         return jsonOut_(webCareerSaveIntent_(body));
      case 'career_delete_intent':       return jsonOut_(webCareerDeleteIntent_(body));
      case 'career_save_evidence':       return jsonOut_(webCareerSaveEvidence_(body));
      case 'career_delete_evidence':     return jsonOut_(webCareerDeleteEvidence_(body));
      case 'career_set_override':        return jsonOut_(webCareerSetOverride_(body));
      case 'career_save_criterion':      return jsonOut_(webCareerSaveCriterion_(body));
      case 'career_check_role':          return jsonOut_(webCareerCheckRole_(body));
      // The job agent link (phase 2): Tracker status, Settings sync, Wins bank, suggestions.
      case 'career_set_status':          return jsonOut_(webCareerSetStatus_(body));
      case 'career_sync_agent':          return jsonOut_(webCareerSyncAgent_());
      case 'career_credential_save':     return jsonOut_(webCareerSaveCredential_(body));
      case 'life_interest_tag':          return jsonOut_(webLifeInterestTag_(body));      // Life.js
      case 'life_place_to_trip_idea':    return jsonOut_(webLifePlaceToTripIdea_(body));  // Life.js
      case 'life_add_to_weekend':        return jsonOut_(webLifeAddToWeekend_(body));     // Life.js
      case 'life_weekend_wish_remove':   return jsonOut_(webLifeWeekendWishRemove_(body)); // Life.js
      case 'life_idea_to_goal':          return jsonOut_(webLifeIdeaToGoal_(body));       // Life.js
      case 'life_idea_to_project':       return jsonOut_(webLifeIdeaToProject_(body));    // Life.js
      case 'life_giving_save':           return jsonOut_(webLifeGivingSave_(body));       // Life.js
      case 'life_giving_delete':         return jsonOut_(webLifeGivingDelete_(body));     // Life.js
      case 'life_goal_save':             return jsonOut_(webLifeGoalSave_(body));         // LifeGrowth.js
      case 'life_goal_carry':            return jsonOut_(webLifeGoalCarry_(body));        // LifeGrowth.js
      case 'life_practice_log':          return jsonOut_(webLifePracticeLog_(body));      // LifeGrowth.js
      case 'life_practice_undo':         return jsonOut_(webLifePracticeUndo_(body));     // LifeGrowth.js
      case 'life_learning_save':         return jsonOut_(webLifeLearningSave_(body));     // LifeGrowth.js
      case 'life_trial_start':           return jsonOut_(webLifeTrialStart_(body));       // LifeGrowth.js
      case 'life_trial_decide':          return jsonOut_(webLifeTrialDecide_(body));      // LifeGrowth.js
      case 'life_did_it':                return jsonOut_(webLifeDidIt_(body));            // LifeGrowth.js
      case 'life_balance_save':          return jsonOut_(webLifeBalanceSave_(body));      // LifeGrowth.js
      case 'coming_up_debrief':          return jsonOut_(webComingUpDebrief_(body));      // ComingUp.js
      case 'coming_up_bring':            return jsonOut_(webComingUpBring_(body));        // ComingUp.js
      case 'life_quick_capture':         return jsonOut_(webLifeQuickCapture_(body));     // QuickCapture.js
      case 'career_credential_delete':   return jsonOut_(webCareerDeleteCredential_(body));
      case 'career_credential_log_credits': return jsonOut_(webCareerLogCredits_(body));
      case 'career_wins_bank':           return jsonOut_(webCareerWinsBank_());
      case 'trip_share_email':           return jsonOut_(webTripShareEmail_(body));
      // Trip Ideas (TripIdeas.js): POST, because a brief and an option's legs are free text.
      case 'trip_idea_save':             return jsonOut_(webSaveTripIdea_(body));
      case 'places_plan_preview':        return jsonOut_(webPlacesPlanPreview_(body));
      case 'places_plan_idea':           return jsonOut_(webPlacesPlanIdea_(body));
      case 'gathering_save':             return jsonOut_(webSaveGathering_(body));
      case 'budget_scenario_save':       return jsonOut_(webSaveBudgetScenario_(body));
      case 'budget_scenario_delete':     return jsonOut_(webDeleteBudgetScenario_(body));
      // Writing to the budget tracker's Household Split tab (Budget.js): input cells only, owner only.
      case 'budget_write':               return jsonOut_(peopleOwnerOnly_() || webBudgetWrite_(body));
      case 'budget_add_bill':            return jsonOut_(peopleOwnerOnly_() || webBudgetAddBill_(body));
      // Health › Care › Coverage (Coverage.js): reading the plan documents and editing perks is the owner's.
      case 'coverage_read_docs':         return jsonOut_(peopleOwnerOnly_() || webCoverageReadDocs_());
      case 'coverage_ask':               return jsonOut_(webCoverageAsk_(body));
      case 'perk_save':                  return jsonOut_(peopleOwnerOnly_() || webPerkSave_(body));
      case 'perk_delete':                return jsonOut_(peopleOwnerOnly_() || webPerkDelete_(body));
      case 'perk_log':                   return jsonOut_(webPerkLog_(body));
      case 'perk_log_delete':            return jsonOut_(webPerkLogDelete_(body));
      // Health › Care › Eyes (Eyes.js): both of you can read, add and change
      case 'eye_read':                   return jsonOut_(webEyeRead_(body));
      case 'recipe_read':                return jsonOut_(webRecipeRead_(body));   // Recipes.js
      case 'recipe_save':                return jsonOut_(webRecipeSave_(body));
      case 'sub_save':                   return jsonOut_(webSubSave_(body));      // Subscriptions.js
      case 'gc_save':                    return jsonOut_(webGcSave_(body));       // GiftCards.js
      case 'gc_reveal':                  return jsonOut_(webGcReveal_(body));
      case 'gc_balance':                 return jsonOut_(webGcBalance_(body));
      case 'gc_status':                  return jsonOut_(webGcStatus_(body));
      case 'gc_dismiss':                 return jsonOut_(webGcDismiss_(body));
      case 'gc_found':                   return jsonOut_(webGcFound_(body));
      case 'gc_extract':                 return jsonOut_(webGcExtract_(body));
      case 'ar_choice':                  return jsonOut_(webArChoice_(body));     // AirportRide.js
      case 'ar_ride':                    return jsonOut_(webArRide_(body));
      case 'ar_read_receipt':            return jsonOut_(webArReadReceipt_(body));
      case 'ar_spot':                    return jsonOut_(webArSpot_(body));
      case 'ar_spot_clear':              return jsonOut_(webArSpotClear_(body));
      case 'sub_end':                    return jsonOut_(webSubEnd_(body));
      case 'sub_archive':                return jsonOut_(webSubArchive_(body));
      case 'sub_dismiss':                return jsonOut_(webSubDismiss_(body));
      case 'eye_save':                   return jsonOut_(webEyeSave_(body));
      case 'eye_delete':                 return jsonOut_(webEyeDelete_(body));
      case 'eye_usual_save':             return jsonOut_(webEyeUsualSave_(body));
      case 'eye_usual_delete':           return jsonOut_(webEyeUsualDelete_(body));
      case 'eye_order_log':              return jsonOut_(webEyeOrderLog_(body));
      case 'eye_order_delete':           return jsonOut_(webEyeOrderDelete_(body));
      case 'eye_order_received':         return jsonOut_(webEyeOrderReceived_(body));
      case 'home_save':                  return jsonOut_(peopleOwnerOnly_() || webHomeSave_(body));          // Homes.js (#271)
      case 'home_utility_save':          return jsonOut_(peopleOwnerOnly_() || webHomeUtilitySave_(body));   // HomeUtilities.js
      case 'reach_out_save':             return jsonOut_(peopleOwnerOnly_() || webReachOutSave_(body));      // ReachOut.js
      case 'home_utility_delete':        return jsonOut_(peopleOwnerOnly_() || webHomeUtilityDelete_(body)); // HomeUtilities.js
      case 'company_save':               return jsonOut_(peopleOwnerOnly_() || webCompanySave_(body));       // HomeUtilities.js
      case 'home_make_main':             return jsonOut_(peopleOwnerOnly_() || webHomeMakeMain_(body));
      case 'home_delete':                return jsonOut_(peopleOwnerOnly_() || webHomeDelete_(body));
      case 'home_person':                return jsonOut_(peopleOwnerOnly_() || webHomePerson_(body));
      case 'home_contract':              return jsonOut_(peopleOwnerOnly_() || webHomeContract_(body));
      case 'home_trash_save':            return jsonOut_(peopleOwnerOnly_() || webHomeTrashSave_(body));
      case 'home_trash_link':            return jsonOut_(peopleOwnerOnly_() || webHomeTrashLink_(body));
      case 'home_setup':                 return jsonOut_(peopleOwnerOnly_() || webHomeSetup_(body));
      case 'home_sheet_save':            return jsonOut_(peopleOwnerOnly_() || webHomeSheetSave_(body));
      case 'home_move_project':          return jsonOut_(peopleOwnerOnly_() || webHomeMoveProject_(body));
      case 'home_upkeep_save':           return jsonOut_(peopleOwnerOnly_() || webHomeUpkeepSave_(body));    // HomeUpkeep.js (#274)
      case 'home_upkeep_delete':         return jsonOut_(peopleOwnerOnly_() || webHomeUpkeepDelete_(body));
      case 'home_upkeep_starter':        return jsonOut_(peopleOwnerOnly_() || webHomeUpkeepStarter_(body));
      case 'home_upkeep_tidy':           return jsonOut_(peopleOwnerOnly_() || webHomeUpkeepTidy_(body));
      case 'home_upkeep_done':           return jsonOut_(webHomeUpkeepDone_(body));
      case 'ng_save':                    return jsonOut_(peopleOwnerOnly_() || webNgSave_(body));             // Neighborhoods.js (#273)
      case 'ng_home':                    return jsonOut_(peopleOwnerOnly_() || webNgHome_(body));
      case 'ng_delete':                  return jsonOut_(peopleOwnerOnly_() || webNgDelete_(body));
      case 'ng_import':                  return jsonOut_(peopleOwnerOnly_() || webNgImport_());
      case 'bills_schedule_save':        return jsonOut_(webSaveBillSchedule_(body));
      case 'bills_schedule_account':     return jsonOut_(webSaveBillAccount_(body));
      case 'bills_schedule_migrate':     return jsonOut_(webMigrateBillSchedule_(body));
      case 'phone_payback_mark':         return jsonOut_(webMarkPhonePayback_(body));
      case 'phone_bill_read':            return jsonOut_(webPhoneBillRead_(body));    // PhonePlan.js — reads the bill screenshots (nothing kept)
      case 'phone_bill_write':           return jsonOut_(peopleOwnerOnly_() || webPhoneBillWrite_(body));   // PhonePlan.js — writes one Bill due column in the tracker
      case 'work_day_set':               return jsonOut_(peopleOwnerOnly_() || webWorkDaySet_(body));       // WorkDays.js — office / home / off for a day (and its calendar event)
      case 'work_days_confirm':          return jsonOut_(peopleOwnerOnly_() || webWorkDaysConfirm_(body));  // WorkDays.js — Did you go? as planned
      case 'work_usual_set':             return jsonOut_(peopleOwnerOnly_() || webWorkUsualSet_(body));
      case 'trip_tell_save':             return jsonOut_(peopleOwnerOnly_() || webTripTellSave_(body));       // TripTell.js — People to tell notes
      case 'trip_tell_done':             return jsonOut_(peopleOwnerOnly_() || webTripTellDone_(body));
      case 'trip_tell_delete':           return jsonOut_(peopleOwnerOnly_() || webTripTellDelete_(body));
      case 'trip_tell_add_person':       return jsonOut_(peopleOwnerOnly_() || webTripTellAddPerson_(body));   // a name from a note, into People
      case 'employer_save':              return jsonOut_(peopleOwnerOnly_() || webEmployerSave_(body));     // Employers.js — a profile; the active job's fields go into CONFIG
      case 'employer_delete':            return jsonOut_(peopleOwnerOnly_() || webEmployerDelete_(body));   // Employers.js — removes a profile and its upcoming Pay Day events     // WorkDays.js — the usual week and the goal
      case 'checkin_decision_save':      return jsonOut_(webSaveCheckinDecision_(body));
      case 'checkin_decision_toggle':    return jsonOut_(webToggleCheckinDecision_(body));
      case 'checkin_notes_save':         return jsonOut_(webSaveCheckinNotes_(body));
      case 'gathering_delete':           return jsonOut_(webDeleteGathering_(body));
      case 'gathering_to_shopping':      return jsonOut_(webGatheringToShopping_(body));
      case 'trip_idea_delete':           return jsonOut_(webDeleteTripIdea_(body));
      case 'my_trip_pencil':             return jsonOut_(webMyTripPencil_(body));
      case 'my_trip_update':             return jsonOut_(webMyTripUpdate_(body));
      case 'pp_save':                    return jsonOut_(webPpSave_(body));
      case 'pp_note_add':                return jsonOut_(webPpNoteAdd_(body));
      case 'pp_option_save':             return jsonOut_(webPpOptionSave_(body));
      case 'pp_option_delete':           return jsonOut_(webPpOptionDelete_(body));
      case 'pp_mark_bought':             return jsonOut_(webPpMarkBought_(body));
      case 'pp_old_plan':                return jsonOut_(webPpOldPlan_(body));
      case 'pp_delete':                  return jsonOut_(webPpDelete_(body));
      case 'fp_setup_save':              return jsonOut_(webFpSetupSave_(body));
      case 'cycle_log':                  return jsonOut_(webCycleLog_(body));
      case 'tp_save':                    return jsonOut_(webTpSave_(body));
      case 'tp_delete':                  return jsonOut_(webTpDelete_(body));
      case 'te_set':                     return jsonOut_(webTeSet_(body));
      case 'lu_bag_save':                return jsonOut_(webLuBagSave_(body));
      case 'lu_bag_delete':              return jsonOut_(webLuBagDelete_(body));
      case 'lu_move':                    return jsonOut_(webLuMove_(body));
      case 'lh_item_save':               return jsonOut_(webLhItemSave_(body));
      case 'lh_item_delete':             return jsonOut_(webLhItemDelete_(body));
      case 'lh_tick':                    return jsonOut_(webLhTick_(body));
      case 'lh_oneoff':                  return jsonOut_(webLhOneOff_(body));
      case 'lh_run_set':                 return jsonOut_(webLhRunSet_(body));
      case 'lh_away':                    return jsonOut_(webLhAway_(body));
      case 'lh_away_delete':             return jsonOut_(webLhAwayDelete_(body));
      case 'pk_status':                  return jsonOut_(webPkStatus_(body));
      case 'pk_qty':                     return jsonOut_(webPkQty_(body));
      case 'pk_add':                     return jsonOut_(webPkAdd_(body));
      case 'pk_staple_accept':           return jsonOut_(webPkStapleAccept_(body));
      case 'pk_copy':                    return jsonOut_(webPkCopy_(body));
      case 'pk_outfits_make':            return jsonOut_(webPkOutfitsMake_(body));
      case 'pk_outfits_add':             return jsonOut_(webPkOutfitsAdd_(body));
      case 'pk_checkout_tick':           return jsonOut_(webPkCheckoutTick_(body));
      case 'pk_review_save':             return jsonOut_(webPkReviewSave_(body));
      case 'te_legacy':                  return jsonOut_(webTeLegacy_(body));
      case 'bucket_facts_set':           return jsonOut_(webBucketFactsSet_(body));
      case 'trip_readiness_pack':        return jsonOut_(webTripReadinessPack_(body));
      case 'cycle_edit':                 return jsonOut_(webCycleEdit_(body));
      case 'cycle_end':                  return jsonOut_(webCycleEnd_(body));
      case 'cycle_delete':               return jsonOut_(webCycleDelete_(body));
      case 'fp_block_save':              return jsonOut_(webFpBlockSave_(body));
      case 'fp_block_delete':            return jsonOut_(webFpBlockDelete_(body));
      case 'fp_policy_save':             return jsonOut_(webFpPolicySave_(body));
      case 'fp_policy_reread':           return jsonOut_(webFpPolicyReread_(body));
      case 'fp_item_save':               return jsonOut_(webFpItemSave_(body));
      case 'fp_item_delete':             return jsonOut_(webFpItemDelete_(body));
      case 'fp_gear_to_pp':              return jsonOut_(webFpGearToPp_(body));
      case 'grocery_log':                return jsonOut_(webGroceryLog_(body));
      case 'grocery_update':             return jsonOut_(webGroceryUpdate_(body));
      case 'grocery_delete':             return jsonOut_(webGroceryDelete_(body));
      case 'grocery_stores_save':        return jsonOut_(webGroceryStoresSave_(body));
      case 'trip_option_save':           return jsonOut_(webSaveTripIdeaOption_(body));
      case 'trip_option_delete':         return jsonOut_(webDeleteTripIdeaOption_(body));
      case 'trip_idea_ask':              return jsonOut_(webAskVeraTripIdea_(body));
      case 'trip_option_parse':          return jsonOut_(webParseTripIdeaOptions_(body));
      case 'aria_request_save':          return jsonOut_(webSaveAriaRequest_(body));
      case 'aria_request_withdraw':      return jsonOut_(webWithdrawAriaRequest_(body));
      case 'aria_request_watch':         return jsonOut_(webWatchAriaRequest_(body));
      case 'aria_request_stay':          return jsonOut_(webStayAriaRequest_(body));
      case 'away_set':                   return jsonOut_(webAwaySet_(body));   // Away mode (#246)
      // Settings › Feature Flags and Config (Features.js, #254); owner only, checked inside
      case 'set_feature':                return jsonOut_(webSetFeature_(body));
      case 'set_feature_setting':        return jsonOut_(webSetFeatureSetting_(body));
      case 'config_slack_test':          return jsonOut_(webConfigSlackTest_(body));
      case 'api_key_save':               return jsonOut_(peopleOwnerOnly_() || webApiKeySave_(body));     // Settings.js
      case 'api_key_remove':             return jsonOut_(peopleOwnerOnly_() || webApiKeyRemove_(body));   // Settings.js
      case 'pto_strategy_settings':      return jsonOut_(webPtoStrategySettings_(body));   // PTOStrategy.js (#248)
      case 'pto_close_set':              return jsonOut_(webPtoCloseSet_(body));   // PTOYear.js: set last year's carryover by hand
      case 'pto_plan_accept':            return jsonOut_(webPtoPlanAccept_(body));
      case 'pto_plan_skip':              return jsonOut_(webPtoPlanSkip_(body));
      case 'pto_plan_remove':            return jsonOut_(webPtoPlanRemove_(body));
      case 'pto_plan_follow':            return jsonOut_(webPtoPlanFollow_(body));
      case 'career_resolve_suggestion':  return jsonOut_(webCareerResolveSuggestion_(body));
      // Phase 3: Network, Market, Brand, Exchange.
      case 'career_save_contact':        return jsonOut_(webCareerSaveContact_(body));
      case 'career_delete_contact':      return jsonOut_(webCareerDeleteContact_(body));
      case 'career_touch_contact':       return jsonOut_(webCareerTouchContact_(body));
      case 'career_save_package':        return jsonOut_(webCareerSavePackage_(body));
      case 'career_save_brand':          return jsonOut_(webCareerSaveBrand_(body));
      case 'career_exchange_preview':    return jsonOut_(webCareerExchangePreview_(body));
      case 'career_exchange_import':     return jsonOut_(webCareerExchangeImport_(body));
      case 'career_exchange_export':     return jsonOut_(webCareerExchangeExport_(body));
      case 'career_os_decide':           return jsonOut_(peopleOwnerOnly_() || webCareerOsDecide_(body));   // CareerOs.js (#308)
      case 'career_os_snapshot':         return jsonOut_(peopleOwnerOnly_() || webCareerOsSnapshot_());
      case 'save_household':             return jsonOut_(webSaveHousehold_(body));
      case 'delete_household':           return jsonOut_(webDeleteHousehold_(body));
      case 'save_contact':               return jsonOut_(webSaveContact_(body));
      case 'delete_contact':             return jsonOut_(webDeleteContact_(body));
      case 'save_mailing':               return jsonOut_(webSaveMailing_(body));
      case 'delete_mailing':             return jsonOut_(webDeleteMailing_(body));
      case 'preview_address_import':     return jsonOut_(webPreviewAddressImport_());
      case 'run_address_import':         return jsonOut_(webRunAddressImport_());
      case 'preview_address_repair':     return jsonOut_(webPreviewAddressRepair_());
      case 'run_address_repair':         return jsonOut_(webRunAddressRepair_());
      case 'preview_perk_event_purge':   return jsonOut_(webPreviewPerkEventPurge_());
      case 'run_perk_event_purge':       return jsonOut_(webRunPerkEventPurge_());
      case 'confirm_address':            return jsonOut_(webConfirmAddress_(body));
      case 'address_fav':                return jsonOut_(webAddressFav_(body));   // ★ in People
      case 'mailing_written':            return jsonOut_(webMailingWritten_(body));   // card run: written, not posted
      case 'card_run_save':              return jsonOut_(webCardRunSave_(body));      // card run: receive-by date
      case 'card_run_start':             return jsonOut_(webCardRunStart_(body));     // a new run and who it starts with
      // Neighborhood Watch — Flyer upload (Issue #179)
      case 'extract_flyer':              return jsonOut_(webExtractFlyer_(body));
      case 'save_flyer':                 return jsonOut_(webSaveFlyer_(body));
      default:                           return errOut_('Unknown action: ' + action);
    }
  } catch (err) {
    Logger.log('doPost error: ' + err.message + '\n' + err.stack);
    try { sendSlackLog_('\ud83d\udd34 WebApp error (doPost/' + (action || '?') + '): ' + err.message); } catch (se) {}
    return errOut_('Server error: ' + err.message, 500);
  }
}

// ============================================================
// READ HANDLERS
// ============================================================

// ---- Status ----------------------------------------------------------------

function webGetStatus_() {
  const ss    = getSpreadsheet();
  const sheet = ss.getSheetByName(TABS.FLAGS);

  // Read all travel_* keys from Config tab into a travelConfig map
  // Supports: travel_transit_buffer, travel_customs_buffer,
  //           travel_transit_buffer_IAD, travel_customs_buffer_DCA, etc.
  var travelConfig = { transit_buffer: 120, customs_buffer: 60 };
  try {
    var cfgSheet = ss.getSheetByName(TABS.CONFIG);
    if (cfgSheet) {
      var cfgData = cfgSheet.getDataRange().getValues();
      for (var ci = 0; ci < cfgData.length; ci++) {
        var cfgKey = String(cfgData[ci][0]).trim();
        // Rush hours are text ("06:30-09:30, 15:00-19:00"); parseInt would keep only the 6.
        if (cfgKey === 'travel_rush_hours') { travelConfig.rush_hours = String(cfgData[ci][1]).trim(); continue; }
        var cfgVal = parseInt(String(cfgData[ci][1]).trim(), 10);
        if (cfgKey.indexOf('travel_') === 0 && !isNaN(cfgVal)) {
          // strip 'travel_' prefix → e.g. 'transit_buffer', 'transit_buffer_IAD'
          travelConfig[cfgKey.substring(7)] = cfgVal;
        }
      }
    }
  } catch(e) {}
  // The card needs to know which airports are home (drive there, customs on the
  // way back) and the home country (which legs are international).
  try {
    var tcCfg = getConfigValues();
    travelConfig.home_airports = String(tcCfg['home_airports'] || 'IAD, DCA, BWI').toUpperCase()
      .split(/[^A-Z]+/).filter(function(c) { return /^[A-Z]{3}$/.test(c); });
    travelConfig.home_country = String(tcCfg['home_country'] || 'United States').trim() || 'United States';
  } catch(e) {}

  if (!sheet || sheet.getLastRow() < 2) {
    return { ok: true, totalFlags: 0, activeFlags: 0, high: 0, medium: 0, low: 0, lastRun: null,
             travelConfig: travelConfig, rosterLinks: rosterLinks_(getConfigValues()) };
  }

  const numRows = sheet.getLastRow() - 1;
  const data    = sheet.getRange(2, 1, numRows, FLAG_HEADERS.length).getValues();
  const all     = data.filter(function(r) { return r[0] !== ''; });

  const active = all.filter(function(r) {
    return String(r[6]).toLowerCase() !== 'yes' &&
           String(r[8]).toLowerCase() !== 'yes';
  });

  // Most recent flag date = last run approximation
  const lastRun = all.length > 0 ? all[all.length - 1][1] : null;

  // Feature flags for dashboard tab visibility (Issue #134)
  // Keys default to enabled when missing from Config tab.
  var featureCfg  = getConfigValues();
  var featureKeys = [
    // Tab visibility
    'pantry', 'takeouts', 'experiments', 'wish_list',
    'morning_routine', 'wishlists', 'loyalty_programs',
    'financial_scenarios', 'fitness',
    // Backend / behavioural feature flags
    'email_parser', 'pretrip_briefing', 'posttrip_capture',
    'gym_tracker', 'google_tasks', 'weekend_planner',
    'pacing', 'reminders', 'explorer', 'email_admin',
    'day_sequencing',
  ];
  var features = {};
  featureKeys.forEach(function(k) {
    var raw = featureCfg[k + '_enabled'];
    features[k] = (raw === undefined || raw.toLowerCase() !== 'false');
  });
  // Every feature in Settings › Feature Flags (#254), with its pause and what it needs, and the
  // dashboard screens to leave out while their feature is off.
  var hiddenScreens = [];
  try {
    var fToday = featureIsoToday_();
    FEATURES_.forEach(function(f) { features[f.k] = featureStateFrom_(f.k, featureCfg, fToday) === 'on'; });
    hiddenScreens = featureHiddenScreens_(featureCfg, fToday);
  } catch (fErr) { Logger.log('status features (non-fatal): ' + fErr.message); }

  return {
    ok:             true,
    totalFlags:     all.length,
    activeFlags:    active.length,
    high:           active.filter(function(r) { return r[5] === 'High';   }).length,
    medium:         active.filter(function(r) { return r[5] === 'Medium'; }).length,
    low:            active.filter(function(r) { return r[5] === 'Low';    }).length,
    lastRun:      formatDateVal_(lastRun),
    travelConfig: travelConfig,
    features:     features,
    hiddenScreens: hiddenScreens,
    rosterLinks:  rosterLinks_(featureCfg),
  };
}

var ROSTER_NAMES_ = ['PIES', 'VERA', 'WILLA', 'TESS', 'HAILEY', 'ARIA'];

/**
 * Links for the Home roster ("Your assistants"), one Config row each:
 * roster_link_pies … roster_link_aria. A row holds a full http(s) link, or a bare
 * Google Sheets id, which becomes that sheet's link. Read here, at run time,
 * because the repo is public: no link or sheet id is ever written in code.
 *
 * WILLA and TESS fall back to the sheets VERA already knows (planner_sheet_id,
 * career_alert_sheet_id) while their row is blank. Anything else gives '', and
 * the dashboard shows the name unlinked.
 */
function rosterLinks_(cfg) {
  cfg = cfg || {};
  var url = function(v) {
    v = String(v || '').trim();
    if (/^https?:\/\/[^\s"'<>]+$/i.test(v)) return v;
    return /^[A-Za-z0-9_-]{20,}$/.test(v) ? 'https://docs.google.com/spreadsheets/d/' + v + '/edit' : '';
  };
  var fallback = { WILLA: cfg.planner_sheet_id, TESS: cfg.career_alert_sheet_id };
  var out = {};
  ROSTER_NAMES_.forEach(function(n) {
    out[n] = url(cfg['roster_link_' + n.toLowerCase()]) || url(fallback[n]);
  });
  return out;
}

// ---- Flags -----------------------------------------------------------------

function webGetFlags_(e) {
  const filter = e.parameter && e.parameter.filter; // 'active' or omit for all
  const ss     = getSpreadsheet();
  const sheet  = ss.getSheetByName(TABS.FLAGS);

  if (!sheet || sheet.getLastRow() < 2) return { ok: true, flags: [] };

  const numRows = sheet.getLastRow() - 1;
  const data    = sheet.getRange(2, 1, numRows, FLAG_HEADERS.length).getValues();
  let rows      = data.filter(function(r) { return r[0] !== ''; });

  if (filter === 'active') {
    rows = rows.filter(function(r) {
      return String(r[6]).toLowerCase() !== 'yes' &&
             String(r[8]).toLowerCase() !== 'yes';
    });
  }

  const flags = rows.map(function(r) {
    return {
      id:           String(r[0]),
      date:         formatDateVal_(r[1]),
      source:       String(r[2] || ''),
      flag:         String(r[3] || ''),
      reason:       String(r[4] || ''),
      urgency:      String(r[5] || 'Low'),
      acknowledged: String(r[6]).toLowerCase() === 'yes',
      snoozedUntil: formatDateVal_(r[7]),
      resolved:     String(r[8]).toLowerCase() === 'yes',
      key:          String(r[9] || ''),
      escalated:    String(r[10] || ''),
      due:          flagDueCell_(r[11]),
      auto:         !!flagAutoOf_(r[9]),
      clears:       (flagAutoOf_(r[9]) || {}).clears || '',
    };
  });

  // Quieted by VERA (#260): still listed, under its own group, with Keep showing these.
  try {
    var quiet = typeof getQuietPatterns_ === 'function' ? getQuietPatterns_() : [];
    if (quiet.length) flags.forEach(function(f) { if (slIsQuietKey_(f.key, quiet)) { f.vq = true; f.pattern = extractKeyPattern_(f.key); } });
  } catch (vqErr) { Logger.log('webGetFlags_: quiet patterns (non-fatal) — ' + vqErr.message); }

  // Snooze habits (Learning.js): the kind's usual snooze, offered first in the menu.
  try {
    if (typeof rlSnoozes_ === 'function') { var snz = rlSnoozes_(); if (Object.keys(snz).length) flags.forEach(function(f) { var u = rlUsualSnoozeFor_(f.key, snz); if (u) f.usualSnooze = { choice: u.choice, label: u.label }; }); }
  } catch (snErr) { Logger.log('webGetFlags_: snooze habits (non-fatal) — ' + snErr.message); }

  // Each flag's Task (FlagsTasks.js): made from it, or named by it in quotes. The card then handles
  // the Task itself instead of offering a second one, and the Task isn't announced again elsewhere.
  try {
    if (typeof ftLinkTask_ === 'function' && flags.length) {
      var tIdx = ftTaskIndex_(), tToday = ftToday_();
      if (tIdx.length) flags.forEach(function(f) { var t = ftLinkTask_(f, tIdx, tToday); if (t) f.task = t; });
    }
  } catch (ftErr) { Logger.log('webGetFlags_: tasks (non-fatal) — ' + ftErr.message); }

  // A clash carries both sides, the You line and the Task to make (Clashes.js, #269).
  try {
    if (typeof clFlagInfo_ === 'function') flags.forEach(function(f) { if (f.key.indexOf('CLASH-') === 0 && !f.resolved) { var ci = clFlagInfo_(f.key); if (ci) f.clash = ci; } });
  } catch (clErr) { Logger.log('webGetFlags_: clashes (non-fatal) — ' + clErr.message); }

  // A loose appointment title carries the title now and the standard one (ApptTitles.js, #295).
  try {
    if (typeof atFlagInfo_ === 'function') flags.forEach(function(f) { if (f.key.indexOf('APPTNAME|') === 0 && !f.resolved) { var ai = atFlagInfo_(f.key); if (ai) f.apptTitle = ai; } });
  } catch (atErr) { Logger.log('webGetFlags_: appointment titles (non-fatal) — ' + atErr.message); }
  // A to-do event carries its title and the task VERA suggests (TodoEvents.js, #304).
  try {
    if (typeof teFlagInfo_ === 'function') flags.forEach(function(f) { if (f.key.indexOf('TODOEV|') === 0 && !f.resolved) { var ti = teFlagInfo_(f.key); if (ti) f.todoEvent = ti; } });
  } catch (teErr) { Logger.log('webGetFlags_: to-do events (non-fatal) — ' + teErr.message); }

  // A move's checklist carries its lines and ticks (MoveChecklist.js, #291).
  try {
    if (typeof mvcFlagInfo_ === 'function') flags.forEach(function(f) { if (f.key.indexOf('MOVE|') === 0 && !f.resolved) { var mi = mvcFlagInfo_(f.key); if (mi) f.moveCheck = mi; } });
  } catch (mvErr) { Logger.log('webGetFlags_: move checklist (non-fatal) — ' + mvErr.message); }
  // An AI-off drill flag carries quiet nights to pick, or the re-test (AiDrill.js, #267).
  try {
    if (typeof adFlagInfo_ === 'function') flags.forEach(function(f) { if (f.key.indexOf('AIDRILL|') === 0 && !f.resolved) { var di = adFlagInfo_(f.key); if (di) f.aiDrill = di; } });
  } catch (adErr) { Logger.log('webGetFlags_: AI-off drill (non-fatal) — ' + adErr.message); }

  // A trip details flag carries its questions, answered on the card (TripDetails.js, #280).
  try {
    if (typeof tdFlagInfo_ === 'function') flags.forEach(function(f) { if (f.key.indexOf('TRIPINFO|') === 0 && !f.resolved) { var ti = tdFlagInfo_(f.key); if (ti) f.tripInfo = ti; } });
  } catch (tdErr) { Logger.log('webGetFlags_: trip details (non-fatal) — ' + tdErr.message); }

  // A combined "Use soon" flag carries its foods, for a Used it button each (OnHand.js).
  try {
    if (typeof ohFlagItems_ === 'function' && flags.some(function(f) { return f.key.indexOf('ONHAND|OH-') === 0 && !f.resolved; })) {
      var byId = {}; ohRead_(ohSheet_()).forEach(function(x) { byId[x.id] = x; });
      flags.forEach(function(f) { if (f.key.indexOf('ONHAND|OH-') === 0) f.items = ohFlagItems_(f.key, byId); });
    }
  } catch (ohErr) { Logger.log('webGetFlags_: on hand (non-fatal) — ' + ohErr.message); }
  return { ok: true, count: flags.length, flags: flags };
}

// ---- Tasks -----------------------------------------------------------------

/**
 * Returns open tasks from the user's 'My Tasks' Google Task list.
 * Filters to: overdue, no due date, or due within the next 14 days.
 * Detects recurring tasks (same title appears multiple times with different due dates).
 * Requires the Advanced Google Services "Tasks API" to be enabled for completion;
 * reading works via basic TasksApp.
 * @returns {{ ok: boolean, tasks: Array, disabled?: boolean }}
 */
function webGetGoogleTasks_() {
  var cfg = getConfigValues();
  if ((cfg['google_tasks_enabled'] || 'true') === 'false') {
    return { ok: true, tasks: [], disabled: true };
  }

  try {
    // Use Advanced Tasks API (same service already required by webCompleteGoogleTask_).
    // Tasks API must be enabled: Apps Script editor → + (Add a service) → Tasks API.
    var tz    = Session.getScriptTimeZone();
    var today = new Date(); today.setHours(0, 0, 0, 0);

    // Collect all tasks from all task lists
    var allItems = [];
    var listRes  = Tasks.Tasklists.list({ maxResults: 20 });
    var lists    = (listRes && listRes.items) || [];
    lists.forEach(function(list) {
      try {
        var pageToken = null;
        do {
          var opts = { showCompleted: false, showHidden: false, maxResults: 100 };
          if (pageToken) opts.pageToken = pageToken;
          var tasksRes = Tasks.Tasks.list(list.id, opts);
          var items    = (tasksRes && tasksRes.items) || [];
          items.forEach(function(t) { t.__listId = list.id; allItems.push(t); });
          pageToken = (tasksRes && tasksRes.nextPageToken) || null;
        } while (pageToken);
      } catch (listErr) {
        Logger.log('webGetGoogleTasks_: error reading list ' + list.id + ' — ' + listErr.message);
      }
    });

    // Recurring detection: title appearing 2+ times across all lists
    var titleDates = {};
    allItems.forEach(function(t) {
      if (t.status === 'completed') return;
      var tit = (t.title || '').trim();
      if (!titleDates[tit]) titleDates[tit] = [];
      if (t.due) titleDates[tit].push(t.due);
    });

    var result = [];
    allItems.forEach(function(t) {
      if (t.status === 'completed') return;
      if (String(t.notes || '').indexOf('VERA task:') !== -1) return;   // VERA's own copy (#313): it's already in Tasks

      var dueDate = t.due ? new Date(t.due) : null;
      if (dueDate) dueDate.setHours(0, 0, 0, 0);

      var daysUntilDue = dueDate !== null
        ? Math.floor((dueDate.getTime() - today.getTime()) / 86400000)
        : null;
      var isOverdue = daysUntilDue !== null && daysUntilDue < 0;
      var dueStr    = dueDate ? Utilities.formatDate(dueDate, tz, 'yyyy-MM-dd') : '';
      var titleStr  = (t.title || '').trim() || '(untitled)';

      var uniqueDates = {};
      (titleDates[titleStr] || []).forEach(function(d) { uniqueDates[d] = true; });
      var isRecurring = Object.keys(uniqueDates).length > 1;

      result.push({
        id:           t.id,
        listId:       t.__listId,
        title:        titleStr,
        task:         titleStr,
        due:          dueStr,
        dueDate:      dueStr,
        notes:        t.notes || '',
        status:       t.status,
        isOverdue:    isOverdue,
        daysUntilDue: daysUntilDue,
        ageInDays:    0,
        isNeglected:  false,
        recurring:    isRecurring ? 'recurring' : '',
        source:       'google',
      });
    });

    // Sort: overdue first, then by due date ascending, undated last
    result.sort(function(a, b) {
      if (a.isOverdue && !b.isOverdue) return -1;
      if (!a.isOverdue && b.isOverdue) return 1;
      if (a.dueDate && b.dueDate) return a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0;
      if (a.dueDate && !b.dueDate)  return -1;
      if (!a.dueDate && b.dueDate)  return 1;
      return 0;
    });

    Logger.log('webGetGoogleTasks_: ' + result.length + ' task(s) returned');
    return { ok: true, tasks: result };
  } catch (err) {
    Logger.log('webGetGoogleTasks_ error: ' + err.message);
    return { ok: true, tasks: [], error: err.message };
  }
}

/**
 * Marks a Google Task complete by ID, in its own list (listId, from get_google_tasks;
 * without one, the list that holds it is looked up).
 * PATCH, never UPDATE: update replaces the whole task, so sending only the status
 * blanked its title, notes and due date (a recurring task's done copies had no name).
 * Requires Advanced Google Services — Tasks API to be enabled in Apps Script.
 * @param {Object} e  Apps Script event (GET)
 * @returns {{ ok: boolean, id: string }}
 */
function webCompleteGoogleTask_(e) {
  var id = e && e.parameter && e.parameter.id;
  var listId = e && e.parameter && e.parameter.listId;
  if (!id) return { ok: false, error: 'id param required' };

  try {
    if (!listId) {
      var lists = (Tasks.Tasklists.list({ maxResults: 20 }) || {}).items || [];
      for (var i = 0; i < lists.length && !listId; i++) {
        try { if (Tasks.Tasks.get(lists[i].id, id)) listId = lists[i].id; } catch (notHere) {}
      }
    }
    if (!listId) return { ok: false, error: 'That task wasn’t found in any of your Google Tasks lists' };

    Tasks.Tasks.patch({ status: 'completed' }, listId, id);
    Logger.log('webCompleteGoogleTask_: completed task ' + id);
    return { ok: true, id: id };
  } catch (err) {
    Logger.log('webCompleteGoogleTask_ error: ' + err.message);
    return { ok: false, error: err.message };
  }
}

function webGetTasks_() {
  const tasks = getOpenTasks(); // reuse Tasks.js
  // The flag each task was made from (its text, and whether it's still open), and
  // what was checked off this week (FlagsTasks.js).
  let doneThisWeek = [];
  try {
    const idx = tasks.some(function(t) { return t.flagId; }) ? ftFlagIndex_() : {};
    tasks.forEach(function(t) { const f = t.flagId && idx[t.flagId]; if (f) t.flag = { id: t.flagId, flag: f.flag, resolved: f.resolved, auto: f.auto }; });
    const sheet = getSpreadsheet().getSheetByName(TABS.TASKS);
    if (sheet && sheet.getLastRow() >= 2) {
      const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, Math.min(TASK_HEADERS.length, sheet.getMaxColumns ? sheet.getMaxColumns() : TASK_HEADERS.length)).getValues();
      doneThisWeek = tasksDoneRecent_(rows, ftToday_(), 7, TASK_HEADERS.indexOf('Completed'));
    }
  } catch (e) { Logger.log('webGetTasks_: ' + e.message); }
  // Links (#313, #297): which tasks have a Google copy and which show on Joint Chaos.
  try { if (typeof tkLinksById_ === 'function') { const ln = tkLinksById_(); tasks.forEach(function(t) { const l = ln[String(t.id)]; if (l) { t.onCalendar = l.onCalendar; t.google = l.google; } }); } } catch (e) { Logger.log('webGetTasks_: links (non-fatal) — ' + e.message); }
  // A recurring task you do on your own schedule: the suggested change (Learning.js).
  try { if (typeof rlTaskHints_ === 'function') rlTaskHints_(tasks, rlTasks_(), ftToday_()); } catch (e) { Logger.log('webGetTasks_: hints (non-fatal) — ' + e.message); }
  // Away: home chores fold into one paused line, out of the list and the counts (HomeAway.js).
  let split = { tasks: tasks, paused: null };
  try { if (typeof haSplitTasks_ === 'function') split = haSplitTasks_(tasks, haWindowNow_()); } catch (e) { Logger.log('webGetTasks_: away (non-fatal) — ' + e.message); }
  return { ok: true, count: split.tasks.length, tasks: split.tasks, paused: split.paused, doneThisWeek: doneThisWeek };
}

// ---- Summaries -------------------------------------------------------------

function webGetSummaries_() {
  // Read Summaries tab only (life intelligence: SAT, Transactions, external sheets).
  // Metrics tab (VERA's internal counts) is intentionally excluded from the dashboard.
  const ss        = getSpreadsheet();
  const summaries = readSummaryTab_(ss, TABS.SUMMARIES);
  return { ok: true, count: summaries.length, summaries: summaries };
}

// ============================================================
// WRITE HANDLERS
// ============================================================

// ---- Find a flag row by ID -------------------------------------------------

function findFlagRow_(id) {
  if (!id) throw new Error('Missing flag ID');

  const ss    = getSpreadsheet();
  const sheet = ss.getSheetByName(TABS.FLAGS);
  if (!sheet || sheet.getLastRow() < 2) throw new Error('Flags sheet is empty');

  const numRows = sheet.getLastRow() - 1;
  const ids     = sheet.getRange(2, 1, numRows, 1).getValues();

  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === String(id).trim()) {
      return { sheet: sheet, rowNum: i + 2 };
    }
  }
  throw new Error('Flag not found: ' + id);
}

// ---- Acknowledge -----------------------------------------------------------

function webAcknowledge_(id) {
  const found = findFlagRow_(id);
  found.sheet.getRange(found.rowNum, 7).setValue('Yes'); // Column G

  // Signal Learning: record outcome so VERA can learn from user engagement
  try {
    const flagKey = found.sheet.getRange(found.rowNum, 10).getValue(); // Column J: Key
    if (flagKey) recordFlagOutcome_(String(flagKey), 'acknowledged');
  } catch (slErr) {
    Logger.log('SignalLearning: ack hook error (non-fatal) — ' + slErr.message);
  }

  return { ok: true, id: id, action: 'acknowledged' };
}

// ---- Snooze ----------------------------------------------------------------

function webSnooze_(id, days, until) {
  const found     = findFlagRow_(id);
  // Until a date (Tomorrow, Monday, Pick a date…) or for a number of days (FlagsTasks.js).
  const when      = flagSnoozeUntil_(until, days, ftToday_());
  if (!when.ok) return { ok: false, error: when.error };
  const untilStr  = when.until;

  found.sheet.getRange(found.rowNum, 8).setValue(untilStr); // Column H

  // Signal Learning: record outcome
  try {
    const flagKey = found.sheet.getRange(found.rowNum, 10).getValue(); // Column J: Key
    if (flagKey) recordFlagOutcome_(String(flagKey), 'snoozed');
    if (flagKey && typeof rlNoteSnooze_ === 'function') rlNoteSnooze_(String(flagKey), until, days, ftToday_());   // snooze habits (Learning.js)
  } catch (slErr) {
    Logger.log('SignalLearning: snooze hook error (non-fatal) — ' + slErr.message);
  }

  return { ok: true, id: id, action: 'snoozed', snoozedUntil: untilStr };
}

// ---- Resolve ---------------------------------------------------------------

function webResolve_(id) {
  const found = findFlagRow_(id);
  const row = found.sheet.getRange(found.rowNum, 1, 1, FLAG_HEADERS.length).getValues()[0];
  found.sheet.getRange(found.rowNum, 9).setValue('Yes'); // Column I
  // #258: its topic stays quiet until its date passes (7 days with none). An automatic
  // flag isn't reopened by its check meanwhile (FlagQuiet.js).
  let quietUntil = '';
  try { quietUntil = fqRemember_(row, 'resolved'); } catch (fqErr) { Logger.log('webResolve_: quiet (non-fatal) — ' + fqErr.message); }
  // A combined "Use soon" flag: Resolve means every food on it was used (OnHand.js).
  try { if (typeof ohFlagIds_ === 'function') ohMarkUsed_(ohFlagIds_(row[9])); } catch (ohErr) { Logger.log('webResolve_: on hand (non-fatal) — ' + ohErr.message); }

  // Signal Learning: record outcome
  try {
    const flagKey = found.sheet.getRange(found.rowNum, 10).getValue(); // Column J: Key
    if (flagKey) recordFlagOutcome_(String(flagKey), 'resolved');
  } catch (slErr) {
    Logger.log('SignalLearning: resolve hook error (non-fatal) — ' + slErr.message);
  }

  return { ok: true, id: id, action: 'resolved', quietUntil: quietUntil };
}

// ---- Complete task ----------------------------------------------------------

function findTaskRow_(id) {
  if (!id) throw new Error('Missing task ID');

  const ss    = getSpreadsheet();
  const sheet = ss.getSheetByName(TABS.TASKS);
  if (!sheet || sheet.getLastRow() < 2) throw new Error('Tasks sheet is empty');

  // Row-based fallback ID (tasks without a Column A value get TASK-R{sheetRow})
  if (String(id).indexOf('TASK-R') === 0) {
    const rowNum = parseInt(String(id).substring(6), 10);
    if (!isNaN(rowNum) && rowNum >= 2) return { sheet: sheet, rowNum: rowNum };
    throw new Error('Invalid row-based task ID: ' + id);
  }

  // Normal: search Column A for the explicit ID
  const numRows = sheet.getLastRow() - 1;
  const ids     = sheet.getRange(2, 1, numRows, 1).getValues();

  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === String(id).trim()) {
      return { sheet: sheet, rowNum: i + 2 };
    }
  }
  throw new Error('Task not found: ' + id);
}

// ---- Recurring helper — compute next due date from a frequency string --------
/**
 * Given a base date and a recurring frequency string, returns the next Date.
 * Understands: Daily, Weekly, Bi-Weekly, Monthly, Quarterly, Semi-Annual,
 * Yearly/Annual, and "Every N days/weeks/months/years" (also without "every"): parseCadence_.
 * Returns null if the recurring string is empty or unrecognised as recurring.
 */
var DAY_NAMES_ = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];

// Returns the target weekday index (0=Sun…6=Sat) if recurringStr is a day-of-week
// pattern like "every sunday" or "every monday". Returns -1 otherwise.
function parseDayOfWeek_(recurringStr) {
  var s = String(recurringStr || '').trim().toLowerCase();
  var m = s.match(/^every\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)$/);
  if (!m) return -1;
  return DAY_NAMES_.indexOf(m[1]);
}

// Given a base date and a target weekday index, returns the next date (strictly
// after base) that falls on that weekday.
function nextWeekday_(base, targetDay) {
  var d = new Date(base);
  d.setHours(0, 0, 0, 0);
  var diff = ((targetDay - d.getDay()) + 7) % 7;
  if (diff === 0) diff = 7; // always move forward at least one day
  d.setDate(d.getDate() + diff);
  return d;
}

// Returns true if this recurring value anchors to a fixed weekday and should
// never drift (day-of-week patterns OR plain "weekly" which preserves the
// original due-date's weekday).
function isWeekdayAnchored_(recurringStr) {
  var s = String(recurringStr || '').trim().toLowerCase();
  return s === 'weekly' || parseDayOfWeek_(s) !== -1;
}

// ── CadenceRules (#312): the same text in WebApp.js and docs/app.js ──
// Repeats on chosen days: "every tue, thu" / "weekdays" → {days}; "monthly on the 1st and 15th" → {monthDays};
// "monthly on the last friday" / "2nd monday" → {nth, weekday}. Pure; null when it isn't one of these.
var CAD_DAYS_ = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
function cadDay_(t) {
  t = String(t || '').trim();
  if (t.length < 3) return -1;
  var full = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  for (var i = 0; i < 7; i++) if (full[i].indexOf(t) === 0) return i;
  return -1;
}
function cadRuleParse_(v) {
  var s = String(v == null ? '' : v).trim().toLowerCase().replace(/\s+/g, ' ');
  if (!s) return null;
  if (/^(every )?weekdays?$|^every weekday$|^mon(day)?(-| to | through )fri(day)?$/.test(s)) return { days: [1, 2, 3, 4, 5] };
  var o = '(1st|2nd|3rd|4th|first|second|third|fourth|last)';
  var nm = s.match(new RegExp('^(?:every |monthly on |on )?(?:the )?' + o + ' ([a-z]+)(?: of (?:each|every|the) month)?$'));
  if (nm && cadDay_(nm[2]) !== -1) {
    var nth = { '1st': 1, first: 1, '2nd': 2, second: 2, '3rd': 3, third: 3, '4th': 4, fourth: 4, last: -1 }[nm[1]];
    return { nth: nth, weekday: cadDay_(nm[2]) };
  }
  var md = s.match(/^(monthly on |every month on |on )?(?:the )?(\d{1,2}(?:st|nd|rd|th)?(?:(?:, ?| and | ?& ?| ?, and )(?:the )?\d{1,2}(?:st|nd|rd|th)?)*)( of (?:each|every|the) month)?$/);
  if (md && (md[1] || md[3] || /\d(st|nd|rd|th)/.test(md[2]))) {
    var nums = md[2].match(/\d{1,2}/g).map(Number);
    if (nums.every(function(n) { return n >= 1 && n <= 31; })) return { monthDays: nums.filter(function(n, i) { return nums.indexOf(n) === i; }).sort(function(a, b) { return a - b; }) };
  }
  var dl = s.replace(/^every /, '').replace(/^on /, '');
  var parts = dl.split(/ ?, ?and | ?, ?| and | ?& ?/).filter(Boolean);
  if (parts.length && (/^every /.test(s) || parts.length > 1)) {
    var days = parts.map(cadDay_);
    if (days.every(function(d) { return d !== -1; })) return { days: days.filter(function(d, i) { return days.indexOf(d) === i; }).sort(function(a, b) { return a - b; }) };
  }
  return null;
}
/** Pure: the first date strictly after d (a Date at midnight) that the rule falls on. */
function cadRuleNext_(d, c) {
  var x = new Date(d); x.setHours(0, 0, 0, 0);
  var last = function(y, m) { return new Date(y, m + 1, 0).getDate(); };
  if (c.days) { for (var i = 1; i <= 7; i++) { var t = new Date(x); t.setDate(x.getDate() + i); if (c.days.indexOf(t.getDay()) !== -1) return t; } return null; }
  for (var k = 0; k < 15; k++) {
    var y = x.getFullYear(), m = x.getMonth() + k, base = new Date(y, m, 1), yy = base.getFullYear(), mm = base.getMonth(), cands = [];
    if (c.monthDays) cands = c.monthDays.map(function(n) { return new Date(yy, mm, Math.min(n, last(yy, mm))); });
    else if (c.nth != null) {
      if (c.nth > 0) { var first = new Date(yy, mm, 1), off = ((c.weekday - first.getDay()) + 7) % 7, day = 1 + off + 7 * (c.nth - 1); if (day <= last(yy, mm)) cands = [new Date(yy, mm, day)]; }
      else { var end = new Date(yy, mm, last(yy, mm)); end.setDate(end.getDate() - (((end.getDay() - c.weekday) + 7) % 7)); cands = [end]; }
    }
    cands.sort(function(a, b) { return a - b; });
    for (var j = 0; j < cands.length; j++) if (cands[j] > x) return cands[j];
  }
  return null;
}
/** Pure: the words for a rule, which cadRuleParse_ reads back ("Every Tue, Thu", "Weekdays", "Monthly on the 1st and 15th"). */
function cadRuleLabel_(c) {
  var cap = function(i) { var s = CAD_DAYS_[i]; return s.charAt(0).toUpperCase() + s.slice(1); };
  var ord = function(n) { var t = n % 100; return n + ((t >= 11 && t <= 13) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th')); };
  var join = function(a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; };
  if (c.days) return c.days.join(',') === '1,2,3,4,5' ? 'Weekdays' : 'Every ' + c.days.map(cap).join(', ');
  if (c.monthDays) return 'Monthly on the ' + join(c.monthDays.map(ord));
  if (c.nth != null) return 'Monthly on the ' + (c.nth === -1 ? 'last' : ord(c.nth)) + ' ' + ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][c.weekday];
  return '';
}
// ── end CadenceRules ──

/**
 * Pure: what a cadence means. → { unit: 'day'|'week'|'month'|'year', n }, { weekday }, { none: true }
 * for no repeat, or null when it can't be read. Understands the presets (Daily … Yearly) and
 * "Every N days/weeks/months/years" (also without "every"), N from 1 to 99.
 */
function parseCadence_(recurringStr) {
  var s = String(recurringStr == null ? '' : recurringStr).trim().toLowerCase().replace(/\s+/g, ' ');
  if (!s || s === 'no' || s === 'false' || s === '0') return { none: true };
  var wd = parseDayOfWeek_(s);
  if (wd !== -1) return { weekday: wd };
  var rule = typeof cadRuleParse_ === 'function' ? cadRuleParse_(s) : null;   // chosen days (#312)
  if (rule) return rule;
  var named = { 'daily': ['day', 1], 'weekly': ['week', 1], 'bi-weekly': ['week', 2], 'biweekly': ['week', 2], 'fortnightly': ['week', 2],
    'every other week': ['week', 2], 'monthly': ['month', 1], 'quarterly': ['month', 3], 'semi-annual': ['month', 6], 'semi annual': ['month', 6],
    'semiannual': ['month', 6], 'yearly': ['year', 1], 'annual': ['year', 1], 'annually': ['year', 1], 'every year': ['year', 1] };
  if (named[s]) return { unit: named[s][0], n: named[s][1] };
  var m = s.match(/^(?:every )?(?:(\d{1,2}) ?)?(day|week|month|year)s?$/);
  if (m && (m[1] == null || +m[1] >= 1)) return { unit: m[2], n: m[1] == null ? 1 : +m[1] };
  return null;
}

/** Pure: '' when VERA can read a cadence, else why not (a new task's cadence is checked on save). */
function cadenceProblem_(recurringStr) {
  return parseCadence_(recurringStr) ? '' : 'VERA can’t read the repeat "' + String(recurringStr).trim() + '". Pick a preset, or Custom: every N days, weeks, months or years, on chosen days (every Tue, Thu), or monthly on a date (1st and 15th) or a weekday (last Friday).';
}

/** Pure: a date N months on, kept on the same day or the month's last day (Jan 31 → Feb 28 → Mar 31). */
function addMonthsClamped_(date, n) {
  var d = new Date(date), day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + n);
  var last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return d;
}

function computeNextDueDate_(fromDate, recurringStr) {
  var s = String(recurringStr || '').trim().toLowerCase();
  if (!s || s === 'no' || s === 'false' || s === '0') return null;

  var base = fromDate instanceof Date ? new Date(fromDate) : new Date();
  base.setHours(0, 0, 0, 0);
  var next = new Date(base);

  // Explicit day-of-week: "every sunday", "every monday", etc.
  var targetDay = parseDayOfWeek_(s);
  if (targetDay !== -1) {
    return nextWeekday_(base, targetDay);
  }

  var c = parseCadence_(s);
  if (c && (c.days || c.monthDays || c.nth != null)) return cadRuleNext_(base, c);   // chosen days (#312)
  if (!c) c = { unit: 'month', n: 1 };   // an old, unreadable value keeps its old meaning (monthly); new ones are refused on save
  if (c.unit === 'day')   next.setDate(next.getDate() + c.n);
  if (c.unit === 'week')  next.setDate(next.getDate() + 7 * c.n);
  if (c.unit === 'month') next = addMonthsClamped_(next, c.n);
  if (c.unit === 'year')  next = addMonthsClamped_(next, 12 * c.n);
  return next;
}

function webCompleteTask_(id, opts) {
  opts = opts || {};
  const found = findTaskRow_(id);
  found.sheet.getRange(found.rowNum, 5).setValue('Done'); // Column E = Status
  // Linked copies (#313 Google Tasks, #297 Joint Chaos): the Google task is ticked too (unless it was
  // ticked in Google), and the calendar event comes off. Neither can stop the completion.
  const gtRef = typeof gtRef_ === 'function' ? gtRef_(gtCell_(found.sheet, found.rowNum)) : null;
  let linkWarn = '';
  if (gtRef && !opts.fromGoogle) { const gp = gtCompleteRef_(gtRef); if (gp) linkWarn = 'Done in VERA; Google Tasks said: ' + gp; }
  const onCal = typeof tkCalSync_ === 'function' ? tkOnRow_(found.sheet, found.rowNum) : false;
  if (typeof tkCalSync_ === 'function') tkCalSync_(found.sheet, found.rowNum);
  // The day it was checked off, for "Done this week"; and the flag it was made from (FlagsTasks.js).
  ftCompletedHeader_(found.sheet);
  found.sheet.getRange(found.rowNum, ftCompletedCol_()).setValue(ftToday_());
  const flagged = String(found.sheet.getRange(found.rowNum, ftFlaggedCol_()).getValue() || '').trim();
  let flag = flagged ? ftSettleFlagFor_(flagged) : '';
  // A flag that names this Task in quotes is the same item: it closes with it (one item, one place).
  try { if (!flag && typeof ftSettleNamedFlags_ === 'function' && ftSettleNamedFlags_(String(found.sheet.getRange(found.rowNum, 2).getValue() || ''))) flag = 'resolved'; } catch (nfErr) { Logger.log('complete_task named flags: ' + nfErr.message); }

  // ---- Auto-regenerate if recurring --------------------------------------
  // TASK_HEADERS: ID(1) | Task(2) | Added Date(3) | Due Date(4) | Status(5) | Recurring(6) | Notes(7) | Flagged(8)
  const rowData      = found.sheet.getRange(found.rowNum, 1, 1, TASK_HEADERS.length).getValues()[0];
  const taskText     = String(rowData[1] || '').trim();
  const dueRaw       = rowData[3];
  const recurringVal = String(rowData[5] || '').trim();
  const notes        = String(rowData[6] || '').trim();
  // A Task mirrored from a trip list item ticks the item too (TripList.js).
  if (typeof tlTaskDone_ === 'function' && notes.indexOf('VERA trip list:') !== -1) { try { tlTaskDone_(notes); } catch (tlErr) { Logger.log('complete_task trip list: ' + tlErr.message); } }
  // Ticking a contacts change makes the next one, due a lens life from today (Eyes.js #270).
  if (typeof eySyncTasks_ === 'function' && notes.indexOf('VERA eyes:change|') !== -1) { try { eySyncTasks_(); } catch (eyErr) { Logger.log('complete_task eyes: ' + eyErr.message); } }
  var homeTrash = typeof hmTrashAdjust_ === 'function' && notes.indexOf('VERA home trash:') !== -1;
  // A home's upkeep Task logs its job, and the next Task is dated from today (HomeUpkeep.js #274).
  if (typeof huSyncTasks_ === 'function' && notes.indexOf('VERA home upkeep:') !== -1) { try { huSyncTasks_(); } catch (huErr) { Logger.log('complete_task upkeep: ' + huErr.message); } }
  // A car's upkeep Task logs its job, and the next Task is dated from today (VehicleUpkeep.js #290).
  if (typeof vuSyncTasks_ === 'function' && notes.indexOf('VERA car upkeep:') !== -1) { try { vuSyncTasks_(); } catch (vuErr) { Logger.log('complete_task car upkeep: ' + vuErr.message); } }
  // A chore's Task ticks the chore (Chores.js #306).
  let chore = '';
  if (typeof chTaskDone_ === 'function' && notes.indexOf('VERA chore:') !== -1) { try { chore = chTaskDone_(notes); } catch (chErr) { Logger.log('complete_task chore: ' + chErr.message); } }

  const isRecurring = recurringVal !== '' &&
    recurringVal.toLowerCase() !== 'no' &&
    recurringVal.toLowerCase() !== 'false' &&
    recurringVal !== '0';

  const doneMsg = 'Done' + (gtRef && !linkWarn ? ' here and in Google Tasks' : '') + (chore ? ', and “' + chore + '” ticked on Chores' : '') + '.';
  if (!isRecurring || !taskText) {
    const r0 = { ok: true, id: id, action: 'completed', flag: flag, message: doneMsg };
    if (linkWarn) r0.warning = linkWarn;
    return r0;
  }
  // When you actually do it, against when it was due (Learning.js).
  if (typeof rlNoteTaskDone_ === 'function') rlNoteTaskDone_(taskText, recurringVal, dueRaw instanceof Date ? Utilities.formatDate(dueRaw, Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(dueRaw || '').slice(0, 10));

  const tz      = Session.getScriptTimeZone();
  const today   = new Date(); today.setHours(0, 0, 0, 0);
  const baseDate = dueRaw ? new Date(dueRaw) : today;
  baseDate.setHours(0, 0, 0, 0);

  // For weekday-anchored recurring (weekly / every sunday / etc.): advance the
  // original due date by intervals until we land in the future. This preserves
  // the weekday regardless of how late the task was completed.
  // For date-driven recurring (monthly, etc.): use today as the base when
  // the original due date has already passed.
  var fromDate;
  if (isWeekdayAnchored_(recurringVal) && baseDate < today) {
    fromDate = new Date(baseDate);
    var safety = 0;
    while (fromDate <= today && safety++ < 52) {
      fromDate = computeNextDueDate_(fromDate, recurringVal);
    }
  } else {
    fromDate = baseDate < today ? today : baseDate;
  }

  const nextDate = computeNextDueDate_(fromDate, recurringVal);

  if (!nextDate) {
    return { ok: true, id: id, action: 'completed', flag: flag, message: doneMsg };
  }

  var nextDateStr = Utilities.formatDate(nextDate, tz, 'yyyy-MM-dd');
  // A home's trash Task: its holiday rule and Skip while away (Homes.js #271).
  if (homeTrash) { try { nextDateStr = hmTrashAdjust_(notes, nextDateStr); } catch (hmErr) { Logger.log('complete_task trash: ' + hmErr.message); } }
  const todayStr    = Utilities.formatDate(today,    tz, 'yyyy-MM-dd');
  const dateKey     = Utilities.formatDate(today,    tz, 'yyyyMMdd');

  // The regenerated task, with an ID no other row has (FlagsTasks.js taskNextId_).
  const sheet = found.sheet;
  let newRow = 0;
  const newId = veraLocked_(function() {
    const nid = taskNextId_(sheet, dateKey);
    newRow = sheet.getLastRow() + 1;
    sheet.getRange(newRow, 1, 1, TASK_HEADERS.length).setValues([[
      nid, taskText, todayStr, nextDateStr, 'Open', recurringVal, notes, '', ''
    ]]);
    return nid;
  });
  // The next one keeps its links: a fresh Google task (Google can't repeat), and its own calendar event.
  const out = { ok: true, id: id, action: 'completed', recurring: true, nextTaskId: newId, nextDueDate: nextDateStr, flag: flag,
    message: doneMsg + ' Next one: ' + nextDateStr + '.' };
  if (gtRef && newRow) { const gm = gtMirror_(sheet, newRow, newId, taskText, nextDateStr, gtRef.listId); if (gm.warning) linkWarn = gm.warning; }
  if (onCal && newRow) { const cr = tkCalSet_(sheet, newRow, true); if (cr.warning) linkWarn = (linkWarn ? linkWarn + ' ' : '') + tkCalWords_(cr); }
  if (linkWarn) out.warning = linkWarn;
  return out;
}

function webDeleteTask_(id) {
  const found = findTaskRow_(id);
  // Its Joint Chaos event and Google copy go with it (#297, #313).
  let warn = '';
  if (typeof tkCalSet_ === 'function' && (tkOnRow_(found.sheet, found.rowNum) || tkEventOfRow_(found.sheet, found.rowNum))) { const cr = tkCalSet_(found.sheet, found.rowNum, false); if (cr.warning) warn = tkCalWords_(cr); }
  const gtRef = typeof gtRef_ === 'function' ? gtRef_(gtCell_(found.sheet, found.rowNum)) : null;
  if (gtRef) { const gp = gtRemoveRef_(gtRef); if (gp) warn = (warn ? warn + ' ' : '') + 'Google Tasks said: ' + gp; }
  found.sheet.deleteRow(found.rowNum);
  const out = { ok: true, id: id, action: 'deleted', message: 'Deleted' + (gtRef && !warn ? ' here and in Google Tasks' : '') + '.' };
  if (warn) out.warning = warn;
  return out;
}

// ---- Add / Update task -----------------------------------------------------

function webAddTask_(e) {
  const taskText  = ((e.parameter && e.parameter.task)      || '').trim();
  const dueDate   =  (e.parameter && e.parameter.dueDate)   || '';
  const notes     =  (e.parameter && e.parameter.notes)     || '';
  const recurring =  (e.parameter && e.parameter.recurring) || '';
  if (!taskText) throw new Error('Task text is required');
  const why = cadenceProblem_(recurring);
  if (why) throw new Error(why);

  const ss    = getSpreadsheet();
  const sheet = ss.getSheetByName(TABS.TASKS);
  if (!sheet) throw new Error('Tasks sheet not found');

  // Generate ID: TASK-YYYYMMDD-NN
  const tz       = Session.getScriptTimeZone();
  const today    = new Date();
  const dateStr  = Utilities.formatDate(today, tz, 'yyyyMMdd');
  const addedStr = Utilities.formatDate(today, tz, 'yyyy-MM-dd');

  // TASK_HEADERS: ID | Task | Added Date | Due Date | Status | Recurring | Notes | Flagged | Completed
  let row = 0;
  const taskId = veraLocked_(function() {
    const id = taskNextId_(sheet, dateStr);
    row = sheet.getLastRow() + 1;
    sheet.getRange(row, 1, 1, TASK_HEADERS.length).setValues([[id, taskText, addedStr, dueDate, 'Open', recurring, notes, '', '']]);
    return id;
  });

  // Also to Google Tasks (#313) and/or Joint Chaos (#297): the task is saved either way; the reply says what else happened.
  const p = e.parameter || {};
  const out = { ok: true, id: taskId, action: 'created' };
  const said = ['Added to Tasks' + (recurring ? ' (' + recurring + ')' : '')], warns = [];
  if (p.gtList && typeof gtMirror_ === 'function') { const gm = gtMirror_(sheet, row, taskId, taskText, dueDate, String(p.gtList)); if (gm.list) said.push('Google Tasks › ' + gm.list); if (gm.warning) warns.push(gm.warning); }
  if (typeof tkCalSet_ === 'function' && tkOn_(p.onCalendar)) {
    const cr = tkCalSet_(sheet, row, true);
    if (cr.warning) warns.push(tkCalWords_(cr)); else if (cr.calendar === 'added') said.push(cr.calendarName); else if (!dueDate) warns.push('Show on Joint Chaos is on, but it needs a due date to go on the calendar.');
  }
  out.message = said.length > 1 ? said[0] + ' and to ' + said.slice(1).join(' and ') + '.' : said[0] + '.';
  if (warns.length) out.warning = warns.join(' ');
  return out;
}

function webUpdateTask_(e) {
  const id      = (e.parameter && e.parameter.id)      || '';
  if (e.parameter && e.parameter.recurring != null) { const why = cadenceProblem_(e.parameter.recurring); if (why) throw new Error(why); }
  const found   = findTaskRow_(id);

  // TASK_HEADERS: ID(1) | Task(2) | Added Date(3) | Due Date(4) | Status(5) | Recurring(6) | Notes(7) | Flagged(8)
  if (e.parameter.task      != null) found.sheet.getRange(found.rowNum, 2).setValue(e.parameter.task);
  if (e.parameter.dueDate   != null) found.sheet.getRange(found.rowNum, 4).setValue(e.parameter.dueDate);
  if (e.parameter.status    != null) found.sheet.getRange(found.rowNum, 5).setValue(e.parameter.status);
  if (e.parameter.recurring != null) found.sheet.getRange(found.rowNum, 6).setValue(e.parameter.recurring);
  if (e.parameter.notes     != null) found.sheet.getRange(found.rowNum, 7).setValue(e.parameter.notes);

  // Linked copies follow the edit (#313, #297).
  const out = { ok: true, id: id, action: 'updated', message: 'Task updated.' }, warns = [], said = [];
  const gtRef = typeof gtRef_ === 'function' ? gtRef_(gtCell_(found.sheet, found.rowNum)) : null;
  // An existing task sent to Google Tasks from Edit (#313): the same copy Add makes, once.
  if (!gtRef && e.parameter.gtList && typeof gtMirror_ === 'function') {
    const row = found.sheet.getRange(found.rowNum, 1, 1, 4).getValues()[0];
    const due = row[3] instanceof Date ? Utilities.formatDate(row[3], Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(row[3] || '').slice(0, 10);
    const gm = gtMirror_(found.sheet, found.rowNum, id, String(row[1] || ''), due, String(e.parameter.gtList));
    if (gm.list) said.push('Google Tasks › ' + gm.list); if (gm.warning) warns.push(gm.warning);
  }
  if (gtRef && (e.parameter.task != null || e.parameter.dueDate != null)) { const gp = gtPatchRef_(gtRef, e.parameter.task, e.parameter.dueDate); if (gp) warns.push('Google Tasks said: ' + gp); else said.push('Google Tasks updated'); }
  if (typeof tkCalSet_ === 'function') {
    const cr = e.parameter.onCalendar != null ? tkCalSet_(found.sheet, found.rowNum, tkOn_(e.parameter.onCalendar)) : tkCalSync_(found.sheet, found.rowNum);
    if (cr.warning) warns.push(tkCalWords_(cr)); else if (tkCalWords_(cr)) said.push(tkCalWords_(cr));
  }
  if (said.length) out.message = 'Task updated · ' + said.join(' · ') + '.';
  if (warns.length) out.warning = warns.join(' ');
  return out;
}

// ---- Shopping --------------------------------------------------------------

function webGetShopping_() {
  const stores = getShoppingList_();
  // "You usually buy this at Costco · Move" (Learning.js).
  if (typeof rlShoppingHints_ === 'function') { try { rlShoppingHints_(stores, rlStoreMap_(rlStoreRows_(), ftToday_())); } catch (e) { Logger.log('webGetShopping_: hints (non-fatal) — ' + e.message); } }
  return { ok: true, count: stores.length, stores: stores };
}

function webToggleShoppingItem_(e) {
  const tabId = (e.parameter && e.parameter.tabId) || '';
  const index = (e.parameter && e.parameter.index) || 0;
  const r = toggleShoppingItem_(tabId, index);
  // A check-off logs the purchase (an untick the same day takes it back). The tick itself
  // has already landed in the Doc, so a history failure is reported, not thrown.
  if (r && r.ok && r.text) {
    try { Object.assign(r, shopCheckLog_(r.storeName, r.text, r.done)); }
    catch (err) { r.logError = err.message; }
  }
  return r;
}

// "Done shopping" receipts: the store comes from its Doc tab, so a row carries the same
// store name a check-off does, and the scan can match lines to that store's list.
function shopStoreOf_(tabId) {
  var id = String(tabId || '');
  var s = getShoppingList_().filter(function(x) { return x.tabId === id; })[0];
  if (!s) throw new Error('That store’s list wasn’t found — reload and try again.');
  return s;
}

function webReceiptScan_(body) {
  var b = body || {};
  var s = shopStoreOf_(b.tabId);
  var names = s.items.map(function(i) { return String(i.text || '').replace(/^🤖\s*/, '').replace(/\s*\(est\..*?\)$/, '').trim(); }).filter(String);
  var items = readReceipt_(b.image, b.mime, names);
  return { ok: true, store: s.storeName, items: items, source: items.source || 'ai' };
}

function webReceiptLog_(body) {
  var b = body || {};
  var s = shopStoreOf_(b.tabId);
  if (!Array.isArray(b.items) || !b.items.length) return { ok: false, error: 'No items picked.' };
  var r = receiptLog_(s.storeName, b.items.slice(0, 100));
  if (r && r.ok && typeof rlNoteLines_ === 'function') r.learned = rlNoteLines_(b.items.slice(0, 100));   // Learning.js
  if (r && r.ok && typeof prNoteSaved_ === 'function') prNoteSaved_(b.items.slice(0, 100));                // PhotoRead.js: lines read without AI
  return r;
}

function webAddShoppingItem_(e) {
  const tabId = ((e.parameter && e.parameter.tabId) || '').trim();
  const text  = ((e.parameter && e.parameter.text)  || '').trim();
  if (!tabId || !text) throw new Error('tabId and text are required.');
  return addShoppingItem_(tabId, text);
}

function webDeleteShoppingItem_(e) {
  const tabId = (e.parameter && e.parameter.tabId) || '';
  const index = (e.parameter && e.parameter.index) || 0;
  return deleteShoppingItem_(tabId, index);
}

function webUpdateShoppingItem_(e) {
  const tabId = (e.parameter && e.parameter.tabId) || '';
  const index = (e.parameter && e.parameter.index) || 0;
  const text  = ((e.parameter && e.parameter.text) || '').trim();
  if (!text) throw new Error('text is required');
  return updateShoppingItem_(tabId, index, text);
}

// ---- Projects --------------------------------------------------------------

function webGetProjects_() {
  const projects = getProjects_();
  return { ok: true, count: projects.length, projects: projects };
}

function webCompleteProjectTask_(rowNum) {
  return completeProjectTask_(rowNum);
}

function webAddProjectTask_(e) {
  var projectId = ((e.parameter && e.parameter.projectId) || '').trim();
  var taskText  = ((e.parameter && e.parameter.task)      || '').trim();
  var priority  = ((e.parameter && e.parameter.priority)  || 'Medium').trim();
  var dueDate   =  (e.parameter && e.parameter.dueDate)   || '';
  var notes     =  (e.parameter && e.parameter.notes)     || '';
  var phase     = ((e.parameter && e.parameter.phase)     || '').trim();
  var before    = projBeforeVal_(e.parameter && e.parameter.before);
  if (!projectId) throw new Error('projectId is required');
  if (!taskText)  throw new Error('Task text is required');

  var sheet = getSpreadsheet().getSheetByName(TABS.PROJECTS);
  if (!sheet) throw new Error('Projects tab not found');
  ensureProjectsSchema_(sheet);

  // Inherit the PROJECT-LEVEL fields from the existing rows. A task added to
  // one of Victoria's projects has to inherit Victoria, or it would land as
  // Shared and the whole project would read as Shared from then on; the target
  // date is stored per row for the same reason and inherits the same way.
  var projectName    = '';
  var projectOwner   = '';
  var projectTarget  = '';
  var projectContext = '';
  var maxSeq         = 0;
  if (sheet.getLastRow() >= 2) {
    var data = sheet.getRange(2, 1, sheet.getLastRow() - 1, PROJECT_HEADERS.length).getValues();
    for (var i = 0; i < data.length; i++) {
      if (String(data[i][PROJ_COL.ID]) !== projectId) continue;
      if (!projectName) projectName = data[i][PROJ_COL.NAME];
      if (!projectOwner && String(data[i][PROJ_COL.OWNER] || '').trim()) {
        projectOwner = String(data[i][PROJ_COL.OWNER]).trim();
      }
      if (!projectTarget && String(data[i][PROJ_COL.TARGET_DATE] || '').trim()) {
        projectTarget = data[i][PROJ_COL.TARGET_DATE];
      }
      if (!projectContext && String(data[i][PROJ_COL.CONTEXT] || '').trim()) {
        projectContext = data[i][PROJ_COL.CONTEXT];
      }
      var s = parseInt(data[i][PROJ_COL.SEQUENCE], 10);
      if (!isNaN(s) && s > maxSeq) maxSeq = s;
    }
  }
  if (!projectName) throw new Error('Project not found: ' + projectId);

  // Sequence only if the project already uses it. Writing one onto a project
  // whose other rows are blank would make it the sole sequenced row and jump it
  // to the top, which is the opposite of where a newly added task belongs.
  var seq = maxSeq > 0 ? maxSeq + 1 : '';

  // PROJECT_HEADERS: ID | Name | Task | Status | Priority | Due | Notes | Owner
  //                  | Completed On | Target Date | Phase | Sequence | Context
  //                  | Days Before | Waiting On
  // A task set "N days before" takes its date from the target, so the date it
  // was sent with (if any) gives way to that.
  var targetStr = projDateStr_(projectTarget);
  if (before !== '' && targetStr) dueDate = projShiftDate_(targetStr, -before);
  var row = [projectId, projectName, taskText, 'Pending', priority, dueDate, notes,
             normalizeProjectOwner_(projectOwner), '', projectTarget, phase, seq, projectContext,
             before, ''];
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, PROJECT_HEADERS.length).setValues([row]);
  return { ok: true, projectId: projectId, action: 'created' };
}

function webUpdateProjectTask_(e) {
  var rowNum = parseInt((e.parameter && e.parameter.row) || '0', 10);
  if (isNaN(rowNum) || rowNum < 2) throw new Error('Invalid row: ' + e.parameter.row);

  var sheet = getSpreadsheet().getSheetByName(TABS.PROJECTS);
  if (!sheet) throw new Error('Projects tab not found');

  ensureProjectsSchema_(sheet);

  // PROJ_COL is 0-indexed; sheet columns are 1-indexed (PROJ_COL.X + 1)
  if (e.parameter.task     != null) sheet.getRange(rowNum, PROJ_COL.TASK     + 1).setValue(e.parameter.task);
  if (e.parameter.priority != null) sheet.getRange(rowNum, PROJ_COL.PRIORITY + 1).setValue(e.parameter.priority);
  if (e.parameter.dueDate  != null) sheet.getRange(rowNum, PROJ_COL.DUE      + 1).setValue(e.parameter.dueDate);
  if (e.parameter.notes    != null) sheet.getRange(rowNum, PROJ_COL.NOTES    + 1).setValue(e.parameter.notes);
  if (e.parameter.phase    != null) sheet.getRange(rowNum, PROJ_COL.PHASE    + 1).setValue(e.parameter.phase);
  // Days before the target: blank makes the task a fixed date again.
  if (e.parameter.before   != null) sheet.getRange(rowNum, PROJ_COL.BEFORE   + 1).setValue(projBeforeVal_(e.parameter.before));

  // Status goes through the shared writer, never a direct setValue, so the
  // Completed On stamp cannot drift from the status it describes. It also
  // clears Waiting On off anything that is no longer Blocked, so Waiting On is
  // written after it.
  var statusOut = null;
  if (e.parameter.status != null) statusOut = setProjectTaskStatus_(sheet, rowNum, e.parameter.status);
  if (e.parameter.waitingOn != null) {
    var st = normalizeProjectStatus_(sheet.getRange(rowNum, PROJ_COL.STATUS + 1).getValue());
    sheet.getRange(rowNum, PROJ_COL.WAITING_ON + 1).setValue(st === 'Blocked' ? String(e.parameter.waitingOn).trim() : '');
  }
  if (e.parameter.before != null) {
    var pid = String(sheet.getRange(rowNum, PROJ_COL.ID + 1).getValue() || '').trim();
    if (pid) projRedate_(sheet, pid);
  }

  return { ok: true, rowNum: rowNum, action: 'updated', status: statusOut };
}

function webDeleteProjectTask_(e) {
  var rowNum = parseInt((e.parameter && e.parameter.row) || '0', 10);
  if (isNaN(rowNum) || rowNum < 2) throw new Error('Invalid row: ' + e.parameter.row);

  var sheet = getSpreadsheet().getSheetByName(TABS.PROJECTS);
  if (!sheet) throw new Error('Projects tab not found');

  sheet.deleteRow(rowNum);
  return { ok: true, rowNum: rowNum, action: 'deleted' };
}

/**
 * Creates a project. Reachable by GET (?action=create_project&…) and by POST,
 * which is how the dashboard sends it now — a context paragraph in a query
 * string is fragile, so `p` is read from whichever the caller used.
 */
function webCreateProject_(e) {
  var p       = (e && e.parameter) ? e.parameter : (e || {});
  var name    = String(p.name    || '').trim();
  var tasks   = String(p.tasks   || '').trim();
  var owner   = p.owner   || '';
  var context = p.context || '';
  if (!name)  throw new Error('Project name is required');
  if (!tasks) throw new Error('At least one task is required');
  var taskLines = tasks.split('\n').map(function(t) { return t.trim(); }).filter(Boolean);

  var res = createProject_(name, taskLines, owner, context);

  // Target date is project-level and written to every row, so it goes through
  // the same writer the owner does rather than a second create path.
  var targetDate = String(p.targetDate || '').trim();
  if (targetDate && res && res.projectId && res.count > 0) {
    try { setProjectFields_(res.projectId, { TARGET_DATE: targetDate }); }
    catch (tdErr) { Logger.log('webCreateProject_: target date — ' + tdErr.message); }
  }
  return res;
}

/**
 * Drafts a task list from a project's free-text context. WRITES NOTHING.
 *
 * The whole review-and-regenerate step depends on that: the draft comes back,
 * you edit it, and only create_project / append_project_tasks touch the sheet.
 * Regenerating is just calling this again with an amended context.
 *
 * Returns one of two shapes:
 *   { ok:true, mode:'questions', questions:[…] }
 *   { ok:true, mode:'tasks', assumptions:'…', tasks:[{task,priority,phase}, …] }
 *
 * Whether to ask is Claude's call, not a length heuristic here — a 20-word
 * context can be rich and a 200-word one vague.
 *
 * POST only in practice: the context is prose.
 */
function webDraftProjectTasks_(e) {
  var p       = (e && e.parameter) ? e.parameter : (e || {});
  var name    = String(p.name    || '').trim();
  var context = String(p.context || '').trim();
  var target  = String(p.targetDate || '').trim();
  var round   = parseInt(p.round, 10) || 1;
  var answers = p.answers;
  if (typeof answers === 'string') { try { answers = JSON.parse(answers); } catch (ae) { answers = null; } }

  var existing = p.existingTasks;
  if (typeof existing === 'string') { try { existing = JSON.parse(existing); } catch (ee) { existing = null; } }

  if (!name && !context) throw new Error('A project name or some context is required');

  // ---- Prompt -------------------------------------------------------------
  var lines = [
    'You are VERA, a personal chief of staff AI, planning a project for Ahmed.',
    '',
    'PROJECT: ' + (name || '(unnamed)'),
    'WHAT IT IS FOR: ' + (context || '(nothing given)'),
  ];
  if (target) lines.push('TARGET DATE: ' + target);

  if (answers && typeof answers === 'object') {
    lines.push('', 'ANSWERS TO YOUR QUESTIONS:');
    Object.keys(answers).forEach(function(q) {
      lines.push('- ' + q + ' → ' + String(answers[q] || '(no answer)'));
    });
  }

  if (Array.isArray(existing) && existing.length) {
    lines.push('', 'TASKS ALREADY ON THIS PROJECT — do NOT repeat these, propose only what is missing:');
    existing.forEach(function(t) {
      lines.push('- ' + String((t && t.task) || t));
    });
  }

  lines.push('', PROJECT_PLAN_GUIDANCE_, '');

  if (round >= 2) {
    // One question round only. An endpoint that can bounce questions back
    // forever is worse than one that gives up once and says so.
    lines.push('You have ALREADY asked your clarifying questions and they are answered above.',
               'Do NOT ask anything further. Return the task list.');
  } else {
    lines.push('If the context above is too thin to plan from, respond INSTEAD with 2-4 short,',
               'targeted clarifying questions about scope, timeline and constraints:',
               '  {"mode":"questions","questions":["…","…"]}',
               'Only ask when it would genuinely change the plan.');
  }

  lines.push('',
    'Otherwise respond with the plan:',
    '  {"mode":"tasks","assumptions":"one short sentence naming what you assumed",',
    '   "tasks":[{"task":"…","priority":"High|Medium|Low","phase":"…"}]}',
    '',
    'Return ONLY the JSON object, no markdown fence, no commentary.');

  // ---- Call ---------------------------------------------------------------
  // Its own request rather than callClaudeJson_, whose max_tokens is 1024:
  // thirty tasks carrying priority and phase do not reliably fit in that.
  var parsed;
  try {
    var response = veraAiFetch_('project_tasks', {
      method:  'post',
      headers: {
        'Content-Type':      'application/json',
        'x-api-key':         getApiKey(),
        'anthropic-version': '2023-06-01',
      },
      payload: JSON.stringify({
        model:      CLAUDE_MODEL,
        max_tokens: 3000,
        messages:   [{ role: 'user', content: lines.join('\n') }],
      }),
      muteHttpExceptions: true,
    });
    if (response.getResponseCode() !== 200) {
      Logger.log('webDraftProjectTasks_ HTTP ' + response.getResponseCode());
      return { ok: false, error: 'VERA could not reach Claude (HTTP ' + response.getResponseCode() + ').' };
    }
    var raw = (((JSON.parse(response.getContentText()).content || [])[0]) || {}).text || '';
    var cleaned = raw.trim()
      .replace(/^```json\s*/i, '').replace(/^```\s*/, '').replace(/\s*```$/, '').trim();
    var a = cleaned.indexOf('{'), b = cleaned.lastIndexOf('}');
    if (a === -1 || b === -1) throw new Error('no JSON object in the reply');
    parsed = JSON.parse(cleaned.substring(a, b + 1));
  } catch (err) {
    // Fail closed. A half-parsed list written to the sheet is worse than none.
    Logger.log('webDraftProjectTasks_ parse error: ' + err.message);
    return { ok: false, error: 'VERA sent back something unreadable. Try again.' };
  }

  // ---- Shape the answer ---------------------------------------------------
  var tasks = Array.isArray(parsed.tasks) ? parsed.tasks.map(function(t) {
    var pri = String((t && t.priority) || 'Medium').trim();
    if (['High', 'Medium', 'Low'].indexOf(pri) === -1) pri = 'Medium';
    return { task:  String((t && t.task) || '').trim(),
             priority: pri,
             phase: String((t && t.phase) || '').trim() };
  }).filter(function(t) { return t.task; }) : [];

  var questions = Array.isArray(parsed.questions)
    ? parsed.questions.map(function(q) { return String(q || '').trim(); }).filter(Boolean)
    : [];

  if (tasks.length) {
    return { ok: true, mode: 'tasks', tasks: tasks,
             assumptions: String(parsed.assumptions || '').trim() };
  }
  if (questions.length && round < 2) {
    return { ok: true, mode: 'questions', questions: questions.slice(0, 4) };
  }
  // Round 2 with no tasks: say so once rather than asking again.
  return { ok: false,
           error: 'VERA could not draft a task list from that. Try adding a little more detail.' };
}

/** Sets the free-text context on EVERY row of one project. */
function webSetProjectContext_(e) {
  var p         = (e && e.parameter) ? e.parameter : (e || {});
  var projectId = String(p.projectId || '').trim();
  var context   = String(p.context   || '').trim();
  if (!projectId) throw new Error('projectId is required');

  var res = setProjectFields_(projectId, { CONTEXT: context });
  res.context = context;
  return res;
}

/**
 * Appends already-drafted tasks to an existing project.
 *
 * Never replaces what is there. Sequence continues from the project's current
 * max, and the project-level fields are inherited exactly as webAddProjectTask_
 * inherits them, so an appended task cannot blank the project's owner, target
 * or context.
 */
function webAppendProjectTasks_(e) {
  var p         = (e && e.parameter) ? e.parameter : (e || {});
  var projectId = String(p.projectId || '').trim();
  var tasks     = p.tasks;
  if (!projectId) throw new Error('projectId is required');
  if (typeof tasks === 'string') { try { tasks = JSON.parse(tasks); } catch (pe) { tasks = null; } }
  if (!Array.isArray(tasks) || !tasks.length) throw new Error('tasks must be a non-empty array');

  var sheet = getSpreadsheet().getSheetByName(TABS.PROJECTS);
  if (!sheet) throw new Error('Projects tab not found');
  ensureProjectsSchema_(sheet);

  var name = '', owner = '', target = '', context = '', maxSeq = 0, found = false;
  if (sheet.getLastRow() >= 2) {
    var data = sheet.getRange(2, 1, sheet.getLastRow() - 1, PROJECT_HEADERS.length).getValues();
    for (var i = 0; i < data.length; i++) {
      if (String(data[i][PROJ_COL.ID]).trim() !== projectId) continue;
      found = true;
      if (!name)    name    = data[i][PROJ_COL.NAME];
      if (!owner   && String(data[i][PROJ_COL.OWNER]       || '').trim()) owner   = String(data[i][PROJ_COL.OWNER]).trim();
      if (!target  && String(data[i][PROJ_COL.TARGET_DATE] || '').trim()) target  = data[i][PROJ_COL.TARGET_DATE];
      if (!context && String(data[i][PROJ_COL.CONTEXT]     || '').trim()) context = data[i][PROJ_COL.CONTEXT];
      var s = parseInt(data[i][PROJ_COL.SEQUENCE], 10);
      if (!isNaN(s) && s > maxSeq) maxSeq = s;
    }
  }
  if (!found) throw new Error('Project not found: ' + projectId);

  var rows = tasks.map(function(t, idx) {
    var text = String((t && t.task) || '').trim();
    if (!text) return null;
    var pri = String((t && t.priority) || 'Medium').trim();
    if (['High', 'Medium', 'Low'].indexOf(pri) === -1) pri = 'Medium';
    // Sequence only if the project already uses it, for the same reason
    // webAddProjectTask_ holds back: a lone sequenced row jumps to the top.
    var seq = maxSeq > 0 ? maxSeq + idx + 1 : '';
    return [projectId, name, text, 'Pending', pri, '', String((t && t.notes) || '').trim(),
            normalizeProjectOwner_(owner), '', target, String((t && t.phase) || '').trim(), seq, context, '', ''];
  }).filter(Boolean);

  if (!rows.length) throw new Error('No usable tasks in the list');

  sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, PROJECT_HEADERS.length).setValues(rows);
  return { ok: true, projectId: projectId, added: rows.length };
}

/**
 * Sets the owner on EVERY row of one project.
 *
 * Owner is a project-level attribute stored per row, so a partial write would
 * leave the project's owner depending on which row happened to be read first.
 */
function webSetProjectOwner_(e) {
  var projectId = ((e.parameter && e.parameter.projectId) || '').trim();
  var owner     = normalizeProjectOwner_((e.parameter && e.parameter.owner) || '');
  if (!projectId) throw new Error('projectId is required');

  var res = setProjectFields_(projectId, { OWNER: owner });
  res.owner = owner;
  return res;
}

/**
 * Sets the target date on EVERY row of one project. Same project-level rule as
 * the owner, so both go through the same writer.
 *
 * A blank targetDate clears it, which is the only way to say "no deadline
 * after all" — so it is a valid value, not a missing one.
 */
function webSetProjectTarget_(e) {
  var projectId  = ((e.parameter && e.parameter.projectId)  || '').trim();
  var targetDate = ((e.parameter && e.parameter.targetDate) || '').trim();
  if (!projectId) throw new Error('projectId is required');

  var res = setProjectFields_(projectId, { TARGET_DATE: targetDate });
  res.targetDate = targetDate;
  // Tasks set "N days before" move with the target; fixed dates stay put.
  res.redated = projRedate_(getSpreadsheet().getSheetByName(TABS.PROJECTS), projectId);
  return res;
}

/**
 * Reorders one project's tasks. rowOrder is a comma-separated list of the
 * project's rowNums in the order wanted.
 */
function webReorderProjectTasks_(e) {
  var projectId = ((e.parameter && e.parameter.projectId) || '').trim();
  var rowsRaw   = ((e.parameter && e.parameter.rowOrder)  || '').trim();
  if (!projectId) throw new Error('projectId is required');
  if (!rowsRaw)   throw new Error('rowOrder is required');

  var rowOrder = rowsRaw.split(',')
    .map(function(r) { return parseInt(r.trim(), 10); })
    .filter(function(r) { return !isNaN(r); });
  if (!rowOrder.length) throw new Error('rowOrder had no usable row numbers: ' + rowsRaw);

  return reorderProjectTasks_(projectId, rowOrder);
}

function webCloseProject_(e) {
  var projectId = ((e.parameter && e.parameter.projectId) || '').trim();
  if (!projectId) throw new Error('projectId is required');

  var sheet = getSpreadsheet().getSheetByName(TABS.PROJECTS);
  if (!sheet || sheet.getLastRow() < 2) throw new Error('Projects tab not found or empty');
  ensureProjectsSchema_(sheet);

  var numRows = sheet.getLastRow() - 1;
  var data    = sheet.getRange(2, 1, numRows, 4).getValues(); // ID, Name, Task, Status
  var updated = 0;
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][0]).trim() === projectId && String(data[i][3]).trim() !== 'Done') {
      // Through the shared writer, not a direct setValue — otherwise closing a
      // project marks every task Done with no Completed On, and the project
      // reads as having had no activity on the day it was finished.
      setProjectTaskStatus_(sheet, i + 2, 'Done');
      updated++;
    }
  }
  return { ok: true, projectId: projectId, tasksMarkedDone: updated };
}

// ---- PTO -------------------------------------------------------------------

/**
 * Returns live PTO stats computed fresh from Google Calendar.
 * Called by the 🌴 PTO tab on dashboard open.
 */
function webGetPTO_() {
  var today = new Date();
  // The year from the date: writes pto_year / victoria_pto_year, and on the first load of a
  // new year closes the old one for both people (PTOYear.js). Never fails the tab.
  try { ptoYearTick_({}); } catch (yErr) { Logger.log('webGetPTO_: year housekeeping skipped: ' + yErr.message); }

  // ── Ahmed ──────────────────────────────────────────────────────────────────
  var cfg        = readPTOConfig_();
  var ptoResult  = getPTOEvents_(cfg);
  var travel     = getUpcomingTravel_(cfg);
  var gapCals    = getGapCalendars_(cfg);
  var clearWins  = findClearWindows_(gapCals, today, 90, 3);
  var milestones = getMilestones_(gapCals, cfg, today);

  var ahmedStats = computePTOStats_(ptoResult, cfg, today);
  // Only show Joint Chaos / personal trips — not extended family calendar events
  var ownTravel = travel.filter(function(t) { return !t.isExtendedFamily; });

  ahmedStats.clearWindows   = clearWins;
  ahmedStats.milestones     = milestones;
  ahmedStats.upcomingTravel = ownTravel;
  ahmedStats.accrualCap     = computeAccrualCapStatus_(cfg, ahmedStats.used.vacationDays, ptoResult.events, today);

  // ── Victoria ───────────────────────────────────────────────────────────────
  var victoriaStats = null;
  try {
    var vCfg       = readVictoriaPTOConfig_();
    var vPtoResult = getPTOEvents_(vCfg);
    victoriaStats  = computePTOStats_(vPtoResult, vCfg, today);
    // Share gap-calendar data (same calendars for both)
    victoriaStats.clearWindows   = clearWins;
    victoriaStats.milestones     = milestones;
    victoriaStats.upcomingTravel = ownTravel;
    // #264: her balance in hours, from the balance you entered plus every accrual since.
    victoriaStats.accrual = victoriaAccrual_(vCfg, vPtoResult.events, Utilities.formatDate(today, Session.getScriptTimeZone(), 'yyyy-MM-dd'), vCfg.year + '-12-31');
  } catch (vErr) {
    Logger.log('webGetPTO_: Victoria PTO error (non-fatal): ' + vErr.message);
  }

  // The breaks accepted in PTO Planner › Next year, for each person's own view (#248).
  try {
    var saved = typeof ptsSaved_ === 'function' ? ptsSaved_() : {};
    ahmedStats.plan = ptsPlanFor_(saved, 'ahmed', cfg.year, ptoResult.events);
    if (victoriaStats) victoriaStats.plan = ptsPlanFor_(saved, 'victoria', vCfg.year, vPtoResult.events);
  } catch (pErr) { Logger.log('webGetPTO_: the PTO plan couldn’t be read (non-fatal)'); }

  return { ok: true, ahmedStats: ahmedStats, victoriaStats: victoriaStats };
}

/**
 * TEMPORARY DEBUG — lists all Google Calendar names visible to this script,
 * plus the pto_gap_calendars and pto_travel_extra_calendars config values.
 * Call: ?action=debug_calendars&token=...
 */
function webDebugCalendars_() {
  var cfg = readPTOConfig_();
  var allCals = CalendarApp.getAllCalendars().map(function(c) {
    return { name: c.getName(), id: c.getId() };
  });
  var gapCalNames = (cfg.gapCalendarsRaw || '').split(',').map(function(n) { return n.trim(); })
    .filter(function(n) { return n && n !== cfg.calendarName; });
  var gapFound = gapCalNames.map(function(n) {
    var found = CalendarApp.getCalendarsByName(n);
    return { name: n, found: found.length > 0 };
  });
  return {
    ok: true,
    allCalendars: allCals,
    gapCalendarsRaw: cfg.gapCalendarsRaw,
    travelExtraCalendars: cfg.travelExtraCalendars,
    gapCalLookup: gapFound
  };
}

/**
 * Decrements the PTO buffer-remaining count in the Config tab by 1.
 * Called when Ahmed clicks "Trigger a Buffer Day" in the dashboard.
 * Returns the new remaining count and the date triggered.
 */
function webTriggerBuffer_(e) {
  var cfg       = readPTOConfig_();
  var current   = readPTOBufferRemaining_(cfg);

  if (current <= 0) {
    return { ok: false, error: 'No buffer days remaining.', remaining: 0 };
  }

  var newVal = current - 1;
  setPTOBufferRemaining_(newVal);

  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  Logger.log('PTO Buffer Day triggered. Remaining: ' + newVal + '. Date: ' + today);

  return { ok: true, remaining: newVal, triggeredOn: today };
}

/**
 * Returns upcoming guest windows from the shared chaos calendar.
 * Reads multi-day all-day events matching pto_guest_keywords.
 */
function webGetGuests_() {
  try {
    return webGuests_();   // Guests.js: stays with prep ticks and headcount, past stays, the prep list
  } catch (e) {
    Logger.log('webGetGuests_ error: ' + e.message);
    return { ok: true, guests: [], error: e.message };
  }
}

/**
 * Today's events for the Home Today card. Ahmed: Mine (his calendar and Joint Chaos) plus the work
 * calendar, without office days and pay days. Victoria: Joint Chaos (her own calendar isn't shared
 * with VERA). Family and other shared calendars are awareness only (Dec 23).
 */
function webGetTodaysEvents_() {
  try {
    var tz = Session.getScriptTimeZone();
    var cfg = {}; try { cfg = getConfigValues() || {}; } catch (e) {}
    var owner = typeof _veraWho_ === 'undefined' || !_veraWho_ || !!_veraWho_.owner;

    var all = CalendarApp.getAllCalendars(), me = veraMeCalNames_();
    var cals = all.filter(function(c) {
      var n = c.getName();
      if (!owner) return n.toLowerCase().indexOf('joint chaos') !== -1;
      return veraIsMineCal_(n, cfg, me) || veraIsWorkCal_(n, cfg);
    });
    if (!cals.length) return { ok: true, events: [], calendarFound: false };

    var today      = new Date();
    var startOfDay = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);
    var endOfDay   = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59);

    var evs = [], seen = {};
    cals.forEach(function(c) {
      var list = []; try { list = c.getEvents(startOfDay, endOfDay); } catch (e) { return; }
      list.forEach(function(ev) {
        if (veraWorkQuiet_(ev.getTitle(), c.getName(), cfg)) return;
        var k = String(ev.getTitle() || '').trim().toLowerCase() + '|' + ev.getStartTime().getTime();   // one invite on two calendars
        if (seen[k]) return; seen[k] = true; evs.push(ev);
      });
    });
    var events = evs.map(function(ev) {
      var allDay = ev.isAllDayEvent();
      return {
        title:     (ev.getTitle()    || '(No title)').trim(),
        location:  (ev.getLocation() || '').trim(),
        allDay:    allDay,
        startTime: allDay ? null : Utilities.formatDate(ev.getStartTime(), tz, 'h:mm a'),
        endTime:   allDay ? null : Utilities.formatDate(ev.getEndTime(),   tz, 'h:mm a'),
        _sortMs:   allDay ? -1 : ev.getStartTime().getTime(),
      };
    }).sort(function(a, b) { return a._sortMs - b._sortMs; })
      .map(function(ev) { delete ev._sortMs; return ev; });

    return { ok: true, events: events, calendarFound: true };
  } catch (e) {
    Logger.log('webGetTodaysEvents_ error: ' + e.message);
    return { ok: true, events: [], error: e.message };
  }
}

// ---- Budget (Simple Ass Tracker) -------------------------------------------

/**
 * Pure (Dec 29): the Budget tab's cells → its category rows, read only.
 * The new tab (a "Category … Suggested" header row): one row per category until "A month", each
 *   { label, value, total, ahmed, victoria, avgSpend, suggested }, where value is the monthly
 *   Suggested amount, else the Total, so Groceries' budget and Money's spending bars read value as before.
 * The old tab (A = label, B = value, C = Ahmed, D = Victoria) still reads the old way.
 */
function bgBudgetRows_(data) {
  data = data || [];
  var txt = function(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); };
  var num = function(v) { if (v === '' || v == null) return null; if (typeof v === 'number') return isFinite(v) ? v : null;
    var n = parseFloat(String(v).replace(/[$,\s]/g, '')); return isNaN(n) ? null : n; };
  var head = -1, col = {};
  for (var r = 0; r < data.length && head === -1; r++) {
    var cells = (data[r] || []).map(function(c) { return txt(c).toLowerCase(); });
    if (cells.indexOf('category') !== -1 && cells.indexOf('suggested') !== -1) {
      head = r;
      cells.forEach(function(c, i) {
        if (c === 'category') col.label = i; else if (c === 'total') col.total = i; else if (/^ahmed/.test(c)) col.ahmed = i;
        else if (/^victoria/.test(c)) col.victoria = i; else if (/^avg spend/.test(c)) col.avg = i; else if (c === 'suggested') col.sugg = i;
        else if (c === 'ceiling') col.ceiling = i; else if (c === 'check') col.check = i;
      });
    }
  }
  var rows = [];
  if (head === -1) {
    data.forEach(function(row) {
      var label = txt(row[0]);
      if (!label) return;
      rows.push({ label: label, value: (row.length > 1 && row[1] !== '') ? row[1] : null,
        ahmed: (row.length > 2 && row[2] !== '') ? row[2] : null, victoria: (row.length > 3 && row[3] !== '') ? row[3] : null });
    });
    return rows;
  }
  for (var i = head + 1; i < data.length; i++) {
    var row = data[i] || [], label = txt(row[col.label]);
    if (!label) break;                      // the table ends at its first blank row
    if (/^a month$/i.test(label)) break;    // the totals row
    var get = function(k) { return col[k] == null ? null : num(row[col[k]]); };
    var total = get('total'), sugg = get('sugg');
    rows.push({ label: label, value: sugg != null ? sugg : total, total: total, ahmed: get('ahmed'), victoria: get('victoria'),
      avgSpend: get('avg'), suggested: sugg, ceiling: get('ceiling'), check: col.check == null ? '' : txt(row[col.check]) });
  }
  return rows;
}

/**
 * Pure: the Budget tab rows whose Check needs a look, worst first (Money › Budget banner, Dec 29).
 * The Check wording comes from Ahmed's threshold tables; only its leading symbol and words decide:
 *   ▲ … "way" / "well" → red; any other ▲ → orange; ● → amber; ✓ or anything else → not shown.
 * → [{ label, level:'red'|'orange'|'amber', wording, amount, ceiling, floor:bool }]
 */
function bgAlerts_(rows) {
  var rank = { red: 0, orange: 1, amber: 2 }, out = [];
  (rows || []).forEach(function(r) {
    var chk = String(r && r.check || '').trim(), level = null;
    if (/^▲/.test(chk)) level = /\b(way|well)\b/i.test(chk) ? 'red' : 'orange';
    else if (/^●/.test(chk)) level = 'amber';
    if (!level) return;
    out.push({ label: r.label, level: level, wording: chk.replace(/^[▲●✓]\s*/, ''), amount: r.value == null ? null : r.value,
      ceiling: r.ceiling == null ? null : r.ceiling, floor: /floor/i.test(chk) });
  });
  return out.sort(function(a, b) { return rank[a.level] - rank[b.level]; });
}

/** Pure: the morning email's one budget line — red alerts only — or '' when there are none. */
function bgAlertEmailText_(alerts) {
  return (alerts || []).filter(function(a) { return a.level === 'red'; }).map(function(a) { return a.label + ' ' + a.wording; }).join(' · ');
}

/**
 * Reads the Budget tab of the Simple Ass Tracker (read only): bgBudgetRows_ turns it into rows.
 * SAT_SHEET_ID must be set in Script Properties.
 */
function webGetBudget_() {
  var sheetId = veraSettingId_('SAT_SHEET_ID');
  if (!sheetId) return { ok: true, rows: [], configured: false };

  try {
    var ss    = SpreadsheetApp.openById(sheetId);
    var sheet = ss.getSheetByName('Budget');
    if (!sheet) return { ok: true, rows: [], configured: false, error: 'Budget tab not found' };

    var lastRow = sheet.getLastRow();
    if (lastRow < 1) return { ok: true, rows: [], configured: true };

    var numCols = Math.max(1, Math.min(sheet.getLastColumn(), 12));
    var data    = sheet.getRange(1, 1, lastRow, numCols).getValues();
    var rows = bgBudgetRows_(data);
    return { ok: true, rows: rows, alerts: bgAlerts_(rows), configured: true };
  } catch (err) {
    Logger.log('webGetBudget_ error: ' + err.message);
    return { ok: false, error: err.message, rows: [] };
  }
}

// ---- Tracker Budget (Issue #187) -------------------------------------------

/**
 * Reads the "Tracker" tab from the SAT spreadsheet and returns a structured
 * breakdown of shared, Ahmed-personal, and Victoria-personal expenses.
 *
 * The Tracker tab uses a 3-column layout:
 *   Col B (idx 1): Ahmed label    Col C (idx 2): Ahmed value
 *   Col E (idx 4): Shared label   Col F (idx 5): Shared amount   Col G (idx 6): Payer
 *   Col I (idx 8): Victoria label Col J (idx 9): Victoria value
 *
 * Column positions are detected dynamically from the header area so the
 * function degrades gracefully if the layout shifts.
 */
function webDebugSlack_() {
  var props = veraStateProps_('SLACK');   // Slack's trail is one bundle (Settings.js); old properties still read
  var lastPost       = props.getProperty('SLACK_LAST_POST')       || 'never';
  var lastInteract   = props.getProperty('SLACK_LAST_INTERACT')   || 'never';
  var lastQueued     = props.getProperty('SLACK_LAST_QUEUED')     || 'never';
  var lastProcessed  = props.getProperty('SLACK_LAST_PROCESSED')  || 'never';
  var lastUpdate     = props.getProperty('SLACK_LAST_UPDATE')     || 'never';
  return {
    ok: true,
    lastPost:      JSON.parse(lastPost === 'never' ? 'null' : lastPost),
    lastInteract:  lastInteract,
    lastQueued:    lastQueued,
    lastProcessed: lastProcessed,
    lastUpdate:    lastUpdate,
  };
}

/**
 * Web-exposed view of the API_HEALTH_STATE map (ApiHealth.js) plus whether
 * the Static Maps email key is configured — lets Issue #210's Google Fit /
 * Maps-in-email verification happen from a browser instead of requiring the
 * Apps Script editor. Never returns the actual key value, only whether one
 * is set.
 */
function webDebugApiHealth_() {
  var state = getApiHealthState_();
  var tz    = Session.getScriptTimeZone();

  function stamp(ms) {
    return ms ? Utilities.formatDate(new Date(ms), tz, 'MM/dd HH:mm') : 'never';
  }

  var sources = {};
  Object.keys(state).forEach(function(s) {
    var e = state[s];
    sources[s] = {
      ok:                  !e.consecutiveFailures,
      lastSuccess:         stamp(e.lastSuccess),
      lastFailure:         stamp(e.lastFailure),
      consecutiveFailures: e.consecutiveFailures || 0,
      lastError:           e.lastError || '',
    };
  });

  return {
    ok: true,
    sources: sources,
    staticMapsKeyConfigured: !!(PropertiesService.getScriptProperties().getProperty('GOOGLE_STATIC_MAPS_API_KEY')),
  };
}

/**
 * GET maps_browser_key → {ok, key}: the dashboard's trip map key, so each device doesn't need it
 * typed into Settings. Owner only. This is a SEPARATE key from GOOGLE_STATIC_MAPS_API_KEY: it ends
 * up in the browser, so it must be restricted in Cloud Console to the dashboard's address (HTTP
 * referrer) and to the Maps JavaScript API. The server key is never returned here. key is '' when
 * the GOOGLE_MAPS_BROWSER_KEY Script Property isn't set.
 */
function webMapsBrowserKey_() {
  var refused = peopleOwnerOnly_();
  if (refused) return refused;
  var key = String(PropertiesService.getScriptProperties().getProperty('GOOGLE_MAPS_BROWSER_KEY') || '').trim();
  return { ok: true, key: key };
}

function webDebugTracker_() {
  var t = bgReadTracker_();
  if (t.error) return { ok: false, error: t.error };
  var m = budgetModel_(t.grid);
  if (!m.ok) return { ok: false, error: m.error, rows: t.grid.slice(0, 30) };
  return { ok: true, tab: BG_TAB_, people: m.people.map(function(p) { return p.name; }), bills: m.bills.length, missing: m.missing, cells: m.cells };
}

/**
 * GET budget_tracker → the Finance overview's figures, from Household Split through the Budget engine
 * (Budget.js) so they match Finances › Budget. The old shape is kept: shared lines with who pays them,
 * each person's lines and income, and the transfer summary. Due days come from the Bill Schedule.
 */
function webGetTrackerBudget_() {
  var plan = bsPlan_();
  if (plan.error) return { ok: true, configured: !!plan.configured, error: plan.error };
  var c = plan.computed, sched = {};
  try { sched = bsReadSchedule_(); } catch (e) {}
  var entry = function(x) { var s = sched[String(x.name).toLowerCase()] || {};
    return { name: x.name, amount: x.amount, paidBy: x.account || 'Joint', dueDay: s.dueDay || x.dueDay || null, kind: x.kind, keptAs: x.keptAs, category: x.category, fromPay: !!x.fromPay }; };
  var out = { ok: true, configured: true, tab: BG_TAB_,
    sharedFixed: c.shared.lines.filter(function(x) { return x.kind !== 'nice'; }).map(entry),
    sharedNiceToHave: c.shared.lines.filter(function(x) { return x.kind === 'nice'; }).map(entry), summary: {} };
  var S = out.summary;
  c.people.forEach(function(p) {
    var k = p.key.replace(/[^a-z0-9]/g, '');
    out[k + 'Fixed'] = p.fixed.map(function(x) { return { name: x.name, amount: x.amount, kind: x.type, keptAs: x.keptAs }; });
    out[k + 'NiceToHave'] = p.nice.map(function(x) { return { name: x.name, amount: x.amount, kind: 'nice', keptAs: x.keptAs }; });
    out[k + 'Income'] = { gross: p.gross, net: p.takeHome, takeHome: p.takeHome };
    S[k + 'Contribution'] = p.contribution; S[k + 'TransferChecking'] = p.checking; S[k + 'TransferSavings'] = p.savings;
    S[k + 'CardCovered'] = p.ownCards; S[k + 'LeftOver'] = p.disposable;
  });
  S.totalShared = c.shared.total; S.totalSharedFixed = bgRound_(c.shared.fixed + c.shared.variable); S.totalSharedNiceToHave = c.shared.nice;
  S.jointCovered = c.shared.joint; S.split = c.split; S.settleUp = c.settleUp; S.sharedSavings = c.shared.savings;
  // Each person as the sheet's Split section lays it out, for the transfer calculator.
  // The sheet's own "Transfer to Joint Checking" figure too, so the card can say when VERA's working-out drifts from it (Dec 30).
  var T = (plan.model && plan.model.tracker) || {};
  out.people = c.people.map(function(p) { return { key: p.key, name: p.name, share: p.share, contribution: p.contribution, fromPay: p.fromPay, ownCard: p.ownCard, cross: p.cross,
    checking: p.checking, savings: p.savings, sheetChecking: (T.checking || {})[p.key] != null ? T.checking[p.key] : null }; });
  // The Joint checkpoints, month by month (a renewal only in its month, at its full payment).
  try { var when = bsWhen_(); out.checkpoints = bsCheckpoints_(c, sched, when.month, 12, when.today); } catch (e) { out.checkpoints = []; Logger.log('checkpoints: ' + e.message); }
  return out;
}

/** The old Tracker tab's cell editor is retired: Finances › Budget writes Household Split (budget_write). */
function webUpdateTrackerEntry_(e) {
  return { ok: false, error: 'The old Tracker tab is retired. Change budget figures on Finances › Budget, which writes the Household Split tab.' };
}

/** The Household Split bill whose name matches a bill title ('' when none), for the old Bills sheet's Budget Entry. */
function findTrackerBudgetEntry_(title, names) {
  var titleLower = String(title || '').toLowerCase();
  for (var i = 0; i < names.length; i++) {
    var entryLower = String(names[i]).toLowerCase();
    if (entryLower === titleLower) return names[i];
    if (entryLower.length >= 4 && titleLower.indexOf(entryLower) !== -1) return names[i];
    if (titleLower.length >= 4 && entryLower.indexOf(titleLower) !== -1) return names[i];
  }
  return '';
}

// ---- Bills (Issue #57) -----------------------------------------------------

/**
 * Global pre-assignment: builds a map from bill index → matched transaction.
 * Scores ALL (bill, tx) candidate pairs first, then assigns best pairs greedily
 * (highest score, lowest amtDiff) so two similar bills never fight over the
 * same transaction.
 *
 * Score legend:
 *   3 = description match + exact amount (≤$1 diff)
 *   2 = description match + near amount (≤20%)
 *   1 = description match only
 *   0 = amount-only match (≤20%)
 *
 * @param  {Array}  billRows — raw sheet rows (same order as data.forEach)
 * @param  {Array}  txList   — from getTransactionMatchMap_()
 * @param  {Object} aliasMap — from getConfigAliases_() (may be undefined)
 * @return {Object} { billIdx: { description, amount } }
 */
function buildTxMatchMap_(billRows, txList, aliasMap) {
  aliasMap = aliasMap || {};
  var pairs = [];

  billRows.forEach(function(row, bIdx) {
    var billName = String(row[0] || '').trim();
    if (!billName) return;
    var billAmt = row[1] !== '' ? Number(row[1]) : null;
    var nameLow = billName.toLowerCase();
    var words   = nameLow.split(/\s+/).filter(function(w) { return w.length > 3; });
    var aliasKws = Object.keys(aliasMap).filter(function(kw) {
      return aliasMap[kw].toLowerCase() === nameLow;
    });

    txList.forEach(function(tx, tIdx) {
      var descLow   = tx.description; // already lowercased
      var descMatch = false;

      // Alias match
      for (var a = 0; a < aliasKws.length; a++) {
        if (descLow.indexOf(aliasKws[a]) !== -1) { descMatch = true; break; }
      }
      // Bill name ⊆ description
      if (!descMatch && descLow.indexOf(nameLow) !== -1) descMatch = true;
      // Description ⊆ bill name
      if (!descMatch && nameLow.indexOf(descLow) !== -1) descMatch = true;
      // Any significant word from bill name in description
      if (!descMatch) {
        for (var w = 0; w < words.length; w++) {
          if (descLow.indexOf(words[w]) !== -1) { descMatch = true; break; }
        }
      }

      // Account-name matching — same 4-tier rules applied to tx.account (column B)
      // Catches credit-card payment rows where the account IS the card name
      // e.g. bill "Bilt World Elite Mastercard" matches account "Bilt World Elite Mastercard - Ending in 2335"
      var acctLow   = tx.account || '';
      var acctMatch = false;
      for (var aa = 0; aa < aliasKws.length; aa++) {
        if (acctLow.indexOf(aliasKws[aa]) !== -1) { acctMatch = true; break; }
      }
      if (!acctMatch && acctLow.indexOf(nameLow) !== -1) acctMatch = true; // bill name ⊆ account
      if (!acctMatch && nameLow.indexOf(acctLow) !== -1) acctMatch = true; // account ⊆ bill name
      if (!acctMatch) {
        for (var wa = 0; wa < words.length; wa++) {
          if (acctLow.indexOf(words[wa]) !== -1) { acctMatch = true; break; }
        }
      }

      var nameMatch = descMatch || acctMatch;
      var txAbsAmt = Math.abs(tx.amount);
      var amtDiff  = billAmt != null ? Math.abs(txAbsAmt - billAmt) : Infinity;
      var amtPct   = billAmt != null && billAmt !== 0 ? amtDiff / billAmt : Infinity;
      var amtMatch = amtPct <= 0.20;
      if (!nameMatch && !amtMatch) return;

      // Hard reject: if bill has a known amount and the transaction is >5× off,
      // don't show it at all (prevents e.g. "Verizon Internet Bill" $49.99 matching
      // a $3,775 transaction just because "bill" is a word in both)
      if (billAmt != null && billAmt > 0 && txAbsAmt > billAmt * 5 && !amtMatch) return;

      var exactAmt = billAmt != null && amtDiff <= 1;

      // Score 4: CC autopay keyword in description + name match + exact amount.
      // "Automatic Payment" / "Autopay Payment" / "Autopay" exclusively appear on
      // credit card payment transactions — this ensures the card's own payment record
      // always beats a generic description match on the same bill.
      var isCCAutopay = descLow.indexOf('automatic payment') !== -1 ||
                        descLow.indexOf('autopay payment')   !== -1 ||
                        descLow.indexOf('autopay')           !== -1;
      var score;
      if (nameMatch && isCCAutopay && exactAmt) score = 4; // CC autopay + name + exact → highest
      else if (nameMatch && exactAmt)           score = 3;
      else if (nameMatch && isCCAutopay && amtMatch) score = 3; // CC autopay + name + near
      else if (nameMatch && amtMatch)           score = 2;
      else if (nameMatch)                       score = 1;
      else                                      score = 0; // amount-only
      pairs.push({ bIdx: bIdx, tIdx: tIdx, score: score, amtDiff: amtDiff });
    });
  });

  // Sort: highest score first, then lowest amtDiff (tightest amount match)
  pairs.sort(function(a, b) {
    if (b.score !== a.score) return b.score - a.score;
    return a.amtDiff - b.amtDiff;
  });

  // Step A: collect ALL scored candidates per bill before greedy assignment.
  // pairs is already sorted best-first, so allCandidatesMap[bIdx][0] is the
  // highest-quality match for that bill regardless of conflicts with other bills.
  var allCandidatesMap = {};
  pairs.forEach(function(pair) {
    if (!allCandidatesMap[pair.bIdx]) allCandidatesMap[pair.bIdx] = [];
    var tx = txList[pair.tIdx];
    allCandidatesMap[pair.bIdx].push({
      description: tx.rawDescription || tx.rawAccount,
      amount:      tx.amount
    });
  });

  // Step B: greedy assign — each bill index and tx index claimed at most once
  var usedBills = {}, usedTxs = {}, result = {};
  pairs.forEach(function(pair) {
    if (usedBills[pair.bIdx] || usedTxs[pair.tIdx]) return;
    usedBills[pair.bIdx] = true;
    usedTxs[pair.tIdx]   = true;
    var tx = txList[pair.tIdx];
    result[pair.bIdx] = {
      // Prefer raw description; fall back to account name (for CC payment rows
      // where description is generic "Automatic Payment - Thank You")
      description: tx.rawDescription || tx.rawAccount,
      amount:      tx.amount,
      candidates:  allCandidatesMap[pair.bIdx] || []  // full sorted list for chip cycling
    };
  });
  return result;
}

/**
 * Returns all rows from the Bills tab in the Life OS sheet.
 * Columns: A=Bill, B=Amount, C=Due Day, D=Frequency, E=Category,
 *          F=Account, G=Paid (YYYY-MM), H=Notes
 * paid = true when Paid column equals current YYYY-MM (auto-resets each month).
 */
function webGetBills_() {
  // The tracker and Bill Schedule (BillSchedule.js), when the tracker can be read.
  var tzN = Session.getScriptTimeZone(), monN = Utilities.formatDate(new Date(), tzN, 'yyyy-MM');
  var fresh = (typeof bsBillRows_ === 'function' && bsBillRows_(monN));
  if (fresh) {
    return { ok: true, currentMonth: monN, source: 'tracker', bills: fresh.filter(function(r) { return String(r[0] || '').trim(); }).map(function(r) {
      return { row: null, key: String(r[0]).trim(), bill: String(r[0]).trim(), amount: r[1] !== '' ? Number(r[1]) : null, dueDay: r[2] !== '' ? Number(r[2]) : null,
        frequency: String(r[3] || 'Monthly').trim(), category: String(r[4] || '').trim(), account: String(r[5] || '').trim(), paid: String(r[6] || '').trim() === monN,
        notes: String(r[7] || '').trim(), type: String(r[8] || 'Expense').trim() || 'Expense', budgetEntry: String(r[9] || '').trim(), txMatch: null, txCandidates: [],
        // How often it's due (BillSchedule.js): this month's due dates, the dates paid (every 2 weeks), the next due date.
        dueDates: String(r[10] || '').split(',').filter(Boolean), paidDates: String(r[11] || '').split(',').filter(Boolean), next: String(r[12] || ''),
        dueThisMonth: r.length <= 10 || String(r[10] || '') !== '', autopay: String(r[13] || '') === 'Autopay' }; }) };
  }
  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.BILLS);
  if (!sheet || sheet.getLastRow() < 2) return { ok: true, bills: [] };

  var numRows = sheet.getLastRow() - 1;
  // Read up to BILL_HEADERS.length cols; graceful if Type col not yet added
  var numCols = Math.min(sheet.getLastColumn(), BILL_HEADERS.length);
  var data    = sheet.getRange(2, 1, numRows, numCols).getValues();

  var tz        = Session.getScriptTimeZone();
  var currMonth = Utilities.formatDate(new Date(), tz, 'yyyy-MM');
  var txList    = getTransactionMatchMap_(currMonth); // [] if TRANSACTIONS_SHEET_ID not set
  var aliasMap  = getConfigAliases_();               // { keyword: 'Bill Name', ... }

  var matchMap = buildTxMatchMap_(data, txList, aliasMap);

  var bills = [];
  data.forEach(function(row, idx) {
    var bill = String(row[0] || '').trim();
    if (!bill) return;
    var paidVal = String(row[6] || '').trim();
    bills.push({
      row:       idx + 2,
      bill:      bill,
      amount:    row[1] !== '' ? Number(row[1]) : null,
      dueDay:    row[2] !== '' ? Number(row[2]) : null,
      frequency: String(row[3] || 'Monthly').trim(),
      category:  String(row[4] || '').trim(),
      account:   String(row[5] || '').trim(),
      paid:      paidVal === currMonth,
      notes:     String(row[7] || '').trim(),
      type:        String(row[8] || 'Expense').trim() || 'Expense', // 'Expense'|'Income'
      budgetEntry: String(row[9] || '').trim(),
      txMatch:      matchMap[idx] ? { description: matchMap[idx].description, amount: matchMap[idx].amount } : null,
      txCandidates: matchMap[idx] ? (matchMap[idx].candidates || []) : [],
    });
  });

  return { ok: true, bills: bills, currentMonth: currMonth };
}

/**
 * Toggles the Paid status of a bill for the current month.
 * If already paid this month → clears the field.
 * If not paid → sets to current YYYY-MM.
 */
function webToggleBill_(e) {
  // By name: Bill Schedule's Paid column (the bills come from the tracker now).
  var lineP = e && e.parameter && String(e.parameter.line || '').trim();
  if (lineP && typeof bsSetPaid_ === 'function') {
    var monT = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM');
    // date: one payment of a bill every 2 weeks (yyyy-MM-dd).
    var dateT = String(e.parameter.date || '').trim();
    return { ok: true, line: lineP, date: dateT, paid: bsSetPaid_(lineP, monT, null, undefined, /^\d{4}-\d{2}-\d{2}$/.test(dateT) ? dateT : undefined) };
  }
  var rowNum = parseInt((e.parameter && e.parameter.row) || '0', 10);
  if (isNaN(rowNum) || rowNum < 2) throw new Error('Invalid row: ' + e.parameter.row);

  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.BILLS);
  if (!sheet) throw new Error('Bills tab not found');

  var tz        = Session.getScriptTimeZone();
  var currMonth = Utilities.formatDate(new Date(), tz, 'yyyy-MM');

  var cell    = sheet.getRange(rowNum, 7); // Column G = Paid
  var current = String(cell.getValue() || '').trim();
  var newVal  = (current === currMonth) ? '' : currMonth;

  cell.setValue(newVal);
  SpreadsheetApp.flush(); // ensure write is committed before caller reads it back
  return { ok: true, row: rowNum, paid: newVal !== '' };
}

/**
 * For every Bills sheet row where a transaction match is found AND the bill is
 * not already paid for the current month, writes the current YYYY-MM to the
 * Paid column. Idempotent — safe to call multiple times.
 * Returns { ok: true, synced: N }.
 */
/**
 * The tracker's bills (bsBillRows_ rows) marked paid in Bill Schedule where this month's
 * transactions show them paid. Paid ones (and autopay, which reads as paid) are left alone; a bill
 * every 2 weeks is skipped, since a match doesn't say which of its dates it paid.
 * setPaid: bsSetPaid_ (passed in, so a test can watch it). → { ok, synced, bills: [names] }.
 */
/** Pure (#316): a sync in words. rows: bsBillRows_; names: the bills it marks. */
function bsSyncLines_(rows, names, month) {
  var money = function(n) { return n === '' || n == null || isNaN(n) ? '' : ' ($' + (Math.round(Number(n) * 100) / 100).toLocaleString('en-US') + ')'; };
  var byName = {}; (rows || []).forEach(function(r) { byName[String(r[0] || '').trim()] = r; });
  var out = [];
  if (names && names.length) out.push('Marks ' + names.length + ' bill' + (names.length === 1 ? '' : 's') + ' paid: ' + names.map(function(n) { return n + money((byName[n] || [])[1]); }).join(', '));
  else out.push('No unpaid bills found in this month’s transactions');
  var left = (rows || []).filter(function(r) { return String(r[0] || '').trim() && String(r[6] || '').trim() === month; }).length;
  if (left) out.push('Already paid or on autopay: ' + left + ', left alone');
  if ((rows || []).some(function(r) { return /bi-?weekly/i.test(String(r[3] || '')) && String(r[6] || '').trim() !== month; })) out.push('Bills every 2 weeks are left for you to tick');
  return out;
}

function bsSyncPaidFromTx_(rows, txList, aliasMap, month, setPaid) {
  var matched = buildTxMatchMap_(rows, txList || [], aliasMap || {}), names = [];
  (rows || []).forEach(function(row, idx) {
    var bill = String(row[0] || '').trim();
    if (!bill || String(row[6] || '').trim() === month || !matched[idx]) return;
    if (/bi-?weekly/i.test(String(row[3] || ''))) return;
    setPaid(bill, month, true);
    names.push(bill);
  });
  return { ok: true, synced: names.length, bills: names };
}

function webSyncBillsFromTransactions_(p) {
  p = p || {};
  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.BILLS);

  var tz        = Session.getScriptTimeZone();
  var currMonth = Utilities.formatDate(new Date(), tz, 'yyyy-MM');
  // The bills come from the tracker now, and paid is kept in Bill Schedule (BillSchedule.js), which
  // every bill reader uses. This used to mark the old Bills sheet, so a sync said "3 marked paid" and
  // nothing on the page changed. The old sheet is only used when the tracker can't be read.
  var bsRows = typeof bsBillRows_ === 'function' ? bsBillRows_(currMonth) : null;
  if (!bsRows && p.preview) return { ok: true, preview: true, lines: ['The tracker can’t be read just now, so VERA can’t check'] };
  if (bsRows) {
    var txs = getTransactionMatchMap_(currMonth), al = getConfigAliases_();
    // #316: the preview runs the same match and marks nothing; the save says the same.
    var dry = bsSyncPaidFromTx_(bsRows, txs, al, currMonth, function() {});
    var lines = bsSyncLines_(bsRows, dry.bills, currMonth);
    if (p.preview) return { ok: true, preview: true, lines: lines };
    var done = bsSyncPaidFromTx_(bsRows, txs, al, currMonth, bsSetPaid_);
    done.lines = lines;
    return done;
  }
  if (!sheet || sheet.getLastRow() < 2) return { ok: true, synced: 0 };
  var numRows   = sheet.getLastRow() - 1;
  var numCols   = Math.min(sheet.getLastColumn(), BILL_HEADERS.length);
  var data      = sheet.getRange(2, 1, numRows, numCols).getValues();
  var txList    = getTransactionMatchMap_(currMonth);
  var aliasMap  = getConfigAliases_();
  var synced    = 0;

  var matchMap = buildTxMatchMap_(data, txList, aliasMap);

  data.forEach(function(row, idx) {
    var bill    = String(row[0] || '').trim();
    if (!bill) return;
    var paidVal = String(row[6] || '').trim();
    if (paidVal === currMonth) return; // already paid this month
    if (!matchMap[idx]) return;

    sheet.getRange(idx + 2, 7).setValue(currMonth); // Column G = Paid
    synced++;
  });

  return { ok: true, synced: synced };
}

function webAddBill_(e) {
  const p        = e.parameter || {};
  const billName = (p.bill || p.name || '').trim();
  if (!billName) throw new Error('Bill name is required');
  const sheet = getSpreadsheet().getSheetByName(TABS.BILLS);
  if (!sheet) throw new Error('Bills tab not found');
  // BILL_HEADERS: Bill | Amount | Due Day | Frequency | Category | Account | Paid | Notes | Type
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, BILL_HEADERS.length).setValues([[
    billName,
    p.amount  !== undefined ? (Number(p.amount)  || '') : '',
    p.dueDay  !== undefined ? (Number(p.dueDay)  || '') : '',
    (p.frequency || 'Monthly').trim(),
    (p.category  || '').trim(),
    (p.account   || '').trim(),
    '',
    (p.notes     || '').trim(),
    (p.type      || 'Expense').trim(),  // 'Expense' | 'Income'
  ]]);
  return { ok: true, bill: billName, action: 'created' };
}

function webDeleteBill_(e) {
  var row = parseInt((e.parameter && e.parameter.row) || '0', 10);
  if (!row) return { ok: false, error: 'Missing row' };
  var sheet = getSpreadsheet().getSheetByName(TABS.BILLS);
  if (!sheet) return { ok: false, error: 'Bills tab not found' };
  if (row < 2 || row > sheet.getLastRow()) return { ok: false, error: 'Row out of range' };
  sheet.deleteRow(row);
  return { ok: true, deleted: row };
}

function webUpdateBill_(e) {
  var p   = e.parameter || {};
  var row = parseInt(p.row || '0', 10);
  if (!row) return { ok: false, error: 'Missing row' };
  var sheet = getSpreadsheet().getSheetByName(TABS.BILLS);
  if (!sheet) return { ok: false, error: 'Bills tab not found' };
  if (row < 2 || row > sheet.getLastRow()) return { ok: false, error: 'Row out of range' };

  // Read existing row to support partial-patch calls (e.g. only passing account or budgetEntry)
  var numCols = Math.min(sheet.getLastColumn(), BILL_HEADERS.length);
  var existing = sheet.getRange(row, 1, 1, numCols).getValues()[0];
  var def = function(pval, idx) { return pval !== undefined && pval !== null ? pval : (existing[idx] || ''); };

  var billName = (p.bill || p.name || '').trim() || String(existing[0] || '').trim();
  if (!billName) return { ok: false, error: 'Bill name is required' };

  // BILL_HEADERS: Bill | Amount | Due Day | Frequency | Category | Account | Paid | Notes | Type | Budget Entry
  var paidVal = existing[6]; // preserve Paid column
  sheet.getRange(row, 1, 1, BILL_HEADERS.length).setValues([[
    billName,
    p.amount   !== undefined && p.amount  !== '' ? (Number(p.amount)  || '') : (existing[1] !== '' ? existing[1] : ''),
    p.dueDay   !== undefined && p.dueDay  !== '' ? (Number(p.dueDay)  || '') : (existing[2] !== '' ? existing[2] : ''),
    (p.frequency !== undefined ? p.frequency : String(existing[3] || 'Monthly')).trim() || 'Monthly',
    (p.category  !== undefined ? p.category  : String(existing[4] || '')).trim(),
    (p.account   !== undefined ? p.account   : String(existing[5] || '')).trim(),
    paidVal,
    (p.notes     !== undefined ? p.notes     : String(existing[7] || '')).trim(),
    (p.type      !== undefined ? p.type      : String(existing[8] || 'Expense')).trim() || 'Expense',
    (p.budgetEntry !== undefined ? p.budgetEntry : String(existing[9] || '')).trim(),
  ]]);
  return { ok: true, row: row, bill: billName, action: 'updated' };
}

// ---- Transaction Matching Helpers ------------------------------------------

/**
 * Reads current-month transactions from the Transactions sheet and returns a
 * flat list of { description (lowercased), rawDescription, amount } objects.
 * Returns [] gracefully if TRANSACTIONS_SHEET_ID is not set or sheet is inaccessible.
 */
function getTransactionMatchMap_(currMonth) {
  var id = veraSettingId_('TRANSACTIONS_SHEET_ID');
  if (!id) return [];

  var ss;
  try { ss = SpreadsheetApp.openById(id); }
  catch (e) { Logger.log('Bills txMatch: cannot open TRANSACTIONS_SHEET_ID — ' + e.message); return []; }

  // Every transactions tab, old or new layout (txReadRows_ in Finance.js).
  var rawRows = txReadRows_(ss);

  // Columns: Date(0) | Account(1) | Description(2) | Category(3) | Tags(4) | Amount(5)
  var tz = Session.getScriptTimeZone();
  var txList = [];
  rawRows.forEach(function(row) {
    var dateVal = row[0];
    var dateStr = '';
    if (dateVal instanceof Date) {
      dateStr = cwDay_(dateVal).slice(0, 7);   // the month the cell means, whatever the time zone (CardWorth.js)
    } else {
      dateStr = String(dateVal || '').slice(0, 7);
    }
    if (dateStr !== currMonth) return;

    var desc   = String(row[2] || '').trim();
    var amount = parseFloat(String(row[5]).replace(/[$,]/g, ''));
    if (!desc || isNaN(amount)) return;

    var acct = String(row[1] || '').trim();
    txList.push({
      description:    desc.toLowerCase(),
      rawDescription: desc,
      amount:         amount,
      account:        acct.toLowerCase(),
      rawAccount:     acct,
    });
  });
  return txList;
}

/**
 * Returns current-month transactions for the bill tracker's "link transaction" picker.
 * Provides description + amount for each tx so the user can manually map a bill to a tx.
 */
function webGetTxList_() {
  var tz        = Session.getScriptTimeZone();
  var currMonth = Utilities.formatDate(new Date(), tz, 'yyyy-MM');
  var txList    = getTransactionMatchMap_(currMonth);
  return {
    ok: true,
    transactions: txList.map(function(tx) {
      return { description: tx.rawDescription || tx.rawAccount, amount: tx.amount };
    })
  };
}

/**
 * Returns the last N transactions across all months, sorted newest-first.
 * Used by the Finance Overview tab (Issue #77).
 */
function webGetRecentTransactions_() {
  var id = veraSettingId_('TRANSACTIONS_SHEET_ID');
  if (!id) return { ok: true, transactions: [], configured: false };

  var ss;
  try {
    ss = SpreadsheetApp.openById(id);
  } catch (e) {
    try { sendSlackLog_('\ud83d\udcca External sheet read failed: TRANSACTIONS_SHEET_ID (' + e.message + ')'); } catch (se) {}
    return { ok: true, transactions: [], configured: true, error: e.message };
  }

  var rawRows = txReadRows_(ss);   // every transactions tab, old or new layout (Finance.js)

  var tz = Session.getScriptTimeZone();

  var transactions = rawRows
    .filter(function(r) { return r[0] && String(r[2] || '').trim(); })
    .map(function(r) {
      var d       = r[0] instanceof Date ? r[0] : new Date(r[0]);
      var dateOk  = !isNaN(d.getTime());
      var amount  = parseFloat(String(r[5]).replace(/[$,]/g, ''));
      return {
        date:        dateOk ? Utilities.formatDate(d, tz, 'MMM d') : '',
        dateSort:    dateOk ? Utilities.formatDate(d, tz, 'yyyy-MM-dd') : '',
        description: String(r[2] || '').trim(),
        category:    String(r[3] || 'Uncategorized').trim(),
        amount:      isNaN(amount) ? 0 : amount,
        account:     String(r[1] || '').trim(),
      };
    })
    .filter(function(t) { return t.description; })
    .sort(function(a, b) {
      if (b.dateSort < a.dateSort) return -1;
      if (b.dateSort > a.dateSort) return  1;
      return 0;
    })
    .slice(0, 12);

  return { ok: true, transactions: transactions, configured: true };
}

/**
 * Returns the first transaction in txList whose description matches billName,
 * using three progressively broader rules (all case-insensitive):
 *   1. Bill name is a substring of the transaction description
 *   2. Transaction description is a substring of the bill name
 *   3. Any word in the bill name that is >3 chars appears in the transaction description
 * Returns { description, amount } or null.
 */
/**
 * Resolves a 3-letter IATA airport code to a city name using the free
 * AirportGap API (no key required).  Returns the city string, or null
 * if the code is unknown or the request fails.
 * e.g. "TPA" → "Tampa", "ANC" → "Anchorage"
 */
function resolveIataToCity_(iata) {
  var url = 'https://airportgap.com/api/airports/' + encodeURIComponent(iata);
  try {
    var response = fetchTracked_('airportgap', url, { muteHttpExceptions: true });
    if (response.getResponseCode() !== 200) return null;
    var data = JSON.parse(response.getContentText());
    if (data && data.data && data.data.attributes && data.data.attributes.city) {
      return data.data.attributes.city;
    }
  } catch (e) {
    Logger.log('resolveIataToCity_ error for "' + iata + '": ' + e.message);
  }
  return null;
}

/**
 * Resolves a 3-letter IATA code to its country name via the AirportGap API.
 * Shares the same endpoint as resolveIataToCity_() — just reads a different attribute.
 * `cache` is a plain object used for memoization across calls within the same invocation.
 * Returns the country string (e.g. "United States") or null on failure.
 *
 * Config key: home_country (default "United States") — country string must match exactly.
 */
function resolveIataCountry_(iata, cache) {
  if (!iata) return null;
  var key = iata.toUpperCase();
  if (cache && cache[key] !== undefined) return cache[key];
  try {
    var resp = fetchTracked_('airportgap', 'https://airportgap.com/api/airports/' + encodeURIComponent(key),
                                 { muteHttpExceptions: true });
    if (resp.getResponseCode() !== 200) { if (cache) cache[key] = null; return null; }
    var attrs = JSON.parse(resp.getContentText()).data.attributes;
    var country = (attrs && attrs.country) ? String(attrs.country) : null;
    if (cache) cache[key] = country;
    return country;
  } catch (e) {
    Logger.log('resolveIataCountry_ error for "' + iata + '": ' + e.message);
    if (cache) cache[key] = null;
    return null;
  }
}

/**
 * GET ?action=airport_countries&codes=LHR,ORD
 * The country of each airport, so the travel card knows which legs cross a
 * border (international check-in time going out, customs coming home).
 * Cached for six hours per code; an airport that can't be looked up is left out.
 */
function webAirportCountries_(e) {
  var p = (e && e.parameter) || {};
  var codes = String(p.codes || '').toUpperCase().split(/[^A-Z]+/)
    .filter(function(c) { return /^[A-Z]{3}$/.test(c); }).slice(0, 12);
  var out = {}, cache = null, memo = {};
  try { cache = CacheService.getScriptCache(); } catch (err) {}
  codes.forEach(function(c) {
    var hit = null;
    try { hit = cache && cache.get('iata_country_' + c); } catch (err) {}
    if (hit) { out[c] = hit; return; }
    var country = resolveIataCountry_(c, memo);
    if (country) {
      out[c] = country;
      try { if (cache) cache.put('iata_country_' + c, country, 21600); } catch (err) {}
    }
  });
  return { ok: true, countries: out };
}

/**
 * GET ?action=get_flight_insights&origin=IAD&dest=LHR&depTime=10:30&arrTime=22:45&flightDate=2026-06-25
 * Returns Claude-generated "Useful to Know" flight insights for the active travel card.
 * Delegates to buildTravelFlightInsightsData_() in TravelDayBriefing.js.
 */
function webGetFlightInsights_(e) {
  try {
    var p        = (e && e.parameter) || {};
    var origin   = String(p.origin   || '').trim().toUpperCase();
    var dest     = String(p.dest     || '').trim().toUpperCase();
    var depTime  = String(p.depTime  || '').trim();
    var arrTime  = String(p.arrTime  || '').trim();
    var flightDate = String(p.flightDate || '').trim();

    if (!origin && !dest) return { ok: false, error: 'origin or dest required' };

    // Build a synthetic single-row array matching the Itinerary row schema
    // [0]=id, [1]=tripKey, [2]=type, [3]=title, [4]=date, [5]=startTime, [6]=endTime, [7]=location, [8]=notes, [9]=metadata
    var metaJson = JSON.stringify({ origin: origin, dest: dest,
      dep_scheduled: depTime, arr_scheduled: arrTime });
    var syntheticRow = ['', '', 'flight', origin + ' → ' + dest,
      flightDate, depTime, arrTime, origin + ' → ' + dest, '', metaJson];

    var cfg      = getConfigValues();
    var homeCity = String(cfg['weather_location'] || '').trim();
    var insights = buildTravelFlightInsightsData_([syntheticRow], homeCity);

    if (!insights) return { ok: false, error: 'No insights generated' };
    return { ok: true, insights: insights };
  } catch (err) {
    Logger.log('webGetFlightInsights_ error: ' + err.message);
    return { ok: false, error: err.message };
  }
}

/**
 * Returns weather at the given destination for a specific local hour.
 * location = IATA airport code (e.g. "TPA") or city name.
 *   IATA codes are resolved to city names via AirportGap before geocoding,
 *   so OWM always receives a real city name (not a 3-letter code).
 * hour     = local arrival hour 0–23; -1 or omitted → current script hour.
 * Requires WEATHER_API_KEY Script Property.
 */
function webGetDestWeather_(e) {
  var p        = e.parameter;
  var location = (p.location || '').trim();
  var hour     = parseInt(p.hour || '-1', 10);
  if (!location) return { ok: false, reason: 'no_location' };

  var apiKey = PropertiesService.getScriptProperties().getProperty('WEATHER_API_KEY');
  if (!apiKey) return { ok: false, reason: 'not_configured' };

  // If it looks like an IATA code (3 uppercase letters), resolve to city first
  var locationQuery = location;
  if (/^[A-Z]{3}$/.test(location)) {
    var city = resolveIataToCity_(location);
    if (city) locationQuery = city;
    Logger.log('webGetDestWeather_: IATA "' + location + '" → "' + (city || 'unresolved, using raw') + '"');
  }

  var forecast = fetchWeatherForecast_(locationQuery, apiKey);
  if (!forecast || !forecast.list || !forecast.list.length)
    return { ok: false, reason: 'forecast_unavailable' };

  var tzOffset = forecast.city.timezone;  // seconds from UTC
  var slot;
  if (hour >= 0 && hour <= 23) {
    // Specific arrival hour — find the forecast slot closest to that local hour
    slot = findForecastSlot_(forecast.list, hour, tzOffset);
    if (!slot) return { ok: false, reason: 'no_slot' };
  } else {
    // Current conditions — use the nearest forecast slot (list[0])
    // Avoids timezone mismatch from using script server hour vs destination local time
    slot = forecast.list[0];
  }

  return {
    ok:          true,
    temp:        Math.round(slot.main.temp),
    feelsLike:   Math.round(slot.main.feels_like),
    condition:   slot.weather[0].main,
    description: slot.weather[0].description,
    emoji:       weatherEmoji_(slot.weather[0].main),
    city:        forecast.city.name,
    targetHour:  (hour >= 0 && hour <= 23) ? hour : -1,
  };
}

/**
 * Reads all Config rows with key `tx_alias:KEYWORD` and returns a map:
 * { lowercasedKeyword: 'Bill Name', ... }
 * e.g. { 'anthropic': 'Claude Subscription', 'payroll verizon': 'Verizon Paycheck' }
 * Returns {} gracefully if Config tab not found.
 */
function getConfigAliases_() {
  var aliasMap = {};
  try {
    var ss    = getSpreadsheet();
    var sheet = ss.getSheetByName(TABS.CONFIG);
    if (!sheet || sheet.getLastRow() < 2) return aliasMap;
    var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues();
    rows.forEach(function(row) {
      var key = String(row[0] || '').trim();
      var val = String(row[1] || '').trim();
      if (key.indexOf('tx_alias:') === 0 && val) {
        var keyword = key.slice('tx_alias:'.length).trim().toLowerCase();
        if (keyword) aliasMap[keyword] = val;
      }
    });
  } catch (e) { Logger.log('getConfigAliases_: ' + e.message); }
  return aliasMap;
}

/**
 * Checks whether any transaction in txList matches the bill name.
 * Matching order:
 *   0. Alias map (Config tx_alias:KEYWORD → BillName): if any alias for this bill
 *      appears as a substring in a transaction description → immediate match
 *   1. Bill name is a substring of the transaction description
 *   2. Transaction description is a substring of the bill name
 *   3. Any word in the bill name that is >3 chars appears in the transaction description
 * Returns the first matching { description, amount } object, or null.
 *
 * @param {string} billName
 * @param {Array}  txList    — from getTransactionMatchMap_()
 * @param {Object} [aliasMap] — from getConfigAliases_() (optional, defaults to {})
 */
function findTxMatch_(billName, txList, aliasMap, billAmount) {
  if (!billName || !txList || txList.length === 0) return null;
  aliasMap   = aliasMap || {};
  billAmount = (billAmount != null && billAmount > 0) ? Number(billAmount) : null;

  var nameLow = billName.toLowerCase();
  var words   = nameLow.split(/\s+/).filter(function(w) { return w.length > 3; });

  // Build list of alias keywords that map to THIS bill name (case-insensitive)
  var billAliasKeywords = Object.keys(aliasMap).filter(function(kw) {
    return aliasMap[kw].toLowerCase() === nameLow;
  });

  // Collect ALL description-matching candidates (rules 0–3), respecting _used flag
  var descCandidates = [];
  for (var i = 0; i < txList.length; i++) {
    if (txList[i]._used) continue; // already claimed by another bill
    var tx      = txList[i];
    var descLow = tx.description; // already lowercased
    var hit     = false;

    // Rule 0: alias match
    for (var a = 0; a < billAliasKeywords.length; a++) {
      if (descLow.indexOf(billAliasKeywords[a]) !== -1) { hit = true; break; }
    }
    // Rule 1: bill name is substring of description
    if (!hit && descLow.indexOf(nameLow) !== -1) hit = true;
    // Rule 2: description is substring of bill name
    if (!hit && nameLow.indexOf(descLow) !== -1) hit = true;
    // Rule 3: any significant word from bill name appears in description
    if (!hit) {
      for (var w = 0; w < words.length; w++) {
        if (descLow.indexOf(words[w]) !== -1) { hit = true; break; }
      }
    }
    if (hit) descCandidates.push({ idx: i, tx: tx });
  }

  // Pick best description candidate — when bill has an amount, pick closest-amount tx
  if (descCandidates.length > 0) {
    var best = descCandidates[0];
    if (billAmount !== null && descCandidates.length > 1) {
      var bestDiff = Math.abs(Math.abs(best.tx.amount) - billAmount);
      for (var c = 1; c < descCandidates.length; c++) {
        var diff = Math.abs(Math.abs(descCandidates[c].tx.amount) - billAmount);
        if (diff < bestDiff) { bestDiff = diff; best = descCandidates[c]; }
      }
    }
    txList[best.idx]._used = true; // mark claimed so another bill can't reuse it
    return { description: best.tx.rawDescription, amount: best.tx.amount };
  }

  // Rule 4: amount-only fallback — for bills with generic descriptions (e.g. utility payments)
  // Matches the transaction whose amount is within 20% of the bill amount (closest wins)
  if (billAmount !== null) {
    var amtBest = null, amtBestDiff = Infinity;
    for (var j = 0; j < txList.length; j++) {
      if (txList[j]._used) continue;
      var adiff = Math.abs(Math.abs(txList[j].amount) - billAmount);
      if (adiff / billAmount <= 0.20 && adiff < amtBestDiff) {
        amtBestDiff = adiff; amtBest = j;
      }
    }
    if (amtBest !== null) {
      txList[amtBest]._used = true;
      return { description: txList[amtBest].rawDescription, amount: txList[amtBest].amount };
    }
  }

  return null;
}

// ---- Cashflow Endpoint (Income + Expense timeline) -------------------------

/**
 * Returns the day numbers (1-based) within a month on which a bill/income event falls.
 * @param {number} dueDay       1-31 canonical day from Bills sheet
 * @param {string} frequency    'Monthly'|'Bi-weekly'|'Quarterly'|'Annual'|'One-time'
 * @param {number} daysInMonth  actual days in the target month
 */
function projectDays_(dueDay, frequency, daysInMonth) {
  var safeDay = Math.min(dueDay, daysInMonth);
  switch (frequency) {
    case 'Bi-weekly': {
      var days = [];
      for (var offset = -14; offset <= 28; offset += 14) {
        var d = dueDay + offset;
        if (d >= 1 && d <= daysInMonth) days.push(d);
      }
      return days;
    }
    case 'Monthly':
    case 'Quarterly':
    case 'Annual':
    case 'One-time':
    default:
      return [safeDay];
  }
}

/**
 * Cashflow endpoint — returns projected income + expense events for a given month.
 * Query params: action=cashflow, month=YYYY-MM (optional, defaults to current month)
 *
 * Income sources:
 *   (a) Bills sheet rows with Type='Income' — projected dates via projectDays_()
 *   (b) Transactions sheet — positive amounts in the month (actual paychecks)
 *   Dedup: if a transaction fuzzy-matches a Bills income entry, prefer the actual
 *          tx amount/day and mark confirmed=true on the Bills entry.
 *   Unmatched transactions: added as confirmed income, flagged unrecognized=true
 *          if they have no corresponding Bills income entry at all.
 *
 * Expense sources:
 *   Bills sheet rows with Type='Expense' (or empty) — projected dates via projectDays_()
 *
 * Returns: { ok, month, income: [{name,amount,day,source,confirmed,unrecognized}],
 *            expenses: [{name,amount,day,source}], totals: {income,expenses,net} }
 */
function webGetCashflow_(e) {
  var tz = Session.getScriptTimeZone();
  var p  = (e && e.parameter) ? e.parameter : {};

  var month = (p.month || '').trim();
  if (!/^\d{4}-\d{2}$/.test(month))
    month = Utilities.formatDate(new Date(), tz, 'yyyy-MM');

  var parts       = month.split('-');
  var year        = parseInt(parts[0], 10);
  var mon         = parseInt(parts[1], 10);
  var daysInMonth = new Date(year, mon, 0).getDate();

  // ---- 1. Read Bills sheet -----------------------------------------------
  var ss    = getSpreadsheet();
  var billsData = (typeof bsBillRows_ === 'function' && bsBillRows_(month)) || [];
  var sheet = billsData.length ? null : ss.getSheetByName(TABS.BILLS);
  if (sheet && sheet.getLastRow() >= 2) {
    var numCols = Math.min(sheet.getLastColumn(), BILL_HEADERS.length);
    billsData = sheet.getRange(2, 1, sheet.getLastRow() - 1, numCols).getValues();
  }

  var aliasMap = getConfigAliases_();

  // Build category skip list — same config key used by Finance.js spending filter
  var cfgVals_  = getConfigValues();
  var skipRaw_  = String(cfgVals_['finance_skip_categories'] || '').trim();
  var skipList_ = skipRaw_
    ? skipRaw_.split(',').map(function(s) { return s.trim().toLowerCase(); }).filter(Boolean)
    : SKIP_CATEGORIES_DEFAULT_;

  // ---- 2. Project Bills income + expense events ---------------------------
  var incomeProjected  = [];  // from Bills sheet (Type=Income)
  var expenseEvents    = [];  // from Bills sheet (Type=Expense)

  billsData.forEach(function(row) {
    var name      = String(row[0] || '').trim();
    if (!name) return;
    var amount    = row[1] !== '' ? Number(row[1]) : null;
    var dueDay    = row[2] !== '' ? Number(row[2]) : null;
    var frequency = String(row[3] || 'Monthly').trim();
    var type      = String(row[8] || 'Expense').trim() || 'Expense';

    // An expense from the tracker carries this month's due dates (BillSchedule.js: column 11):
    // a quarterly or yearly bill only in its months, a bill every 2 weeks on each date.
    var days;
    if (type !== 'Income' && row.length > 10) {
      days = String(row[10] || '').split(',').filter(Boolean).map(function(d) { return +d.slice(8, 10); });
    } else {
      if (!dueDay || dueDay < 1) return;
      days = projectDays_(dueDay, frequency, daysInMonth);
    }

    days.forEach(function(day) {
      if (type === 'Income') {
        incomeProjected.push({ name: name, amount: amount, day: day, source: 'bills', confirmed: false, unrecognized: false });
      } else {
        expenseEvents.push({ name: name, amount: amount, day: day, source: 'bills' });
      }
    });
  });

  // ---- 3. Read actual transactions for the month (positive = income) ------
  var txIncome = [];
  var txId = veraSettingId_('TRANSACTIONS_SHEET_ID');
  if (txId) {
    try {
      var txSS   = SpreadsheetApp.openById(txId);
      var rawRows = txReadRows_(txSS);   // every transactions tab, old or new layout (Finance.js)

      rawRows.forEach(function(row) {
        var dateVal = row[0];
        var d = (dateVal instanceof Date) ? dateVal : new Date(dateVal);
        if (isNaN(d.getTime())) return;
        if (Utilities.formatDate(d, tz, 'yyyy-MM') !== month) return;
        var amount = parseFloat(String(row[5]).replace(/[$,]/g, ''));
        if (isNaN(amount) || amount <= 0) return;
        var cat = String(row[3] || '').trim().toLowerCase();
        if (cat && skipList_.indexOf(cat) !== -1) return;
        var desc = String(row[2] || '').trim();
        if (!desc) return;
        txIncome.push({ name: desc, amount: amount, day: d.getDate(), source: 'transaction', confirmed: true });
      });
    } catch (txErr) {
      Logger.log('webGetCashflow_: transaction read failed — ' + txErr.message);
    }
  }

  // ---- 4. Dedup: match tx income against Bills income projections ----------
  var matchedTxIdx = {};
  var incomeEvents = incomeProjected.map(function(ev) {
    var evLow    = ev.name.toLowerCase();
    var evAmt    = (ev.amount != null && ev.amount > 0) ? ev.amount : null;
    var words    = evLow.split(/\s+/).filter(function(w) { return w.length > 3; });
    var aliasKws = Object.keys(aliasMap).filter(function(kw) {
      return aliasMap[kw].toLowerCase() === evLow;
    });

    // Collect description-match candidates
    var candidates = [];
    for (var i = 0; i < txIncome.length; i++) {
      if (matchedTxIdx[i]) continue;
      var txLow = txIncome[i].name.toLowerCase();
      var hit = aliasKws.some(function(kw) { return txLow.indexOf(kw) !== -1; })
             || txLow.indexOf(evLow) !== -1
             || evLow.indexOf(txLow) !== -1
             || words.some(function(w) { return txLow.indexOf(w) !== -1; });
      if (hit) candidates.push(i);
    }

    // Pick best candidate — closest amount when multiple description matches
    var bestIdx = candidates.length > 0 ? candidates[0] : -1;
    if (evAmt !== null && candidates.length > 1) {
      var bestDiff = Math.abs((txIncome[candidates[0]].amount || 0) - evAmt);
      for (var c = 1; c < candidates.length; c++) {
        var diff = Math.abs((txIncome[candidates[c]].amount || 0) - evAmt);
        if (diff < bestDiff) { bestDiff = diff; bestIdx = candidates[c]; }
      }
    }
    if (bestIdx >= 0) {
      matchedTxIdx[bestIdx] = true;
      return { name: ev.name, amount: txIncome[bestIdx].amount, day: txIncome[bestIdx].day,
               source: 'transaction', confirmed: true, unrecognized: false };
    }

    // Amount-only fallback (20% tolerance) for income with no description match
    if (evAmt !== null) {
      var amtBest = -1, amtBestDiff = Infinity;
      for (var j = 0; j < txIncome.length; j++) {
        if (matchedTxIdx[j]) continue;
        var adiff = Math.abs((txIncome[j].amount || 0) - evAmt);
        if (adiff / evAmt <= 0.20 && adiff < amtBestDiff) {
          amtBestDiff = adiff; amtBest = j;
        }
      }
      if (amtBest >= 0) {
        matchedTxIdx[amtBest] = true;
        return { name: ev.name, amount: txIncome[amtBest].amount, day: txIncome[amtBest].day,
                 source: 'transaction', confirmed: true, unrecognized: false };
      }
    }

    return ev; // unmatched Bills income entry → keep projected
  });

  // Remaining unmatched transactions (no Bills income entry for them)
  txIncome.forEach(function(tx, i) {
    if (!matchedTxIdx[i]) {
      incomeEvents.push({ name: tx.name, amount: tx.amount, day: tx.day,
                          source: 'transaction', confirmed: true, unrecognized: true });
    }
  });

  // ---- 5. Totals ----------------------------------------------------------
  function sumAmt(arr) { return arr.reduce(function(s, ev) { return s + (ev.amount || 0); }, 0); }
  incomeEvents.sort(function(a, b)  { return a.day - b.day; });
  expenseEvents.sort(function(a, b) { return a.day - b.day; });

  return {
    ok:       true,
    month:    month,
    income:   incomeEvents,
    expenses: expenseEvents,
    totals:   { income: sumAmt(incomeEvents), expenses: sumAmt(expenseEvents),
                net: sumAmt(incomeEvents) - sumAmt(expenseEvents) },
  };
}

// ---- Transaction Alias Management ------------------------------------------

/**
 * Returns all tx_alias entries from the Config tab.
 * Response: { ok, aliases: [{keyword, bill}] }
 */
function webGetTxAliases_() {
  var aliasMap = getConfigAliases_();
  var aliases  = Object.keys(aliasMap).map(function(kw) {
    return { keyword: kw, bill: aliasMap[kw] };
  });
  aliases.sort(function(a, b) { return a.keyword.localeCompare(b.keyword); });
  return { ok: true, aliases: aliases };
}

/**
 * Creates or updates a tx_alias in the Config tab.
 * Params: keyword (the transaction text to match), bill (the bill/income name)
 * If bill is empty, deletes the alias row.
 */
function webSetTxAlias_(e) {
  var p       = (e && e.parameter) ? e.parameter : {};
  var keyword = (p.keyword || '').trim();
  var bill    = (p.bill    || '').trim();
  if (!keyword) throw new Error('keyword is required');

  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.CONFIG);
  if (!sheet) throw new Error('Config tab not found');

  var configKey = 'tx_alias:' + keyword;
  var lastRow   = sheet.getLastRow();
  var existingRow = -1;

  if (lastRow >= 2) {
    var keys = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < keys.length; i++) {
      if (String(keys[i][0]).trim() === configKey) { existingRow = i + 2; break; }
    }
  }

  if (!bill) {
    // Delete: if row exists, clear it (or delete the row)
    if (existingRow > 0) sheet.deleteRow(existingRow);
    return { ok: true, action: 'deleted', keyword: keyword };
  }

  if (existingRow > 0) {
    sheet.getRange(existingRow, 2).setValue(bill);
    return { ok: true, action: 'updated', keyword: keyword, bill: bill };
  }
  sheet.appendRow([configKey, bill]);
  return { ok: true, action: 'created', keyword: keyword, bill: bill };
}

// ---- Calendar Bills (Issue #76) --------------------------------------------

/**
 * Parses a dollar amount from a text string.
 * e.g. "Netflix Subscription $15.99" → 15.99, "$1,200" → 1200
 */
function parseAmountFromText_(text) {
  if (!text) return null;
  var s = String(text);
  var labeled = s.match(/amount[:\s]+\$?([\d,]+(?:\.\d{1,2})?)/i);
  if (labeled) { var lv = parseFloat(labeled[1].replace(/,/g, '')); return isNaN(lv) ? null : lv; }
  var dollar = s.match(/\$([\d,]+(?:\.\d{1,2})?)/);
  if (dollar) { var dv = parseFloat(dollar[1].replace(/,/g, '')); return isNaN(dv) ? null : dv; }
  return null;
}

/**
 * Infers a bill category from which keyword matched the event title.
 */
function inferBillCategory_(title) {
  var t = title.toLowerCase();
  if (t.indexOf('rent') !== -1 || t.indexOf('mortgage') !== -1) return 'Housing';
  if (t.indexOf('subscription') !== -1)                          return 'Subscriptions';
  if (t.indexOf('insurance') !== -1)                             return 'Insurance';
  if (t.indexOf('utilit') !== -1)                                return 'Utilities';
  if (t.indexOf('payment') !== -1)                               return 'Payments';
  return 'Bills';
}

/**
 * Reads all-day calendar events in a rolling window whose title contains a
 * bill keyword. Returns them as a structured list for the Bills dashboard.
 */
function webGetCalendarBills_() {
  var ss  = getSpreadsheet();
  var tz  = Session.getScriptTimeZone();

  // Read config
  var keywords      = ['bill', 'subscription', 'payment', 'rent', 'insurance', 'mortgage', 'utility', 'utilities'];
  var billCalendars = []; // empty = all calendars
  try {
    var cfgSheet = ss.getSheetByName(TABS.CONFIG);
    if (cfgSheet) {
      var cfgData = cfgSheet.getDataRange().getValues();
      for (var ci = 0; ci < cfgData.length; ci++) {
        var cfgKey = String(cfgData[ci][0]).trim();
        var cfgVal = String(cfgData[ci][1]).trim();
        if (cfgKey === 'bill_keywords' && cfgVal)
          keywords = cfgVal.split(',').map(function(k) { return k.trim().toLowerCase(); });
        if (cfgKey === 'bill_calendars' && cfgVal)
          billCalendars = cfgVal.split(',').map(function(c) { return c.trim().toLowerCase(); });
      }
    }
  } catch(e) {}

  // Date window: beginning of current month → end of current month
  var now   = new Date();
  var start = new Date(now.getFullYear(), now.getMonth(), 1);        // first day of month
  var end   = new Date(now.getFullYear(), now.getMonth() + 1, 0);    // last day of month (day 0 of next month)

  // Cross-reference Bills sheet for paid status
  var paidMap = {};
  var monC = Utilities.formatDate(new Date(), tz, 'yyyy-MM');
  var freshC = (typeof bsBillRows_ === 'function' && bsBillRows_(monC));
  if (freshC) {
    freshC.forEach(function(r) { var n = String(r[0] || '').trim().toLowerCase(); if (n) paidMap[n] = String(r[6] || '').trim() === monC; });
    try { var schC = bsReadSchedule_(); Object.keys(schC).forEach(function(k) { if (schC[k].paid === monC) paidMap[k] = true; }); } catch (eC) {}
  }
  else try {
    var bSheet = ss.getSheetByName(TABS.BILLS);
    if (bSheet && bSheet.getLastRow() >= 2) {
      var bData = bSheet.getRange(2, 1, bSheet.getLastRow() - 1,
                    Math.min(bSheet.getLastColumn(), BILL_HEADERS.length)).getValues();
      var mon2  = Utilities.formatDate(new Date(), tz, 'yyyy-MM');
      bData.forEach(function(r) {
        var name = String(r[0] || '').trim().toLowerCase();
        if (name) paidMap[name] = String(r[6] || '').trim() === mon2;
      });
    }
  } catch(e) {}

  var allCals = CalendarApp.getAllCalendars();
  var seen    = {};
  var bills   = [];

  allCals.forEach(function(cal) {
    var calName = cal.getName();
    var calId   = cal.getId(); // usually the email address for personal calendars
    // Filter to specific calendars if configured
    // Match against both display name AND calendar ID (email) so either works in Config
    if (billCalendars.length > 0 &&
        billCalendars.indexOf(calName.toLowerCase()) === -1 &&
        billCalendars.indexOf(calId.toLowerCase())   === -1) return;

    var events = cal.getEvents(start, end);
    events.forEach(function(ev) {
      if (!ev.isAllDayEvent()) return;
      var title = ev.getTitle();
      var titleLow = title.toLowerCase();
      // HomeRent.js: VERA's "Rent in" days are money coming in, not a bill; its "Rent due" days
      // read as paid from the Bill Schedule Rent line.
      if (/^✦\s*🏠 rent in\b/.test(titleLow)) return;
      // HomeUtilities.js: VERA's own payment days (cards and utilities) come from Household › Homes
      // and Finances › Cards, which the Bills list already reads, so they'd count twice here.
      if (typeof utIsOwnTitle_ === 'function' && utIsOwnTitle_(title)) return;
      var veraRentDue = /^✦\s*🏠 rent due\b/.test(titleLow);
      if (veraRentDue) { var rk = 'rent|' + titleLow + '|' + Utilities.formatDate(ev.getStartTime(), tz, 'yyyy-MM-dd'); if (seen[rk]) return; seen[rk] = true; }

      // Check if any keyword matches
      var matched = keywords.some(function(kw) { return titleLow.indexOf(kw) !== -1; });
      if (!matched) return;

      var id = ev.getId();
      if (seen[id]) return;
      seen[id] = true;

      // Parse amount from title then description
      var desc   = ev.getDescription() || '';
      var amount = parseAmountFromText_(title) || parseAmountFromText_(desc) || null;

      bills.push({
        id:          id,
        title:       title,
        date:        Utilities.formatDate(ev.getStartTime(), tz, 'yyyy-MM-dd'),
        isRecurring: ev.isRecurringEvent(),
        amount:      amount,
        notes:       desc,
        category:    inferBillCategory_(title),
        calendarName: calName,
        paid:        paidMap[title.toLowerCase()] || (veraRentDue && paidMap['rent']) || false,
      });
    });
  });

  // Sort by date
  bills.sort(function(a, b) { return a.date.localeCompare(b.date); });

  return { ok: true, bills: bills };
}

/**
 * Toggles paid status for a calendar-sourced bill.
 * Auto-creates a Bills sheet row on first toggle if no matching row exists.
 */
function webToggleCalBill_(e) {
  var p     = e.parameter || {};
  var title = (p.title || '').trim();
  if (!title) throw new Error('title is required');
  // With the tracker readable, paid is kept in Bill Schedule (a calendar title gets a row of its own).
  var monCal = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM');
  if (typeof bsBillRows_ === 'function' && bsBillRows_(monCal)) return { ok: true, row: null, paid: bsSetPaid_(title, monCal, null, 'calendar') };

  var ss        = getSpreadsheet();
  var sheet     = ss.getSheetByName(TABS.BILLS);
  if (!sheet) throw new Error('Bills tab not found');

  var tz        = Session.getScriptTimeZone();
  var currMonth = Utilities.formatDate(new Date(), tz, 'yyyy-MM');

  // Find existing sheet row by bill name (case-insensitive)
  var rowNum = -1;
  if (sheet.getLastRow() >= 2) {
    var data = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
    for (var i = 0; i < data.length; i++) {
      if (String(data[i][0]).trim().toLowerCase() === title.toLowerCase()) {
        rowNum = i + 2; break;
      }
    }
  }

  // Auto-create row if not found
  if (rowNum === -1) {
    var dueDay = '';
    if (p.dueDay) {
      dueDay = Number(p.dueDay) || '';
    } else if (p.date) {
      // Derive due day from calendar event date
      dueDay = parseInt(p.date.split('-')[2], 10) || '';
    }
    // Attempt to auto-link to a Tracker budget entry by name
    var budgetEntryAuto = '';
    try {
      var trk = bgReadTracker_();
      var trkModel = trk.grid ? budgetModel_(trk.grid) : null;
      if (trkModel && trkModel.ok) budgetEntryAuto = findTrackerBudgetEntry_(title, trkModel.bills.filter(function(b) { return /^shared$/i.test(b.forWho); }).map(function(b) { return b.name; }));
    } catch(err_) { /* non-critical, skip */ }
    var newRow = [
      title,
      p.amount ? (parseFloat(String(p.amount).replace(/,/g, '')) || '') : '',
      dueDay,
      p.frequency || (p.isRecurring === 'true' ? 'Recurring' : 'One-time'),
      (p.category || '').trim(),
      '',   // account — user can enrich later
      '',   // paid — will be set below
      (p.notes || '').trim(),
      'Expense',       // Type column
      budgetEntryAuto, // Budget Entry — auto-linked if name matches Tracker
    ];
    sheet.getRange(sheet.getLastRow() + 1, 1, 1, BILL_HEADERS.length).setValues([newRow]);
    rowNum = sheet.getLastRow();
  }

  // Toggle paid
  var cell    = sheet.getRange(rowNum, 7);
  var current = String(cell.getValue() || '').trim();
  var newVal  = (current === currMonth) ? '' : currMonth;
  cell.setValue(newVal);
  SpreadsheetApp.flush(); // ensure write is committed before caller reads it back

  return { ok: true, row: rowNum, paid: newVal !== '' };
}

// ---- Recipes (Issue #46) ---------------------------------------------------

function webGetRecipes_() {
  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.RECIPES);
  if (!sheet || sheet.getLastRow() < 2) return { ok: true, recipes: [] };
  var width = Math.max(RC_PHOTO_COL_, sheet.getLastColumn());
  var data = sheet.getRange(2, 1, sheet.getLastRow() - 1, Math.min(width, sheet.getMaxColumns())).getValues();
  // The fields after Photo, found by their header (Recipes.js RC_MORE_HEADERS_).
  var head = sheet.getRange(1, 1, 1, Math.min(width, sheet.getMaxColumns())).getValues()[0].map(function(h) { return String(h || '').trim(); });
  var col = function(r, h) { var i = head.indexOf(h); return i === -1 ? '' : String(r[i] == null ? '' : r[i]).trim(); };
  var recipes = [];
  // Last made / next planned from Meal Plan (Recipes.js). A failure there never costs the list.
  var made = {};
  try {
    var mp = getSpreadsheet().getSheetByName(TABS.MEAL_PLAN);
    if (mp) made = rcMealDates_(_readMealPlanRows_(mp), Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'));
  } catch (err) { made = {}; }
  data.forEach(function(row, idx) {
    var name = String(row[0] || '').trim();
    if (!name) return;
    recipes.push({
      row:         idx + 2,
      name:        name,
      cuisine:     String(row[1] || '').trim(),
      servings:    row[2] !== '' ? String(row[2]).trim() : null,
      prepTime:    String(row[3] || '').trim(),
      link:        String(row[4] || '').trim(),
      ingredients: String(row[5] || '').trim(),
      tags:        String(row[6] || '').trim(),
      notes:       String(row[7] || '').trim(),
      photo:       /^https:\/\//.test(String(row[8] || '')) ? String(row[8]).trim() : '',
      cookTime:    col(row, 'Cook Time'),
      totalTime:   col(row, 'Total Time'),
      directions:  col(row, 'Directions'),
      equipment:   col(row, 'Equipment'),
      nutrition:   col(row, 'Nutrition'),
      source:      col(row, 'Source'),
      lastMade:    (made[name.toLowerCase()] || {}).lastMade || '',
      nextPlanned: (made[name.toLowerCase()] || {}).nextPlanned || '',
    });
  });
  return { ok: true, recipes: recipes };
}

function webRecipeToShopping_(e) {
  var rowNum = parseInt((e.parameter && e.parameter.row) || '0', 10);
  if (isNaN(rowNum) || rowNum < 2) throw new Error('Invalid row');
  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.RECIPES);
  if (!sheet) throw new Error('Recipes tab not found');
  // The card may send its own lines, scaled to the servings chosen there.
  var raw = String((e.parameter && e.parameter.items) || '').trim() || String(sheet.getRange(rowNum, 6).getValue() || '').trim(); // Col F = Ingredients
  if (!raw) return { ok: false, error: 'No ingredients listed for this recipe.' };
  var ingredients = raw.split(';').map(function(s) { return s.trim(); }).filter(Boolean);
  return addRecipeIngredients_(ingredients);
}

function webAddRecipe_(e) {
  const p    = e.parameter || {};
  const name = (p.name || '').trim();
  if (!name) throw new Error('Recipe name is required');
  const sheet = getSpreadsheet().getSheetByName(TABS.RECIPES);
  if (!sheet) throw new Error('Recipes tab not found');
  // RECIPE_HEADERS: Name | Cuisine | Servings | Prep Time | Link | Ingredients | Tags | Notes
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, RECIPE_HEADERS.length).setValues([[
    name,
    (p.cuisine      || '').trim(),
    (p.servings     || '').trim(),
    (p.prepTime     || '').trim(),
    (p.link         || '').trim(),
    (p.ingredients  || '').trim(),
    (p.tags         || '').trim(),
    (p.notes        || '').trim(),
  ]]);
  // The photo from the link (Recipes.js); 'none' when the page has no preview image.
  var link = (p.link || '').trim();
  if (link) { rcEnsurePhotoCol_(sheet); sheet.getRange(sheet.getLastRow(), RC_PHOTO_COL_).setValue(rcFetchPhoto_(link) || 'none'); }
  return { ok: true, name: name, action: 'created' };
}

function webDeleteRecipe_(e) {
  const rowNum = parseInt((e.parameter && e.parameter.row) || '0', 10);
  if (isNaN(rowNum) || rowNum < 2) throw new Error('Invalid row: ' + rowNum);
  const sheet = getSpreadsheet().getSheetByName(TABS.RECIPES);
  if (!sheet) throw new Error('Recipes tab not found');
  sheet.deleteRow(rowNum);
  return { ok: true, row: rowNum, action: 'deleted' };
}

// ---- Meal Planner (Issue #122) ---------------------------------------------

/**
 * One or more consecutive weeks in a single call.
 *
 * The dashboard shows this week and next together — you cannot drag a dinner into a
 * week that is not on screen — and Apps Script round trips are slow enough on a phone
 * that fetching them separately is visible. `weeks` defaults to 1, so any caller
 * written against the old shape still gets exactly what it got before; `days` is kept
 * alongside `weeks` for the same reason.
 */
function webGetMealPlan_(e) {
  var p         = (e && e.parameter) || {};
  var weekStart = p.weekStart || getCurrentWeekStart_();
  var n         = Math.min(Math.max(parseInt(p.weeks, 10) || 1, 1), 8);

  var weeks = [];
  for (var i = 0; i < n; i++) {
    var ws = addWeeksToStart_(weekStart, i);
    weeks.push({ weekStart: ws, days: getMealPlanWeek_(ws) });
  }

  if (typeof mbEnrichWeeks_ === 'function') mbEnrichWeeks_(weeks);
  // Ramadan.js (#302): each Ramadan day's suhoor and iftar times; dinner is iftar.
  if (typeof rmWeekTimes_ === 'function') weeks.forEach(function(w) { try { w.ramadan = rmWeekTimes_(w.weekStart); if (Object.keys(w.ramadan).length) w.suhoorNote = rmSettings_(rmCfg_()).suhoorNote; } catch (err) { w.ramadan = {}; } });   // MealBoard.js: recipe photo, prep time, "on list 4/6"
  // This week's on hand rides along (synced from Shopping first). A failure there never
  // costs the planner: it comes back as onHandError and the dinners still show.
  var res = { ok: true, weekStart: weekStart, days: weeks[0].days, weeks: weeks };
  try { weeks[0].onHand = ohWeek_(weeks[0].weekStart); } catch (err) { res.onHandError = err.message; }
  return res;
}

function webMoveMeal_(e) {
  var p = (e && e.parameter) || {};
  var fromWeek = (p.fromWeekStart || p.weekStart || getCurrentWeekStart_()).trim();
  var toWeek   = (p.toWeekStart   || fromWeek).trim();
  var fromDay  = (p.fromDay || '').trim();
  var toDay    = (p.toDay   || '').trim();
  if (!fromDay) throw new Error('fromDay parameter required');
  if (!toDay)   throw new Error('toDay parameter required');
  var res = moveMealPlanEntry_(fromWeek, fromDay, toWeek, toDay);
  res.ok = true;
  return res;
}

function webSetMeal_(e) {
  var p         = (e && e.parameter) || {};
  var weekStart = (p.weekStart || getCurrentWeekStart_()).trim();
  var day       = (p.day || '').trim();
  if (!day) throw new Error('day parameter required');
  var id = upsertMealPlanEntry_(
    weekStart, day, p.date || '',
    p.mealName !== undefined ? p.mealName : undefined,
    p.type     !== undefined ? p.type     : undefined,
    p.status   !== undefined ? p.status   : undefined,
    p.notes    !== undefined ? p.notes    : undefined
  );
  return { ok: true, id: id, day: day, weekStart: weekStart };
}

function webUpdateMealStatus_(e) {
  var p         = (e && e.parameter) || {};
  var weekStart = (p.weekStart || getCurrentWeekStart_()).trim();
  var day       = (p.day    || '').trim();
  var status    = (p.status || '').trim();
  if (!day)    throw new Error('day parameter required');
  if (!status) throw new Error('status parameter required');
  var id = upsertMealPlanEntry_(weekStart, day, '', undefined, undefined, status, undefined);
  return { ok: true, id: id, day: day, status: status };
}

function webSuggestMeals_(e) {
  var weekStart   = ((e && e.parameter && e.parameter.weekStart) || getCurrentWeekStart_()).trim();
  var suggestions = suggestWeekMeals_(weekStart);
  var noAi = suggestions.some(function(s) { return s.noAi; });   // #260 5b: from history, not saved
  return { ok: true, weekStart: weekStart, suggestions: suggestions, noAi: noAi, saved: !noAi };
}

// ---- Favorite Takeouts (Issue #112) ----------------------------------------

function webGetTakeouts_() {
  var ss      = getSpreadsheet();
  var rSheet  = ss.getSheetByName(TABS.TAKEOUT_RESTAURANTS);
  var iSheet  = ss.getSheetByName(TABS.TAKEOUT_ITEMS);
  var restaurants = [];
  if (rSheet && rSheet.getLastRow() >= 2) {
    var rData = rSheet.getRange(2, 1, rSheet.getLastRow() - 1, Math.min(TO_R_TIMES_, rSheet.getMaxColumns())).getValues();   // + Last Ordered, Times (Takeouts.js)
    rData.forEach(function(row, idx) {
      var name = String(row[0] || '').trim();
      if (!name) return;
      restaurants.push({
        row:     idx + 2,
        name:    name,
        cuisine: String(row[1] || '').trim(),
        phone:   String(row[2] || '').trim(),
        website: String(row[3] || '').trim(),
        rating:  row[4] !== '' ? Number(row[4]) : null,
        notes:   String(row[5] || '').trim(),
        lastOrdered: toYmd_(row[TO_R_LAST_ - 1]),
        timesOrdered: parseInt(row[TO_R_TIMES_ - 1], 10) || 0,
        items:   [],
      });
    });
  }
  if (iSheet && iSheet.getLastRow() >= 2) {
    var iData = iSheet.getRange(2, 1, iSheet.getLastRow() - 1, Math.min(TO_I_TIMES_, iSheet.getMaxColumns())).getValues();   // + For, Last Ordered, Times (Takeouts.js)
    iData.forEach(function(row, idx) {
      var restName = String(row[0] || '').trim();
      var itemName = String(row[1] || '').trim();
      if (!restName || !itemName) return;
      var rest = restaurants.find(function(r) { return r.name === restName; });
      if (rest) {
        rest.items.push({
          row:         idx + 2,
          item:        itemName,
          description: String(row[2] || '').trim(),
          rating:      row[3] !== '' ? Number(row[3]) : null,
          notes:       String(row[4] || '').trim(),
          'for':       toFor_(row[TO_I_FOR_ - 1]),
          lastOrdered: toYmd_(row[TO_I_LAST_ - 1]),
          timesOrdered: parseInt(row[TO_I_TIMES_ - 1], 10) || 0,
        });
      }
    });
  }
  return { ok: true, restaurants: restaurants };
}

function webAddTakeoutRestaurant_(body) {
  var name = ((body && body.name) || '').trim();
  if (!name) throw new Error('Restaurant name is required');
  var sheet = getSpreadsheet().getSheetByName(TABS.TAKEOUT_RESTAURANTS);
  if (!sheet) throw new Error('Takeout Restaurants tab not found');
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, TAKEOUT_RESTAURANT_HEADERS.length).setValues([[
    name,
    ((body.cuisine || '')).trim(),
    ((body.phone   || '')).trim(),
    ((body.website || '')).trim(),
    body.rating ? Number(body.rating) : '',
    ((body.notes   || '')).trim(),
  ]]);
  return { ok: true, action: 'created', name: name };
}

function webDeleteTakeoutRestaurant_(body) {
  var name = ((body && body.name) || '').trim();
  if (!name) throw new Error('name is required');
  var ss     = getSpreadsheet();
  var rSheet = ss.getSheetByName(TABS.TAKEOUT_RESTAURANTS);
  if (rSheet && rSheet.getLastRow() >= 2) {
    var rData = rSheet.getRange(2, 1, rSheet.getLastRow() - 1, 1).getValues();
    for (var i = rData.length - 1; i >= 0; i--) {
      if (String(rData[i][0]).trim() === name) rSheet.deleteRow(i + 2);
    }
  }
  var iSheet = ss.getSheetByName(TABS.TAKEOUT_ITEMS);
  if (iSheet && iSheet.getLastRow() >= 2) {
    var iData = iSheet.getRange(2, 1, iSheet.getLastRow() - 1, 1).getValues();
    for (var j = iData.length - 1; j >= 0; j--) {
      if (String(iData[j][0]).trim() === name) iSheet.deleteRow(j + 2);
    }
  }
  return { ok: true, action: 'deleted', name: name };
}

function webAddTakeoutItem_(body) {
  var restaurant = ((body && body.restaurant) || '').trim();
  var item       = ((body && body.item)       || '').trim();
  if (!restaurant || !item) throw new Error('restaurant and item are required');
  var sheet = getSpreadsheet().getSheetByName(TABS.TAKEOUT_ITEMS);
  if (!sheet) throw new Error('Takeout Items tab not found');
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, TAKEOUT_ITEM_HEADERS.length).setValues([[
    restaurant,
    item,
    ((body.description || '')).trim(),
    body.rating ? Number(body.rating) : '',
    ((body.notes       || '')).trim(),
  ]]);
  var who = toFor_(body['for']);   // Takeouts.js
  if (who) { toEnsureCols_(sheet, TO_I_FOR_, ['For', 'Last Ordered', 'Times Ordered']); sheet.getRange(sheet.getLastRow(), TO_I_FOR_).setValue(who); }
  return { ok: true, action: 'created', item: item };
}

function webDeleteTakeoutItem_(body) {
  var rowNum = parseInt((body && body.row) || '0', 10);
  if (!rowNum || rowNum < 2) throw new Error('Invalid row: ' + rowNum);
  var sheet = getSpreadsheet().getSheetByName(TABS.TAKEOUT_ITEMS);
  if (!sheet) throw new Error('Takeout Items tab not found');
  sheet.deleteRow(rowNum);
  return { ok: true, action: 'deleted', row: rowNum };
}

// ---- Career Tab ------------------------------------------------------------

// The whole Career tab lives in Career.js (issue #216): GET career and
// career_pipeline, every write a POST career_* action.

// ---- Home Steward (Issue #21) ----------------------------------------------

function webGetHomesteward_() {
  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.HOME_ITEMS);
  if (!sheet || sheet.getLastRow() < 2) return { ok: true, items: [] };
  // Up to Manual (HomeSteward.js: Receipt and Manual follow Notes).
  // …and the tech columns after them (TechGear.js).
  var data  = sheet.getRange(2, 1, sheet.getLastRow() - 1, Math.min(TG_LAST_COL_, sheet.getMaxColumns())).getValues();
  var today = new Date(); today.setHours(0, 0, 0, 0);
  var tz    = Session.getScriptTimeZone();

  function fmtDate(v) {
    if (!v) return '';
    try { return Utilities.formatDate(new Date(v), tz, 'yyyy-MM-dd'); } catch (ex) { return ''; }
  }
  function daysDiff(v) {
    if (!v) return null;
    try { var d = new Date(v); return Math.round((d - today) / 86400000); } catch (ex) { return null; }
  }

  var items = [], todayIso = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  data.forEach(function(row, idx) {
    var item = String(row[0] || '').trim();
    if (!item) return;
    items.push(Object.assign({
      row:            idx + 2,
      item:           item,
      category:       String(row[1] || '').trim(),
      purchaseDate:   fmtDate(row[2]),
      warrantyExpiry: fmtDate(row[3]),
      lastService:    fmtDate(row[4]),
      nextService:    fmtDate(row[5]),
      intervalMonths: row[6] !== '' ? Number(row[6]) : null,
      notes:          String(row[7] || '').trim(),
      receipt:        String(row[8] || '').trim(),
      manual:         String(row[9] || '').trim(),
      warrantyDays:   daysDiff(row[3]),
      serviceDays:    daysDiff(row[5]),
    }, tgFields_(row, todayIso)));
  });
  return { ok: true, items: items };
}

function webRecordService_(e) {
  var rowNum = parseInt((e.parameter && e.parameter.row) || '0', 10);
  if (isNaN(rowNum) || rowNum < 2) throw new Error('Invalid row');
  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.HOME_ITEMS);
  if (!sheet) throw new Error('Home Items tab not found');

  var tz       = Session.getScriptTimeZone();
  var today    = new Date();
  var todayStr = Utilities.formatDate(today, tz, 'yyyy-MM-dd');
  sheet.getRange(rowNum, 5).setValue(todayStr); // Col E = Last Service

  var interval = Number(sheet.getRange(rowNum, 7).getValue() || 0); // Col G = Interval
  var nextStr  = '';
  var eventId  = '';
  var calNote  = '', calWarn = '';

  if (interval > 0) {
    var next = new Date(today);
    next.setMonth(next.getMonth() + interval);
    nextStr = Utilities.formatDate(next, tz, 'yyyy-MM-dd');
    sheet.getRange(rowNum, 6).setValue(nextStr); // Col F = Next Service
    var itemName = String(sheet.getRange(rowNum, 1).getValue() || 'Item');
    // The reminder goes on Joint Chaos; if it can't, the service is still recorded and the reply says so.
    try {
      var svc = veraCreateEvent_('upkeep', { title: '🔧 Service: ' + itemName, day: next, description: 'VERA scheduled service reminder for ' + itemName });   // #309
      eventId = svc.id;
      calNote = 'Reminder added to ' + svc.calendarName + ': ' + svc.title + ', ' + nextStr;
    } catch (calErr) { calWarn = calErr.message; }
  }
  // An overdue service's Task (HomeSteward.js) is done now.
  try { hsSyncTask_(String(sheet.getRange(rowNum, 1).getValue() || ''), '', true); } catch (err) { Logger.log('record service task: ' + err.message); }
  var out = { ok: true, lastService: todayStr, nextService: nextStr, calEventId: eventId,
    message: 'Service recorded for ' + todayStr + '.' + (calNote ? ' ' + calNote + '.' : '') };
  if (calWarn) out.warning = 'Service recorded, but the reminder wasn’t added: ' + calWarn;
  return out;
}

function webAddHomeItem_(e) {
  const p    = e.parameter || {};
  const item = (p.item || p.name || '').trim();
  if (!item) throw new Error('Item name is required');
  const sheet = getSpreadsheet().getSheetByName(TABS.HOME_ITEMS);
  if (!sheet) throw new Error('Home Items tab not found');
  // HOME_ITEM_HEADERS: Item | Category | Purchase Date | Warranty Expiry | Last Service | Next Service | Interval (mo) | Notes
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, HOME_ITEM_HEADERS.length).setValues([[
    item,
    (p.category       || '').trim(),
    (p.purchaseDate   || '').trim(),
    (p.warrantyExpiry || '').trim(),
    // Accepted rather than forced blank: an appliance last serviced in January
    // could otherwise only be entered as though it never had been, and its next
    // service would stay empty until a Record Service click scheduled it from
    // today instead of from the real date.
    (p.lastService    || '').trim(),
    (p.nextService    || '').trim(),
    p.intervalMonths !== undefined ? (Number(p.intervalMonths) || '') : '',
    (p.notes || '').trim(),
  ]]);
  // The receipt and manual links (HomeSteward.js), only when given, so the tab gains the columns when first used.
  if ((p.receipt || '').trim() || (p.manual || '').trim()) {
    if (!hsLinkOk_(p.receipt) || !hsLinkOk_(p.manual)) return { ok: true, item: item, action: 'created', warning: 'The links weren’t saved: a link has to start with http:// or https://' };
    hsEnsureLinkCols_(sheet);
    sheet.getRange(sheet.getLastRow(), HS_RECEIPT_COL_, 1, 2).setValues([[(p.receipt || '').trim(), (p.manual || '').trim()]]);
  }
  // A tech item's own fields (TechGear.js), only when given.
  if (tgAny_(p)) {
    var tech;
    try { tech = tgClean_(p); } catch (err) { return { ok: true, item: item, action: 'created', warning: 'The tech details weren’t saved: ' + err.message }; }
    tgWrite_(sheet, sheet.getLastRow(), tech);
  }
  return { ok: true, item: item, action: 'created' };
}

function webDeleteHomeItem_(e) {
  const p      = (e && e.parameter) ? e.parameter : {};
  const rowNum = parseInt(p.row || '0', 10);
  if (isNaN(rowNum) || rowNum < 2) throw new Error('Invalid row: ' + rowNum);
  const sheet = getSpreadsheet().getSheetByName(TABS.HOME_ITEMS);
  if (!sheet) throw new Error('Home Items tab not found');
  if (rowNum > sheet.getLastRow()) throw new Error('Row ' + rowNum + ' no longer exists');

  // Deleting by row number alone is only safe while the caller's list matches
  // the sheet. It often does not — another tab open, or a row added from chat
  // since this page loaded — and the failure is silent: the wrong item goes.
  // The caller sends the name it believes is there, and a mismatch aborts.
  const expected = (p.item || '').trim();
  const actual   = String(sheet.getRange(rowNum, 1).getValue() || '').trim();
  if (expected && expected.toLowerCase() !== actual.toLowerCase()) {
    throw new Error('Row ' + rowNum + ' holds "' + actual + '", not "' + expected +
                    '" — the list is out of date. Refresh and try again.');
  }

  sheet.deleteRow(rowNum);
  return { ok: true, row: rowNum, item: actual, action: 'deleted' };
}

// ---- Itinerary (Issue #63) --------------------------------------------------

/**
 * Whole-word keyword test for the itinerary classifier below.
 *
 * These lists were matched with indexOf, which reads a keyword anywhere
 * inside a longer word: 'inn' fired on "Dinner"/"Winner"/"Beginning",
 * 'depart' on "Department", 'bus' on "Business", 'rail' on "Trail", 'train'
 * on "Training", and 'teams' on "Teamsters". The first few silently mistyped
 * ordinary events as hotels, flights or transport; the 'teams' one was worse,
 * since a false virtual-location match drops the event entirely.
 *
 * Boundaries are explicit non-alphanumerics rather than \b so that multi-word
 * and punctuated keywords ("check-in", "car rental", "meet.google") behave.
 * A keyword with no letters at all — the plane glyph — has no meaningful word
 * boundary, so it falls back to a plain substring test.
 *
 * @param {string} text     - Already lower-cased haystack
 * @param {string} keyword  - Keyword to look for
 * @returns {boolean}
 */
function itinKeywordHit_(text, keyword) {
  if (!/[a-z]/i.test(keyword)) return text.indexOf(keyword) !== -1;
  var esc = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('(^|[^a-z0-9])' + esc + '([^a-z0-9]|$)', 'i').test(text);
}

/**
 * Decides whether a calendar event is travel-relevant for a trip itinerary.
 * @param {string} title     - Event title
 * @param {string} location  - Event location (may be empty string)
 * @param {string} tripLabel - Trip label extracted from tripKey (e.g. "Alaska Trip")
 * @returns {{ include: boolean, type: string }}
 */
function isItineraryCalendarRelevant_(title, location, tripLabel) {
  var titleLower    = (title    || '').toLowerCase();
  var locationLower = (location || '').toLowerCase();

  var AIRLINE_REGEX   = /\b(AA|UA|DL|SW|BA|EK|LH|AF|QR|AC|AS|B6|F9|WN|NK|G4)\s*\d+/;
  var FLIGHT_WORDS    = ['flight', 'flying', 'depart', 'arrive', '\u2708'];
  var TRANSPORT_WORDS = ['train', 'amtrak', 'eurostar', 'rail', 'thalys', 'bus', 'shuttle',
                         'transfer', 'car rental', 'rental car', 'lyft', 'uber', 'taxi'];
  var HOTEL_WORDS     = ['hotel', 'check-in', 'check in', 'check-out', 'check out',
                         'airbnb', 'vrbo', 'resort', 'inn', 'hostel', 'motel', 'lodge'];
  var DINING_WORDS    = ['dinner', 'lunch', 'brunch', 'breakfast', 'dining', 'restaurant',
                         'reservation', 'reservations', 'tasting', "chef's table"];
  // 'embarkation' is a whole-word match, so it does not fire inside
  // 'disembarkation' — both are listed, and both resolve to the same type.
  var CRUISE_WORDS    = ['sea day', 'embarkation', 'disembarkation', 'port day',
                         'shore excursion'];
  var VIRTUAL_LOCS    = ['zoom', 'google meet', 'teams', 'webex', 'skype',
                         'conference room', 'meet.google', 'whereby'];
  var STOP_WORDS      = { trip:1, travel:1, vacation:1, holiday:1, weekend:1, adventure:1,
                          getaway:1, visit:1, tour:1, journey:1, with:1, to:1, a:1, an:1,
                          the:1, my:1, our:1, and:1, 'in':1, at:1, for:1 };

  var i;

  // 1. Virtual/remote location → always exclude
  if (locationLower) {
    for (i = 0; i < VIRTUAL_LOCS.length; i++) {
      if (itinKeywordHit_(locationLower, VIRTUAL_LOCS[i])) return { include: false };
    }
  }

  // 2. Airline code + flight number (e.g. "AA 102", "UA123")
  if (AIRLINE_REGEX.test(title.toUpperCase())) return { include: true, type: 'flight' };

  // 3. Generic flight keywords
  for (i = 0; i < FLIGHT_WORDS.length; i++) {
    if (itinKeywordHit_(titleLower, FLIGHT_WORDS[i])) return { include: true, type: 'flight' };
  }

  // 4. Hotel / lodging keywords
  for (i = 0; i < HOTEL_WORDS.length; i++) {
    if (itinKeywordHit_(titleLower, HOTEL_WORDS[i])) return { include: true, type: 'hotel' };
  }

  // 4a. Cruise stay prefix
  if (titleLower.indexOf('cruise stay') !== -1) return { include: true, type: 'cruise' };

  // 5. Transport keywords
  for (i = 0; i < TRANSPORT_WORDS.length; i++) {
    if (itinKeywordHit_(titleLower, TRANSPORT_WORDS[i])) return { include: true, type: 'transport' };
  }

  // 5a. Dining keywords. Deliberately after hotel and transport, so "Lodge
  // reservation" stays a hotel and "Car rental reservation" stays transport —
  // but before the location check below, which is the whole point: a restaurant
  // booking often has no address to match on. Four dinners on the Caribbean
  // cruise ("Dinner: Le Bistro", "Dinner: Hasuki", …) are onboard venues with
  // an empty location, so nothing here recognised them and they were dropped.
  for (i = 0; i < DINING_WORDS.length; i++) {
    if (itinKeywordHit_(titleLower, DINING_WORDS[i])) return { include: true, type: 'dining' };
  }

  // 5b. Cruise day markers, same reasoning — a sea day or a disembarkation has
  // nowhere to be. Without this, "Ship Embarkation Day @4PM" showed up only
  // because someone happened to type "Port Miami" into it, while the matching
  // disembarkation and both sea days silently vanished.
  for (i = 0; i < CRUISE_WORDS.length; i++) {
    if (itinKeywordHit_(titleLower, CRUISE_WORDS[i])) return { include: true, type: 'cruise' };
  }

  // 6. Destination keyword extraction (words ≥3 chars not in stop list)
  var destKeywords = (tripLabel || '').toLowerCase()
    .split(/[^a-z]+/)
    .filter(function(w) { return w.length >= 3 && !STOP_WORDS[w]; });

  // 7–9. Location-based match
  if (locationLower) {
    for (i = 0; i < destKeywords.length; i++) {
      if (locationLower.indexOf(destKeywords[i]) !== -1) return { include: true, type: 'calendar' };
    }
    return { include: false }; // location present but doesn't match destination
  }

  // 9. No location, no travel keyword → exclude
  return { include: false };
}

function findItineraryRow_(id) {
  if (!id) throw new Error('Missing itinerary item ID');
  const sheet = getSpreadsheet().getSheetByName(TABS.ITINERARY);
  if (!sheet || sheet.getLastRow() < 2) throw new Error('Itinerary tab is empty');
  const ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === id) return { sheet, rowNum: i + 2 };
  }
  throw new Error('Itinerary item not found: ' + id);
}

/**
 * A flight's natural identity: airline code + number, e.g. 'UA1370'.
 *
 * The title is not an identity. The same flight reaches VERA under at least two
 * spellings — the row VERA builds ("Flight UA1370 TPA to IAD") and the event
 * Google auto-creates from the airline's email ("Flight to Washington
 * (UA 1370)") — with different locations to match. Anything keyed on the title
 * sees two unrelated events and shows both.
 *
 * Prefers metadata.flightNum, which the dashboard's add-flight form writes, and
 * falls back to reading it out of the title. The fallback regex is the one
 * FlightStatus.js already used for the same job on the same kind of title;
 * lifted here so there is one copy rather than a second that can drift.
 *
 * @returns {string} 'UA1370', or '' when this is not a flight or carries no number
 */
function flightKeyFor_(item) {
  if (!item) return '';
  if (String(item.type || '').toLowerCase() !== 'flight') return '';

  var meta = {};
  var raw  = item.metadata;
  if (raw && typeof raw === 'object') meta = raw;
  else if (raw) { try { meta = JSON.parse(String(raw)) || {}; } catch (e) { meta = {}; } }

  var num = String(meta.flightNum || '').trim().toUpperCase().replace(/\s+/g, '');
  if (num) {
    // Stored as "1370" with the airline in its own field, or already "UA1370".
    if (/^\d{1,4}$/.test(num)) {
      var air = String(meta.airline || '').trim().toUpperCase().replace(/[^A-Z]/g, '').substring(0, 2);
      return air ? air + num : '';
    }
    if (/^[A-Z]{2}\d{1,4}$/.test(num)) return num;
  }

  var fm = String(item.title || '').match(/\b([A-Z]{2})\s*(\d{1,4})\b/);
  return fm ? fm[1] + fm[2] : '';
}

/** A flight item's origin → destination ('IAD>MCO'), or '' when either end is unknown. */
function flightRouteKey_(item) {
  var meta = {};
  var raw = item && item.metadata;
  if (raw && typeof raw === 'object') meta = raw;
  else if (raw) { try { meta = JSON.parse(String(raw)) || {}; } catch (e) { meta = {}; } }
  var codes = (String(item.location || '') + ' ' + String(item.title || '')).match(/\b[A-Z]{3}\b/g) || [];
  var o = String(meta.origin || codes[0] || '').trim().toUpperCase();
  var d = String(meta.dest || (codes.length > 1 ? codes[codes.length - 1] : '') || '').trim().toUpperCase();
  return o && d && o !== d ? o + '>' + d : '';
}

function flightConfOf_(item) {
  var raw = item && item.metadata, meta = {};
  if (raw && typeof raw === 'object') meta = raw;
  else if (raw) { try { meta = JSON.parse(String(raw)) || {}; } catch (e) { meta = {}; } }
  return String(meta.confirmationNumber || meta.confirmation || '').trim().toUpperCase();
}

/**
 * Stored flight rows the calendar has since changed.
 *
 * suppressCalendarDuplicatesOfRows_ pairs a stored flight with its calendar
 * copy only by date + flight number. When the airline moves the date or
 * rebooks onto another flight, that pairing fails and BOTH used to show: the
 * stale row and the live calendar flight. The calendar is the live one (it is
 * what the airline's email updates), so here a stored flight with no exact
 * match is paired with the calendar flight that is plainly the same trip leg:
 *
 *   - the same ROUTE, and either the same confirmation number (any date in the
 *     trip read: a reschedule can move weeks), or no confirmation on either side
 *     and a date within 3 days;
 *   - with no route on either side, the same flight number within 3 days.
 *
 * A confirmation number alone is not enough: one booking usually covers the
 * outbound AND the return, and pairing on it would replace the outbound with the
 * return. Each calendar flight replaces at most one row, the nearest in date.
 *
 * Pure. calendarAll = the deduped calendar items (to see which rows matched
 * exactly); calendarLive = what remains after suppression (the candidates).
 *
 * @returns {{ stored: Array, changed: Array<{row, by, reason}> }}
 */
function reconcileChangedFlights_(storedItems, calendarAll, calendarLive) {
  var DAY = 86400000;
  var dnum = function(d) { var t = Date.parse(String(d || '') + 'T12:00:00Z'); return isNaN(t) ? null : t / DAY; };
  var exact = {};
  (calendarAll || []).forEach(function(c) { var k = flightKeyFor_(c); if (k) exact[c.date + '|' + k] = true; });
  var cands = (calendarLive || []).filter(function(c) { return String(c.type || '').toLowerCase() === 'flight'; });
  // Every acceptable (row, calendar flight) pair, then the closest dates win:
  // taking rows in sheet order let an earlier row two days off claim the
  // calendar flight before a row on the very same date was looked at.
  var pairs = [];
  (storedItems || []).forEach(function(row, ri) {
    if (String(row.type || '').toLowerCase() !== 'flight') return;
    var rk = flightKeyFor_(row);
    if (rk && exact[row.date + '|' + rk]) return;
    var route = flightRouteKey_(row), conf = flightConfOf_(row), rd = dnum(row.date);
    cands.forEach(function(c, ci) {
      var cd = dnum(c.date);
      var gap = (rd === null || cd === null) ? Infinity : Math.abs(cd - rd);
      var croute = flightRouteKey_(c), cconf = flightConfOf_(c);
      var ok = false;
      if (route && croute) {
        if (route !== croute) return;
        if (conf && cconf) ok = conf === cconf;
        else ok = gap <= 3;
      } else {
        ok = !!rk && rk === flightKeyFor_(c) && gap <= 3;
      }
      if (ok) pairs.push({ ri: ri, ci: ci, gap: gap });
    });
  });
  pairs.sort(function(x, y) { return x.gap - y.gap || x.ri - y.ri; });
  var rowTaken = {}, calTaken = {}, byRow = {};
  pairs.forEach(function(p) {
    if (rowTaken[p.ri] || calTaken[p.ci]) return;
    rowTaken[p.ri] = calTaken[p.ci] = true;
    byRow[p.ri] = p.ci;
  });
  var stored = [], changed = [];
  (storedItems || []).forEach(function(row, ri) {
    if (byRow[ri] === undefined) { stored.push(row); return; }
    var c = cands[byRow[ri]], ck = flightKeyFor_(c), rk = flightKeyFor_(row);
    var reason = c.date !== row.date ? 'date' : (ck && rk && ck !== rk ? 'flight' : 'time');
    changed.push({ row: row, reason: reason,
      by: { title: c.title, date: c.date, startTime: c.startTime || '', endTime: c.endTime || '',
            flight: ck, metadata: c.metadata || '' } });
  });
  return { stored: stored, changed: changed };
}

var FLIGHT_CHANGE_FLAG_PREFIX_ = 'FLIGHTCHG|';

/**
 * The flags for stored flights the calendar has changed, keyed by the stored
 * row's id so a flag closes itself once that row is updated or removed. Pure.
 */
function flightChangesWanted_(tripLabel, changed) {
  var wanted = {};
  var mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var day = function(d) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || '')); return m ? mon[+m[2] - 1] + ' ' + (+m[3]) : String(d || ''); };
  (changed || []).forEach(function(c) {
    if (!c || !c.row || !c.row.id) return;
    var was = (flightKeyFor_(c.row) || c.row.title) + ' ' + day(c.row.date) + (c.row.startTime ? ' ' + c.row.startTime : '');
    var now = (c.by.flight || c.by.title) + ' ' + day(c.by.date) + (c.by.startTime ? ' ' + c.by.startTime : '');
    var what = c.reason === 'date' ? 'moved to ' + day(c.by.date)
             : c.reason === 'flight' ? 'is now ' + (c.by.flight || c.by.title)
             : 'changed time to ' + (c.by.startTime || '?');
    wanted[FLIGHT_CHANGE_FLAG_PREFIX_ + c.row.id] = { urgency: 'Medium',
      flag: '✈️ ' + (flightKeyFor_(c.row) || c.row.title) + ' on ' + tripLabel + ' ' + what,
      reason: 'Your calendar has ' + now + '; the itinerary row still says ' + was +
              '. Update or remove the old row in Travel → My Itinerary.' };
  });
  return wanted;
}

/**
 * Nightly step: flags stored flights the calendar has moved or rebooked, for
 * trips starting within 30 days, so a late change surfaces even when nobody
 * opens the dashboard. Reads dates only (skipEventTz). Flags no longer wanted
 * resolve themselves.
 */
function flightChangesSyncFlags_() {
  var flags = getSpreadsheet().getSheetByName(TABS.FLAGS);
  if (!flags) return { skipped: 'no Flags tab' };
  var tz = Session.getScriptTimeZone();
  var today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var horizon = Utilities.formatDate(new Date(Date.now() + 30 * 86400000), tz, 'yyyy-MM-dd');
  var wanted = {}, trips = 0;
  (getUpcomingTravel_(readPTOConfig_()) || []).forEach(function(t) {
    if (!t || t.isExtendedFamily || !t.startDate) return;
    var end = t.endDate || t.startDate;
    if (end < today || t.startDate > horizon) return;
    trips++;
    var res = webGetItinerary_({ parameter: { tripKey: t.startDate + '|' + t.label, startDate: t.startDate, endDate: end } },
                               { skipEventTz: true });
    var w = flightChangesWanted_(t.label, (res && res.changedFlights) || []);
    Object.keys(w).forEach(function(k) { wanted[k] = w[k]; });
  });
  upsertKeyedFlags_(flags, FLIGHT_CHANGE_FLAG_PREFIX_, 'Travel', wanted, today);
  return { trips: trips, wanted: Object.keys(wanted).length };
}

/**
 * Drops calendar items that describe a flight a stored row already covers.
 *
 * Pure (arrays in, array out) so it is testable without CalendarApp or a Sheet,
 * same as dedupeItineraryCalendarItems_.
 *
 * Only flights, and only where both sides yield a flight number. There is no
 * equivalent natural key for a hotel or a dinner, and matching those on date and
 * type would risk merging two genuinely different bookings — which is a worse
 * failure than showing both.
 *
 * Dropping a duplicate must not lose a fact, so anything the calendar copy knew
 * and the row did not (origin/dest, lifted from the airline's description) is
 * carried over first. Same principle as the tentative-consensus merge below.
 *
 * @param {Array} calendarItems  already deduped among themselves
 * @param {Array} storedItems    items read from the Itinerary sheet
 * @returns {Array} the calendar items that survive
 */
function suppressCalendarDuplicatesOfRows_(calendarItems, storedItems) {
  if (!calendarItems || !calendarItems.length) return calendarItems || [];

  var byFlight = {};
  (storedItems || []).forEach(function(row) {
    var k = flightKeyFor_(row);
    if (k) byFlight[row.date + '|' + k] = row;
  });
  if (!Object.keys(byFlight).length) return calendarItems;

  return calendarItems.filter(function(it) {
    var k = flightKeyFor_(it);
    if (!k) return true;
    var row = byFlight[it.date + '|' + k];
    if (!row) return true;

    try {
      var rowMeta = JSON.parse(row.metadata || '{}') || {};
      var calMeta = JSON.parse(it.metadata  || '{}') || {};
      var gained = false;
      ['origin', 'dest'].forEach(function(f) {
        if (!rowMeta[f] && calMeta[f]) { rowMeta[f] = calMeta[f]; gained = true; }
      });
      if (gained) row.metadata = JSON.stringify(rowMeta);
    } catch (e) { /* unparseable on either side — drop the duplicate anyway */ }

    Logger.log('Itinerary: calendar copy of flight ' + k + ' on ' + it.date +
               ' suppressed — already a stored row');
    return false;
  });
}

/**
 * The same item stored under two of a trip's keys — the old one and the
 * current one — is one item. Same type, title, date and start time; the row
 * under `tripKey` (the current key) wins, else the first. Two copies under the
 * SAME key are left alone: that is a choice someone made, not a rename.
 *
 * Pure, for the tests.
 */
function dedupeStoredRowsAcrossKeys_(items, tripKey) {
  var byKey = {}, out = [];
  (items || []).forEach(function(it) {
    var k = [String(it.type || '').toLowerCase(), String(it.title || '').trim().toLowerCase(),
             String(it.date || ''), String(it.startTime || '')].join('|');
    var prev = byKey[k];
    if (!prev) { byKey[k] = { it: it, at: out.length }; out.push(it); return; }
    if (prev.it.tripKey === it.tripKey) { out.push(it); return; }   // same key: both stay
    if (it.tripKey === tripKey && prev.it.tripKey !== tripKey) {
      out[prev.at] = it; byKey[k] = { it: it, at: prev.at };
    }
  });
  return out;
}

/**
 * Collapses duplicate calendar-sourced itinerary items — the same real-world
 * event (e.g. a flight) added to more than one trusted calendar produces one
 * item per calendar upstream; this merges each such group down to one.
 *
 * A pure function (array in, array out — no CalendarApp/Sheet access) so it's
 * unit-testable on its own. Expects each item to carry two transient scoring
 * fields set by the caller: `_descLength` (length of the event's trimmed
 * description) and `_isPersonal` (true if the item came from the user's own
 * primary calendar). Both are stripped from the returned items.
 *
 * Matching: exact match on date + startTime + endTime + title (trimmed,
 * case-insensitive) — deliberately strict, so two different events that
 * happen to share a time slot are never merged.
 *
 * Winner selection within a matched group:
 *   1. Higher `_descLength` wins (richer description = more useful copy).
 *   2. Tie → the non-personal ("shared") calendar's copy wins.
 *   3. Still tied → whichever was encountered first (stable, deterministic).
 *
 * Tentative-ness is settled SEPARATELY from that, by consensus: if any copy of
 * the event is not a hold, the survivor is not a hold. Description length is a
 * measure of which copy is most useful to read, and has nothing to do with how
 * decided the plan is — so letting the winner carry its own tentative flag made
 * "is my flight confirmed" depend on which calendar happened to have the
 * wordiest description. One copy marked as a hold could outvote two that were
 * not, and the answer would flip when someone edited a description.
 *
 * @param {Array} calendarItems
 * @returns {Array} deduped items, `_descLength`/`_isPersonal` removed
 */
function dedupeItineraryCalendarItems_(calendarItems) {
  var groups = {};
  var order  = [];
  (calendarItems || []).forEach(function(it) {
    // A flight groups on its number rather than its title, because the same
    // flight arrives titled two different ways. Times are left out too: you do
    // not fly one flight number twice in a day, and ignoring them means a
    // schedule change on one copy cannot resurrect the duplicate.
    var flight = flightKeyFor_(it);
    var key = flight
      ? it.date + '|flight|' + flight
      : it.date + '|' + it.startTime + '|' + it.endTime + '|' +
        String(it.title || '').trim().toLowerCase();
    if (!groups[key]) { groups[key] = []; order.push(key); }
    groups[key].push(it);
  });

  var result = [];
  order.forEach(function(key) {
    var group = groups[key];
    var winner = group[0];
    for (var i = 1; i < group.length; i++) {
      var candidate = group[i];
      if (candidate._descLength > winner._descLength) {
        winner = candidate;
      } else if (candidate._descLength === winner._descLength &&
                 winner._isPersonal && !candidate._isPersonal) {
        winner = candidate;
      }
    }
    // Consensus on tentative-ness, independent of which copy won above.
    var anyConfirmed = group.some(function(it) {
      var m = {};
      try { m = JSON.parse(it.metadata || '{}'); } catch (e) {}
      return m.tentative !== true;
    });
    if (anyConfirmed) {
      try {
        var wm = JSON.parse(winner.metadata || '{}');
        if (wm.tentative === true) {
          delete wm.tentative;
          winner.metadata = JSON.stringify(wm);
        }
      } catch (e) { /* unparseable metadata — leave it alone */ }
    }

    delete winner._descLength;
    delete winner._isPersonal;
    result.push(winner);
  });
  return result;
}

/**
 * Returns all stored itinerary items for a trip + auto-pulled calendar events
 * within the trip date range.
 * Params: tripKey (required), startDate (YYYY-MM-DD), endDate (YYYY-MM-DD)
 */
/**
 * @param {Object} e     - request-like object carrying tripKey/startDate/endDate
 * @param {Object} [opts] - { skipEventTz: true } to skip the per-event timezone
 *   lookup (one extra Calendar API call per trusted calendar). Only the Travel
 *   tab needs it, to show a flight's departure and arrival in their own local
 *   times; callers that just read dates, types and locations should skip it.
 */
function webGetItinerary_(e, opts) {
  const p       = e.parameter || {};
  const tripKey = (p.tripKey   || '').trim();
  const start   = (p.startDate || '').trim();
  const end     = (p.endDate   || '').trim();
  const skipEventTz = !!(opts && opts.skipEventTz);
  if (!tripKey) throw new Error('tripKey is required');

  const tz    = Session.getScriptTimeZone();
  const items = [];
  var changedFlights = [];   // stored flights the calendar has moved — see reconcileChangedFlights_

  // 1. Stored itinerary items
  const sheet = getSpreadsheet().getSheetByName(TABS.ITINERARY);
  if (sheet && sheet.getLastRow() >= 2) {
    const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, ITINERARY_HEADERS.length).getValues();
    data.forEach(function(row, idx) {
      if (!String(row[0]).trim()) return;           // blank row
      if (!tripRowIs_(row[1], row[ITINERARY_HEADERS.length - 1], tripKey)) return; // different trip (its Trip ID decides when it has one, #239)
      const meta = String(row[9] || '').trim();
      // Cells that were auto-converted to Date by Sheets must be re-formatted as strings
      function fmtDate_(v) {
        if (!v && v !== 0) return '';
        return v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : String(v).trim();
      }
      function fmtTime_(v) {
        if (!v && v !== 0) return '';
        return v instanceof Date ? Utilities.formatDate(v, tz, 'HH:mm') : String(v).trim();
      }
      items.push({
        id:        String(row[0]).trim(),
        tripKey:   String(row[1]).trim(),
        type:      String(row[2]).trim() || 'manual',
        title:     String(row[3]).trim(),
        date:      fmtDate_(row[4]),
        startTime: fmtTime_(row[5]),
        endTime:   fmtTime_(row[6]),
        location:  String(row[7]).trim(),
        notes:     String(row[8]).trim(),
        metadata:  meta,
        tripId:    tripIdCellOf_(row[ITINERARY_HEADERS.length - 1]),
        source:    'manual',
        row:       idx + 2,
      });
    });
    // Rows are now read under every key the trip has gone by, so a stay that
    // was entered again after a rename (once under the old key, once under the
    // new) would show twice. Keep one: the row under the current key.
    var keptStored = dedupeStoredRowsAcrossKeys_(items, tripKey);
    items.length = 0;
    Array.prototype.push.apply(items, keptStored);
  }

  // 2. Auto-pull calendar events within trip date range (smart-filtered, read-only)
  if (start && end) {
    try {
      const startDt   = new Date(start + 'T00:00:00');
      const endDt     = new Date(end   + 'T23:59:59');
      const tripLabel = tripKey.split('|')[1] || ''; // e.g. "Alaska Trip" from "2026-05-10|Alaska Trip"

      // Build trusted calendar set: gap calendars (Joint Chaos) + personal primary calendar.
      // Extended family calendars (Vignare Family, Eraky Family, etc.) are excluded.
      var itinPtoCfg    = readPTOConfig_();
      var itinGapNames  = (itinPtoCfg.gapCalendarsRaw || '').split(',')
        .map(function(n) { return n.trim(); })
        .filter(function(n) { return n && n !== itinPtoCfg.calendarName; });
      var itinTrustedSet = {};
      itinGapNames.forEach(function(n) { itinTrustedSet[n] = true; });
      var itinUserEmail = Session.getEffectiveUser().getEmail();

      // Resolve the trusted calendars ONCE.
      //
      // This used to call CalendarApp.getAllCalendars() twice — once for the
      // timezone pass, once for the event pass — and each pass then called
      // getId() and getName() on every calendar to decide whether to keep it.
      // Across 11 calendars that is ~44 Calendar round trips spent purely on
      // deciding what to read, before a single event is fetched. Cheap enough
      // when only the Travel tab called this; not cheap at all once the
      // recommendation and packing generators started calling it too.
      var itinTrustedCals = CalendarApp.getAllCalendars().filter(function(cal) {
        return cal.getId() === itinUserEmail || !!itinTrustedSet[cal.getName()];
      });

      // Per-event timezones, so the Travel tab can render a flight's departure and
      // arrival in their own local times.
      //
      // This used to be its own copy of the loop in Calendar.js, with a catch that only
      // logged — so when the advanced service is off it threw once per trusted calendar
      // and nothing was recorded, while the identical failure in the morning scan was
      // reaching the banner. One implementation now: fetchEventTimezoneMap_ carries the
      // short-circuit and the single health record for both callers.
      //
      // Skippable: callers that just need dates, types and locations (the generators)
      // pass skipEventTz and save the whole pass.
      var eventTzMap = {};  // eventId/iCalUID → { startTz, endTz }
      if (!skipEventTz) {
        var tzByCal = fetchEventTimezoneMap_(
          itinTrustedCals.map(function(cal) { return { id: cal.getId(), name: cal.getName() }; }),
          startDt, endDt);
        // Flattened: this caller looks events up without knowing which calendar they
        // came from, and ev.getId() returns the iCalUID, which the map also keys on.
        Object.keys(tzByCal).forEach(function(calId) {
          var m = tzByCal[calId];
          Object.keys(m).forEach(function(k) { eventTzMap[k] = m[k]; });
        });
      }

      // Collected separately from `items` so the same real-world event added to
      // multiple trusted calendars (e.g. a flight on both the personal calendar
      // and "AE&VV - Our Joint Chaos") can be deduped before it ever reaches the
      // frontend — see dedupeItineraryCalendarItems_.
      var calendarItems = [];
      itinTrustedCals.forEach(function(cal) {
        try {
          cal.getEvents(startDt, endDt).forEach(function(ev) {
            const evTitle    = (ev.getTitle()    || '(No title)').trim();
            const evLocation = (ev.getLocation() || '').trim();

            // A recurring event is a standing habit, not a trip plan. The
            // nightly Walk, Change Filter, birthdays — none of them belong on
            // an itinerary, and the Walk alone would add a row to all ten days
            // of the cruise. It was only being dropped by accident, for having
            // no location; this makes it deliberate.
            if (ev.isRecurringEvent()) return;

            // Smart filter: only keep travel-relevant events
            var relevance = isItineraryCalendarRelevant_(evTitle, evLocation, tripLabel);
            if (!relevance.include) {
              // isItineraryCalendarRelevant_ only keeps an event whose title
              // carries a travel keyword, or whose location echoes a word from
              // the trip label. A genuinely planned activity satisfies neither
              // — "Stingray City & Swimming with the pigs" at "Swim With The
              // Pigs" has nothing in common with "First Anniversary Trip" — so
              // the itinerary ends up showing only flights and hotels.
              //
              // Same fallback the travel-day briefing already applies
              // (TravelDayBriefing.js:87): inside a trip's date range, any
              // event with a real, non-virtual location is worth showing.
              // Worst case is one extra row, which is deletable; the
              // alternative is silently losing a planned excursion.
              //
              // Timed events only. The excursions this rescues are things you
              // turn up to at a time; an all-day event with a location that
              // matches nothing about the trip is background awareness of
              // someone else's plans — "Eraky Family in Germany" @ Düsseldorf,
              // running Oct 15 to Nov 30, was being filed as an item on a
              // Caribbean cruise. Genuine all-day trip items announce
              // themselves in the title ("Stay: …", "Cruise Stay: …") and are
              // admitted above on their own keywords, well before this.
              if (ev.isAllDayEvent()) return;
              if (!evLocation || isVirtualMeetingLocation_(evLocation)) return;
              relevance = { include: true, type: 'calendar' };
            }

            const evStart  = ev.getStartTime();
            // Use per-event timezones: departure city TZ for start, arrival city TZ for end.
            // Falls back to script TZ if the event has no explicit timezone.
            var evTzInfo  = eventTzMap[ev.getId()] || {};
            var evStartTz = evTzInfo.startTz || tz;
            var evEndTz   = evTzInfo.endTz   || tz;
            // var, not const: a flight's are re-read below in its airports' zones.
            var evDate  = Utilities.formatDate(evStart, evStartTz, 'yyyy-MM-dd');
            var evTime  = ev.isAllDayEvent() ? '' : Utilities.formatDate(evStart, evStartTz, 'HH:mm');
            var evEnd   = ev.isAllDayEvent() ? '' : Utilities.formatDate(ev.getEndTime(), evEndTz, 'HH:mm');
            // Build metadata: always include calendarName; include startTz/endTz when available
            var evMeta = { calendarName: cal.getName() };

            // A hold is something you SAID was a hold. Google Calendar has no
            // tentative status for an event you own, so the text marker in the
            // title is the path that matters — "Tentative dinner w friends"
            // — and it is handled in annotateOptionGroups_.
            //
            // Busy/Free used to be read as a second signal here, on the theory
            // that a soft hold is usually held as "Free". That is true one way
            // round and badly false the other: plenty of CONFIRMED events are
            // Free. A booked flight marked Free so it does not block the work
            // calendar is the single most common case, and it was being drawn
            // as a hold. Free/Busy answers "should this block my availability",
            // which is not the same question as "have I decided this", and
            // guessing intent from it produced a confident wrong answer.
            //
            // An explicit "Maybe" RSVP is kept, because that one IS a statement
            // of undecidedness rather than an inference from a hygiene setting.
            // Not for transport or lodging though: nobody holds two alternative
            // flights without saying so in the title, and if they do the text
            // path catches it.
            var NEVER_INFERRED_TENTATIVE_ = ['flight', 'hotel', 'cruise', 'train'];
            if (NEVER_INFERRED_TENTATIVE_.indexOf(relevance.type) === -1) {
              try {
                var myGuest = ev.getGuestByEmail(itinUserEmail);
                if (myGuest && myGuest.getGuestStatus() === CalendarApp.GuestStatus.MAYBE) {
                  evMeta.tentative = true;
                }
              } catch (gsErr) { /* not a guest on this event */ }
            }
            if (evTzInfo.startTz) evMeta.startTz = evTzInfo.startTz;
            if (evTzInfo.endTz && evTzInfo.endTz !== evTzInfo.startTz) evMeta.endTz = evTzInfo.endTz;
            // A flight's `location` is where it LEAVES from. Nothing recorded where
            // it lands, so anything reasoning about "where are you after this" —
            // travel time to the next stop, destination inference — was reading the
            // departure airport. Airline-mail events carry a regular description
            // ("Washington IAD 8:40am (local time) - Miami MIA 11:33am (local
            // time)"), so lift the IATA pair out of it. Same shape TravelDayBriefing
            // already uses, and writing it as metadata.dest matches what manually
            // added flights store.
            if (relevance.type === 'flight') {
              var flightCodes = ((ev.getDescription() || '') + ' ' + evTitle).match(/\b[A-Z]{3}\b/g) || [];
              if (flightCodes.length >= 2 && flightCodes[0] !== flightCodes[1]) {
                evMeta.origin = flightCodes[0];
                evMeta.dest   = flightCodes[1];
              }
              // The event's zones are how it was SAVED, not where the airports
              // are. UA1369 ORD→DCA was saved with both ends in New York, so it
              // read 19:00 "at ORD" (really 18:00 Central) and the briefing told
              // you ORD and DCA share a timezone. Where an airport's own zone is
              // known it wins, and the clock times are re-read from the event's
              // real instants in it. Only on the timezone pass: the generators
              // that skip it want dates, not clocks, and no lookups.
              if (!skipEventTz && evMeta.origin && typeof airportTz_ === 'function') {
                var apStartTz = airportTz_(evMeta.origin);
                var apEndTz   = airportTz_(evMeta.dest);
                if (apStartTz) evStartTz = apStartTz;
                if (apEndTz)   evEndTz   = apEndTz;
                if (apStartTz || apEndTz) {
                  evDate = Utilities.formatDate(evStart, evStartTz, 'yyyy-MM-dd');
                  evTime = Utilities.formatDate(evStart, evStartTz, 'HH:mm');
                  evEnd  = Utilities.formatDate(ev.getEndTime(), evEndTz, 'HH:mm');
                  evMeta.startTz = evStartTz;
                  if (evEndTz !== evStartTz) evMeta.endTz = evEndTz; else delete evMeta.endTz;
                }
              }
              // Confirmation number, lifted from the description. Moved here from
              // TravelDayBriefing's own calendar pull, which this function now
              // replaces — the briefing renders metadata.confirmationNumber in
              // its Details block, and without this it would lose it for every
              // calendar-derived flight. Both consumers get it from one place.
              // "Confirmation number: ABC123" is how United writes it; the
              // old pattern stopped after "Confirmation" and kept the word
              // "number" as the code.
              var confMatch = (ev.getDescription() || '')
                .match(/conf(?:irmation)?(?:\s*(?:number|no\.?|code))?[#:\s]+([A-Z0-9]{5,8})\b/i);
              // A code has a digit or is written in capitals; a plain word
              // ("pending") is not one.
              var confCode = confMatch ? confMatch[1] : '';
              if (/\d/.test(confCode) || /^[A-Z]{5,8}$/.test(confCode)) evMeta.confirmationNumber = confCode.toUpperCase();
            }
            // For multi-day events (e.g. hotel stays spanning several nights), store the checkout
            // date in metadata so the frontend gap detector covers the full date range.
            if (ev.isAllDayEvent()) {
              var allDayEnd = new Date(ev.getEndTime());
              allDayEnd.setDate(allDayEnd.getDate() - 1); // GAS all-day end is exclusive
              var allDayEndStr = Utilities.formatDate(allDayEnd, tz, 'yyyy-MM-dd');
              if (allDayEndStr !== evDate) evMeta.checkoutDate = allDayEndStr;
            } else {
              var timedEndDate = Utilities.formatDate(ev.getEndTime(), evEndTz, 'yyyy-MM-dd');
              if (timedEndDate !== evDate) evMeta.checkoutDate = timedEndDate;
            }
            calendarItems.push({
              id:        'CAL-' + ev.getId().replace(/[^a-z0-9]/gi, '').substring(0, 16),
              tripKey:   tripKey,
              type:      relevance.type,    // 'flight' / 'hotel' / 'transport' / 'calendar'
              title:     evTitle,
              date:      evDate,
              startTime: evTime,
              endTime:   evEnd,
              allDay:    ev.isAllDayEvent(),
              location:  evLocation,
              notes:     '',
              metadata:  JSON.stringify(evMeta),
              source:    'calendar',
              row:       null,
              // Transient — used only by dedupeItineraryCalendarItems_ below,
              // stripped before the item is returned to the frontend.
              _descLength: (ev.getDescription() || '').trim().length,
              _isPersonal: cal.getId() === itinUserEmail,
            });
          });
        } catch (calErr) { /* skip inaccessible calendar */ }
      });
      // Calendar items were deduped among THEMSELVES above; nothing until now
      // asked whether a sheet row already describes the same real-world event.
      // It frequently does — VERA writes a flight row, and Google separately
      // auto-creates an event from the airline's email — and the two are titled
      // differently, so the day showed the flight twice.
      //
      // The sheet row wins: it is the copy that can be edited and deleted from
      // the dashboard, the one EmailParser enriches, and the only one with a
      // stable id. Same precedent as TravelDayBriefing.js:242, which skips a
      // calendar event already logged manually.
      var calAll  = dedupeItineraryCalendarItems_(calendarItems);
      var calLive = suppressCalendarDuplicatesOfRows_(calAll, items);
      // A stored flight the calendar has since moved or rebooked: the calendar
      // copy is live, the stored row goes to changedFlights for the dashboard
      // to offer Update / Remove. Nothing in the sheet is touched here.
      var recon = reconcileChangedFlights_(items, calAll, calLive);
      changedFlights = recon.changed;
      items.length = 0;
      items.push.apply(items, recon.stored);
      items.push.apply(items, calLive);
    } catch (calEx) {
      Logger.log('Itinerary: calendar pull failed — ' + calEx.message);
    }
  }

  // 3. Sort ascending by date + startTime (events with no time sort to start of day)
  items.sort(function(a, b) {
    const ak = a.date + '|' + (a.startTime || '00:00');
    const bk = b.date + '|' + (b.startTime || '00:00');
    return ak < bk ? -1 : ak > bk ? 1 : 0;
  });

  // 4. Recognise holds and group the ones competing for the same slot. Runs over
  // the MERGED list so a hold typed into the dashboard groups with one held on
  // the calendar, and once — every consumer then collapses with a filter rather
  // than its own copy of this logic.
  try {
    annotateOptionGroups_(items);
    applyTripDecisions_(items, tripKey, Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'));
  }
  catch (odErr) { Logger.log('Itinerary: option grouping failed — ' + odErr.message); }

  // 5. Recommend, where the facts are decisive enough to be worth saying.
  //
  // Guarded on there being an OPEN group first: this runs on every dashboard
  // load, and a geocode plus a forecast fetch for a trip with nothing left to
  // decide is two HTTP round trips spent to reach the same silence.
  try {
    var hasOpen = items.some(function(it) {
      var m = tdReadMeta_(it);
      return m.optionGroup && (!m.decisionStatus || m.decisionStatus === 'open');
    });
    if (hasOpen) {
      applyTripRecommendations_(items, {
        forecast:    tdForecastForItems_(items, tripKey, start, end),
        tripContext: tdTripContextFor_(tripKey),
      });
    }
  }
  catch (recErr) { Logger.log('Itinerary: recommendation failed — ' + recErr.message); }

  return { ok: true, tripKey: tripKey, items: items, changedFlights: changedFlights };
}

/**
 * The trip's stored context, or ''. Reads TripMeta through the same endpoint
 * the dashboard uses rather than re-reading the tab, so there is one definition
 * of where context lives.
 */
function tdTripContextFor_(tripKey) {
  try { return String(webGetTripMeta_({ parameter: { tripKey: tripKey } }).context || ''); }
  catch (e) { return ''; }
}

/**
 * Destination forecast for an itinerary, or null.
 *
 * Resolves the destination with the canonical inferTripDestination_ by adapting
 * the item objects back to the raw row shape it reads — an adapter, not a
 * second copy of the inference, which is the mistake that left two versions of
 * that function in the project in the first place.
 */
function tdForecastForItems_(items, tripKey, startDate, endDate) {
  try {
    var rows = items.map(function(it) {
      var r = [];
      r[1] = tripKey;
      r[2] = String(it.type || '');
      r[7] = String(it.location || '');
      r[9] = typeof it.metadata === 'string' ? it.metadata : JSON.stringify(it.metadata || {});
      return r;
    });
    var label = String(tripKey).split('|')[1] || '';
    var dest  = inferTripDestination_(rows, tripKey, label);
    if (!dest || !dest.value) return null;
    return tripDailyForecast_(dest.value, startDate, endDate);
  } catch (e) {
    Logger.log('tdForecastForItems_: ' + e.message);
    return null;
  }
}

/**
 * Widens a populated Trip Decisions tab to the current header set.
 * ensureSheet only writes headers into a blank sheet.
 */
function ensureTripDecisionsSchema_(sheet) {
  if (!sheet) return sheet;
  var need = TRIP_DECISION_HEADERS.length;
  if (sheet.getMaxColumns() < need) {
    sheet.insertColumnsAfter(sheet.getMaxColumns(), need - sheet.getMaxColumns());
  }
  var header = sheet.getRange(1, 1, 1, need).getValues()[0];
  for (var i = 0; i < need; i++) {
    if (String(header[i]).trim() !== TRIP_DECISION_HEADERS[i]) {
      sheet.getRange(1, 1, 1, need).setValues([TRIP_DECISION_HEADERS]);
      sheet.getRange(1, 1, 1, need).setFontWeight('bold');
      break;
    }
  }
  return sheet;
}

/** Finds the row holding this trip's resolution for a group, or -1. */
function tdFindDecisionRow_(sheet, tripKey, groupKey) {
  if (!sheet || sheet.getLastRow() < 2) return -1;
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, TRIP_DECISION_HEADERS.length).getValues();
  var keys = tripKeysFor_(tripKey);
  for (var i = 0; i < rows.length; i++) {
    if (tripRowIs_(rows[i][1], rows[i][TRIP_DECISION_HEADERS.length - 1], tripKey) &&   // #249: ID first
        String(rows[i][2] || '').trim() === groupKey) return i + 2;
  }
  return -1;
}

/**
 * The Trip Decisions tab, created on demand rather than assumed.
 *
 * createSheetTabs() is the only other place that makes this tab, and it runs
 * from setupVERA() — which nobody re-runs when a feature ships. So on every
 * sheet that existed before this feature the tab was simply absent, and the
 * first Confirm anyone pressed threw "Trip Decisions tab not found". Same trap,
 * and the same fix, as getTravelLegsSheet_ (TravelLegs.js:120).
 *
 * ensureSheet creates it with headers; ensureTripDecisionsSchema_ then widens a
 * tab that already existed from an older, shorter header set.
 */
function tdDecisionSheet_() {
  return ensureTripDecisionsSchema_(
    ensureSheet(getSpreadsheet(), TABS.TRIP_DECISIONS, TRIP_DECISION_HEADERS));
}

/** Upserts one resolution row — confirming twice updates rather than duplicates. */
function tdWriteDecision_(tripKey, groupKey, slotDate, status, chosenItemId, snoozedUntil, notes) {
  var sheet = tdDecisionSheet_();
  if (!sheet) throw new Error('Trip Decisions tab not found');
  var tz  = Session.getScriptTimeZone();
  var now = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var rowNum = tdFindDecisionRow_(sheet, tripKey, groupKey);
  var values = [
    rowNum === -1 ? 'TD-' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('-') : '') : String(sheet.getRange(rowNum, 1).getValue() || 'TD-' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('-') : '')),
    tripKey, groupKey, slotDate || '', status, chosenItemId || '', snoozedUntil || '', now,
    notes || '', (typeof tripIdCell_ === 'function' ? tripIdCell_(tripKey) : ''),
  ];
  if (rowNum === -1) sheet.appendRow(values);
  else sheet.getRange(rowNum, 1, 1, TRIP_DECISION_HEADERS.length).setValues([values]);
  return { ok: true, tripKey: tripKey, groupKey: groupKey, status: status };
}

/**
 * The dates to read a trip over when confirming a decision (#232). The calendar's
 * holds only join the itinerary when a range is given, and a confirm sent without
 * one found no decision at all ("No open decision found"). The caller's dates
 * when it sent both; else the trip's own (the Trips tab); else from the trip key's
 * start to the slot's day, so the slot itself is always inside.
 */
function tdDecideRange_(tripKey, groupKey, p) {
  p = p || {};
  var ymd = function(s) { var m = /^(\d{4}-\d{2}-\d{2})/.exec(String(s || '').trim()); return m ? m[1] : ''; };
  var s = ymd(p.startDate), e = ymd(p.endDate);
  if (s && e) return { start: s, end: e };
  try {
    var id = typeof tripIdForKey_ === 'function' ? tripIdForKey_(tripKey) : '';
    var rec = id ? readTripRegistry_().byId[id] : null;
    if (rec && rec.startDate) return { start: rec.startDate, end: rec.endDate || rec.startDate };
  } catch (err) { Logger.log('tdDecideRange_: registry — ' + err.message); }
  var start = ymd(tripKey) || ymd(groupKey), slot = ymd(groupKey) || start;
  return { start: start < slot ? start : slot, end: slot > start ? slot : start };
}

/**
 * Confirms one option. The losing holds stay on the calendar — VERA records the
 * decision, it does not tidy up someone's calendar as a side effect, which also
 * makes this trivially reversible.
 */
function webDecideTripOption_(e) {
  var p        = (e && e.parameter) ? e.parameter : {};
  var tripKey  = (p.tripKey  || '').trim();
  var groupKey = (p.groupKey || '').trim();
  var itemId   = (p.itemId   || '').trim();
  if (!tripKey || !groupKey || !itemId) throw new Error('tripKey, groupKey and itemId are required');

  // The dashboard's list can be minutes old. Confirming an option that is not
  // in that group any more would record a decision about nothing, so verify
  // against a fresh read first — the same guard webDeleteHomeItem_ carries.
  var range = tdDecideRange_(tripKey, groupKey, p);
  var itin  = webGetItinerary_({ parameter: { tripKey: tripKey, startDate: range.start, endDate: range.end } },
                               { skipEventTz: true });
  var members = (itin.items || []).filter(function(it) {
    var m = {}; try { m = JSON.parse(it.metadata || '{}'); } catch (err) {}
    return m.optionGroup === groupKey;
  });
  if (!members.length) throw new Error('No open decision found for ' + groupKey + ' — the list may be out of date. Refresh and try again.');
  var chosen = members.filter(function(it) { return String(it.id) === itemId; })[0];
  if (!chosen) {
    throw new Error('"' + itemId + '" is not one of the options for ' + groupKey +
                    ' (' + members.map(function(m) { return m.id; }).join(', ') + ')');
  }

  // Record what the weather looked like when this was chosen. That stored
  // premise is the whole weather dependency: checkTripDecisionPremises_ has
  // nothing to compare against without it, and asking the forecast tomorrow
  // what it said today is not a thing the API can answer.
  var premise = '';
  try {
    var wx = weatherVerdictFor_(tdForecastDayFor_(
      tdForecastForItems_(itin.items || [], tripKey, chosen.date, chosen.date), chosen.date));
    if (wx) {
      premise = JSON.stringify({
        wx: wx,
        asOf: Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'),
      });
    }
  } catch (wErr) { Logger.log('webDecideTripOption_: premise unavailable — ' + wErr.message); }

  // #316: the same lines before (preview, written nowhere) and after.
  var lines = tdDecideLines_(chosen, members.length, premise);
  if (p.preview) return { ok: true, preview: true, lines: lines };
  var res = tdWriteDecision_(tripKey, groupKey, chosen.date, 'Decided', itemId, '', premise);
  if (res && typeof res === 'object') res.lines = lines;
  return res;
}

/** Pure (#316): picking `chosen` out of `count` options, in words. premise: the stored weather JSON, or ''. */
function tdDecideLines_(chosen, count, premise) {
  var M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var d = String((chosen && chosen.date) || ''), p = d.split('-'), day = p.length === 3 ? M[+p[1] - 1] + ' ' + (+p[2]) : '';
  var title = String((chosen && chosen.title) || 'This option').trim(), out = [];
  out.push('“' + title + '” is the pick; the open-decision reminder for it stops');
  var wx = ''; try { wx = (JSON.parse(premise || '{}') || {}).wx || ''; } catch (e) {}
  var said = { fine: 'looks fine', wet: 'some rain', severe: 'bad weather' }[wx];
  if (said) out.push('Today’s forecast' + (day ? ' for ' + day : '') + ' (' + said + ') is kept: if it turns, VERA tells you');
  if (count > 1) out.push('The other ' + (count - 1 === 1 ? 'option isn’t' : (count - 1) + ' options aren’t') + ' removed: delete any holds you don’t need');
  out.push('Undo any time: reopen the decision');
  return out;
}

/** Quiet for N days without closing the decision. */
function webSnoozeTripDecision_(e) {
  var p        = (e && e.parameter) ? e.parameter : {};
  var tripKey  = (p.tripKey  || '').trim();
  var groupKey = (p.groupKey || '').trim();
  var days     = parseInt(p.days || '3', 10) || 3;
  if (!tripKey || !groupKey) throw new Error('tripKey and groupKey are required');
  var tz   = Session.getScriptTimeZone();
  var until = new Date();
  until.setDate(until.getDate() + days);
  var untilStr = Utilities.formatDate(until, tz, 'yyyy-MM-dd');
  var slotDate = (groupKey.split('|')[0] || '').trim();
  // Snoozing past the slot itself is meaningless — clamp to the day before.
  if (slotDate && untilStr > slotDate) untilStr = slotDate;
  return tdWriteDecision_(tripKey, groupKey, slotDate, 'Snoozed', '', untilStr);
}

/** Undo: an open decision is the absence of a row, so reopening deletes it. */
function webReopenTripDecision_(e) {
  var p        = (e && e.parameter) ? e.parameter : {};
  var tripKey  = (p.tripKey  || '').trim();
  var groupKey = (p.groupKey || '').trim();
  if (!tripKey || !groupKey) throw new Error('tripKey and groupKey are required');
  var sheet  = tdDecisionSheet_();
  var rowNum = tdFindDecisionRow_(sheet, tripKey, groupKey);
  if (rowNum === -1) return { ok: true, action: 'already open' };
  sheet.deleteRow(rowNum);
  return { ok: true, action: 'reopened', tripKey: tripKey, groupKey: groupKey };
}

function webAddItineraryItem_(e) {
  const p       = e.parameter || {};
  const tripKey = tripKeyForWrite_((p.tripKey || '').trim());   // the trip's current key
  const title   = (p.title   || '').trim();
  if (!tripKey || !title) throw new Error('tripKey and title are required');

  const sheet = getSpreadsheet().getSheetByName(TABS.ITINERARY);
  if (!sheet) throw new Error('Itinerary tab not found');

  const tz      = Session.getScriptTimeZone();
  const today   = new Date();
  const dateKey = Utilities.formatDate(today, tz, 'yyyyMMdd');
  const lastRow = sheet.getLastRow();
  let seq = 1;
  if (lastRow >= 2) {
    sheet.getRange(2, 1, lastRow - 1, 1).getValues().forEach(function(r) {
      if (String(r[0]).indexOf('ITIN-' + dateKey) === 0) seq++;
    });
  }
  const id = 'ITIN-' + dateKey + '-' + String(seq).padStart(2, '0');

  // ITINERARY_HEADERS: ID|Trip Key|Type|Title|Date|Start Time|End Time|Location|Notes|Metadata
  const newRow = sheet.getLastRow() + 1;
  // Force Date (col 5), Start Time (col 6), End Time (col 7) to Plain Text so Sheets
  // does not auto-convert date/time strings to date serial numbers (Dec 30 1899 = serial 0 bug)
  sheet.getRange(newRow, 5, 1, 3).setNumberFormat('@');
  sheet.getRange(newRow, 1, 1, ITINERARY_HEADERS.length).setValues([[
    id,
    tripKey,
    (p.type      || 'manual').trim(),
    title,
    (p.date      || '').trim(),
    (p.startTime || '').trim(),
    (p.endTime   || '').trim(),
    (p.location  || '').trim(),
    (p.notes     || '').trim(),
    (p.metadata  || '').trim(),
    (typeof tripIdCell_ === 'function' ? tripIdCell_(tripKey) : ''),
  ]]);
  return { ok: true, id: id, action: 'created' };
}

function webUpdateItineraryItem_(e) {
  const p     = e.parameter || {};
  const found = findItineraryRow_((p.id || '').trim());
  // ITINERARY_HEADERS: ID(1)|TripKey(2)|Type(3)|Title(4)|Date(5)|StartTime(6)|EndTime(7)|Location(8)|Notes(9)|Metadata(10)
  if (p.type      != null) found.sheet.getRange(found.rowNum, 3).setValue(p.type.trim());
  if (p.title     != null) found.sheet.getRange(found.rowNum, 4).setValue(p.title.trim());
  if (p.date      != null) { var dc = found.sheet.getRange(found.rowNum, 5); dc.setNumberFormat('@'); dc.setValue(p.date.trim()); }
  if (p.startTime != null) { var sc = found.sheet.getRange(found.rowNum, 6); sc.setNumberFormat('@'); sc.setValue(p.startTime.trim()); }
  if (p.endTime   != null) { var ec = found.sheet.getRange(found.rowNum, 7); ec.setNumberFormat('@'); ec.setValue(p.endTime.trim()); }
  if (p.location  != null) found.sheet.getRange(found.rowNum, 8).setValue(p.location.trim());
  if (p.notes     != null) found.sheet.getRange(found.rowNum, 9).setValue(p.notes.trim());
  if (p.metadata  != null) found.sheet.getRange(found.rowNum, 10).setValue(p.metadata.trim());
  return { ok: true, id: p.id, action: 'updated' };
}

function webDeleteItineraryItem_(e) {
  const id    = ((e.parameter && e.parameter.id) || '').trim();
  const found = findItineraryRow_(id);
  found.sheet.deleteRow(found.rowNum);
  return { ok: true, id: id, action: 'deleted' };
}

// ---- Packing + Trip Context (Issue #64) ------------------------------------

/**
 * Find a row in PackingItems by ID. Mirrors findItineraryRow_.
 */
function findPackingRow_(id) {
  if (!id) throw new Error('Missing packing item ID');
  const ss    = getSpreadsheet();
  const sheet = ss.getSheetByName(TABS.PACKING_ITEMS);
  if (!sheet || sheet.getLastRow() < 2) throw new Error('PackingItems tab is empty');
  const numRows = sheet.getLastRow() - 1;
  const ids     = sheet.getRange(2, 1, numRows, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === id) return { sheet, rowNum: i + 2 };
  }
  throw new Error('Packing item not found: ' + id);
}

/**
 * GET get_trip_meta — params: tripKey
 * Returns { ok, tripKey, context, notes }
 */
function webGetTripMeta_(e) {
  const p       = (e && e.parameter) ? e.parameter : {};
  const tripKey = (p.tripKey || '').trim();
  if (!tripKey) throw new Error('tripKey is required');

  const ss = getSpreadsheet();
  const sheet = ss.getSheetByName(TABS.TRIP_META);
  if (!sheet) return { ok: true, tripKey, context: '', notes: '', traveler: '', tripBudget: '', characteristics: '' };

  if (sheet.getLastRow() >= 2) {
    const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, TRIP_META_HEADERS.length).getValues();
    const metaIdx = tripKeyRowIndex_(data.map(function(r) { return r[0]; }), tripKey, data.map(function(r) { return r[TRIP_META_HEADERS.length - 1]; }));
    for (let i = 0; i < data.length; i++) {
      if (i === metaIdx) {
        return { ok: true, tripKey,
                 context:        String(data[i][1] || ''),
                 notes:          String(data[i][2] || ''),
                 traveler:       String(data[i][4] || ''),
                 tripBudget:     data[i][5] !== undefined ? Number(data[i][5]) || '' : '',
                 tripTravellers: data[i][6] !== undefined ? Number(data[i][6]) || 2 : 2,
                 outboundMode:   String(data[i][7] || ''),
                 returnMode:     String(data[i][8] || ''),
                 // Reads blank on a sheet seeded before this column existed, which
                 // is the correct answer: no characteristics set. ensureTripMetaColumns_
                 // adds the header on the first write rather than on every read.
                 characteristics: String(data[i][10] || ''),
                 // A Working or Business Trip, and who works on it (WorkTrips.js).
                 workKind:       tripWorkKind_(data[i][1]),
                 working:        tripWorkers_(data[i][1], data[i][4], wtStoredFor_(wtStoreRead_(), tripKey)).join(', '),
                 workingSaved:   wtStoredFor_(wtStoreRead_(), tripKey) };
      }
    }
  }
  return { ok: true, tripKey, context: '', notes: '', traveler: '', tripBudget: '', tripTravellers: 2, outboundMode: '', returnMode: '', characteristics: '', workKind: '', working: '', workingSaved: '' };
}

/**
 * GET set_trip_meta — params: tripKey, context, notes
 * Upserts TripMeta row. Returns { ok }
 */
/**
 * Ensures TripMeta has every header in TRIP_META_HEADERS, adding what is missing.
 * Characteristics arrived after the live tab was seeded, and ensureSheet() only
 * writes headers into a BLANK sheet. Same self-heal as ensureCardPerkColumns_.
 */
function ensureTripMetaColumns_(sheet) {
  // TripMeta is read and written BY POSITION (TRIP_META_HEADERS). This used to look
  // each header up by name and append any it couldn't find at the end, so a header
  // row with blank or differently spelled cells grew a second set of labels past
  // column 12 (and the budget writer then wrote into them). Now it only labels a
  // BLANK header cell in its own position, and never adds columns.
  var width  = TRIP_META_HEADERS.length;
  var header = sheet.getRange(1, 1, 1, width).getValues()[0]
                 .map(function(h) { return String(h == null ? '' : h).trim(); });
  TRIP_META_HEADERS.forEach(function(name, i) {
    if (!header[i]) { sheet.getRange(1, i + 1).setValue(name); header[i] = name; }
  });
  return header;
}

/**
 * Cleans a characteristics value to a canonical 'beach, city' string: lowercased,
 * de-duplicated, order preserved, and anything outside TRIP_CHARACTERISTICS
 * dropped.
 *
 * Unknown values are dropped rather than kept, because a characteristic nothing
 * can match is indistinguishable from a typo, and a lesson scoped to it would
 * silently fire for nothing. Accepts an array or a comma-separated string.
 */
function normaliseTripCharacteristics_(raw) {
  if (raw === null || raw === undefined) return '';
  var arr = Array.isArray(raw) ? raw : String(raw).split(',');
  var seen = {};
  var out  = [];
  arr.forEach(function(v) {
    var s = String(v || '').trim().toLowerCase();
    if (!s || seen[s]) return;
    if (TRIP_CHARACTERISTICS.indexOf(s) === -1) return;
    seen[s] = true;
    out.push(s);
  });
  return out.join(', ');
}

/**
 * Suggests characteristics for a trip from what is already written about it.
 *
 * The briefing is the best signal there is — it is literally the field for "what
 * this trip is actually for" — and it already exists on every trip that has one.
 * A briefing reading "beach week with the family" yields 'beach'.
 *
 * Deterministic keyword scan, no Claude call: explainable, free, and wrong only by
 * omission. "We're going to the shore" yields nothing, which is why the field stays
 * editable and the result is a SUGGESTION, never a write.
 *
 * The trip LABEL is deliberately not scanned. "Florida Trip" does not say beach,
 * and guessing a trip's character from its name is the move that already failed.
 *
 * @param {string} briefing      TripMeta Notes
 * @param {Object} activityTypes itinerary row types, { beach: true, ... }
 * @returns {Array} suggested characteristics, possibly empty
 */
function suggestTripCharacteristics_(briefing, activityTypes) {
  var text = ' ' + String(briefing || '').toLowerCase() + ' ';
  var found = {};

  TRIP_CHARACTERISTICS.forEach(function(trait) {
    if (text.indexOf(trait) !== -1) found[trait] = true;
  });
  // A couple of phrasings that are unambiguous and common enough to be worth
  // naming. Not a synonym dictionary — that is what the editable field is for.
  if (/\b(skiing|snowboard|slopes)\b/.test(text))      found['ski'] = true;
  if (/\b(all-inclusive|all inclusive)\b/.test(text))  found['resort'] = true;
  if (/\b(road trip|driving trip)\b/.test(text))       found['roadtrip'] = true;
  if (/\b(hiking|camping|national park)\b/.test(text)) found['outdoors'] = true;

  // Itinerary rows that already name the thing. Narrower than the briefing but
  // certain when present.
  var types = activityTypes || {};
  if (types.beach || types.snorkeling || types.diving) found['beach'] = true;
  if (types.skiing || types.snowboard)                 found['ski'] = true;
  if (types.cruise)                                    found['cruise'] = true;
  if (types.theme_park)                                found['themepark'] = true;

  return TRIP_CHARACTERISTICS.filter(function(t) { return found[t]; });
}

function webSetTripMeta_(e) {
  const p       = (e && e.parameter) ? e.parameter : {};
  const tripKey = tripKeyForWrite_((p.tripKey || '').trim());   // the trip's current key
  if (!tripKey) throw new Error('tripKey is required');
  // #316: what changing who's going would do, written nowhere.
  if (p.preview) return { ok: true, preview: true, lines: p.traveler !== undefined && typeof tdTravelerPreview_ === 'function' ? tdTravelerPreview_(tripKey, String(p.traveler || '').trim()) : [] };

  const ss    = getSpreadsheet();
  const sheet = ss.getSheetByName(TABS.TRIP_META);
  if (!sheet) throw new Error('TripMeta tab not found. Run setupVERA() to create it.');
  ensureTripMetaColumns_(sheet);
  const tz    = Session.getScriptTimeZone();
  const today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');

  if (sheet.getLastRow() >= 2) {
    const ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
    const metaIdx = tripKeyRowIndex_(ids.map(function(r) { return r[0]; }), tripKey, tripIdColumn_(sheet, TRIP_META_HEADERS.length));   // #249: ID first
    for (let i = 0; i < ids.length; i++) {
      if (i === metaIdx) {
        const rowNum = i + 2;
        // Found under an old key: the row moves to the trip's current one.
        if (String(ids[i][0]).trim() !== tripKey) sheet.getRange(rowNum, 1).setValue(tripKey);
        // Guarded the way outboundMode/returnMode below already are. These three
        // used to be written unconditionally, so a caller that sent only
        // { tripKey, notes } silently wiped the trip's context label AND its
        // traveller — which is why every dashboard save round-trips all three.
        //
        // An explicit '' still clears the field, because '' is defined. Only an
        // OMITTED field is preserved, which is the distinction a partial writer
        // like setTripBriefing_ depends on.
        if (p.context  !== undefined) sheet.getRange(rowNum, 2).setValue((p.context  || '').trim());
        if (p.notes    !== undefined) sheet.getRange(rowNum, 3).setValue((p.notes    || '').trim());
        // #316: a change of who's going says what it did (the same lines as the preview).
        var tvLines;
        if (p.traveler !== undefined) {
          var tvOld = String(sheet.getRange(rowNum, 5).getValues()[0][0] || '').trim(), tvNew = (p.traveler || '').trim();
          if (tvOld.toLowerCase() !== tvNew.toLowerCase() && typeof tdTravelerPreview_ === 'function') { try { tvLines = tdTravelerPreview_(tripKey, tvNew, tvOld); } catch (tvErr) { Logger.log('set_trip_meta lines: ' + tvErr.message); } }
          sheet.getRange(rowNum, 5).setValue(tvNew);
        }
        if (p.outboundMode !== undefined) sheet.getRange(rowNum, 8).setValue((p.outboundMode || '').trim());
        if (p.returnMode   !== undefined) sheet.getRange(rowNum, 9).setValue((p.returnMode   || '').trim());
        // Guarded like the rest: a caller sending only { tripKey, notes } must not
        // wipe the trip's characteristics, which is the exact bug this function's
        // comment above records for context and traveller.
        if (p.characteristics !== undefined) {
          sheet.getRange(rowNum, 11).setValue(normaliseTripCharacteristics_(p.characteristics));
        }
        const dc = sheet.getRange(rowNum, 4);
        dc.setNumberFormat('@');
        dc.setValue(today);
        return tvLines ? { ok: true, lines: tvLines } : { ok: true };
      }
    }
  }

  // Append new row
  const newRow = sheet.getLastRow() + 1;
  const dateCell = sheet.getRange(newRow, 4);
  dateCell.setNumberFormat('@');
  sheet.getRange(newRow, 1, 1, TRIP_META_HEADERS.length).setValues([[
    tripKey,
    (p.context      || '').trim(),
    (p.notes        || '').trim(),
    today,
    (p.traveler     || '').trim(),
    '',   // Trip Budget — set via set_trip_budget_settings
    2,    // Trip Travellers default
    (p.outboundMode || '').trim(),
    (p.returnMode   || '').trim(),
    '',   // Luggage JSON
    // Must stay in step with TRIP_META_HEADERS.length, which this setValues call
    // sizes itself from — a short row throws on dimension mismatch rather than
    // writing a blank cell.
    (p.characteristics || '').trim(),
    (typeof tripIdCell_ === 'function' ? tripIdCell_(tripKey) : ''),   // Trip ID (#239)
  ]]);
  var tvFirst = (p.traveler || '').trim(), firstLines;   // #316: none set before counts as both
  if (tvFirst && typeof tdTravelerPreview_ === 'function') { try { firstLines = tdTravelerPreview_(tripKey, tvFirst, ''); } catch (tvErr) { Logger.log('set_trip_meta lines: ' + tvErr.message); } }
  return firstLines && firstLines.length ? { ok: true, lines: firstLines } : { ok: true };
}

/**
 * Writes ONLY the trip briefing (TripMeta column 3, stored as "Notes").
 *
 * THE COLUMN IS CALLED NOTES, THE FEATURE IS CALLED THE BRIEFING. The sheet
 * column and the wire field keep their original name because set_trip_meta's
 * contract and both dashboards already speak it; renaming would be churn for no
 * behaviour. Everywhere a person reads it — the UI, the prompts — it is the
 * trip briefing: free text saying what the trip is actually for.
 *
 * Deliberately not routed through webSetTripMeta_. Even with that function's
 * fields now guarded, a partial writer that touches one cell is the honest tool
 * for a one-field update, and it cannot be broken by a future change there.
 *
 * @param {string} tripKey
 * @param {string} text
 */
function setTripBriefing_(tripKey, text) {
  var key = tripKeyForWrite_(String(tripKey || '').trim());   // the trip's current key
  if (!key) throw new Error('tripKey is required');

  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.TRIP_META);
  if (!sheet) throw new Error('TripMeta tab not found. Run setupVERA() to create it.');

  var briefing = String(text == null ? '' : text).trim();
  var tz       = Session.getScriptTimeZone();
  var today    = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');

  if (sheet.getLastRow() >= 2) {
    var ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
    var metaIdx = tripKeyRowIndex_(ids.map(function(r) { return r[0]; }), key, tripIdColumn_(sheet, TRIP_META_HEADERS.length));   // #249: ID first
    for (var i = 0; i < ids.length; i++) {
      if (i !== metaIdx) continue;
      var rowNum = i + 2;
      if (String(ids[i][0]).trim() !== key) sheet.getRange(rowNum, 1).setValue(key);
      sheet.getRange(rowNum, 3).setValue(briefing);
      var dc = sheet.getRange(rowNum, 4);
      dc.setNumberFormat('@');
      dc.setValue(today);
      return { ok: true, tripKey: key, briefing: briefing, action: 'updated' };
    }
  }

  // No row yet — create one carrying only the briefing, leaving every other
  // field at its default rather than inventing a label or a traveller.
  var newRow   = sheet.getLastRow() + 1;
  var dateCell = sheet.getRange(newRow, 4);
  dateCell.setNumberFormat('@');
  sheet.getRange(newRow, 1, 1, TRIP_META_HEADERS.length).setValues([[
    // Width must track TRIP_META_HEADERS.length, which the getRange above sizes
    // from — then Characteristics and the Trip ID (#239); a short row throws.
    key, '', briefing, today, '', '', 2, '', '', '', '', (typeof tripIdCell_ === 'function' ? tripIdCell_(key) : ''),
  ]]);
  return { ok: true, tripKey: key, briefing: briefing, action: 'created' };
}

/** GET set_trip_briefing — params: tripKey, briefing */
function webSetTripBriefing_(e) {
  var p = (e && e.parameter) ? e.parameter : (e || {});
  return setTripBriefing_(p.tripKey, p.briefing);
}

/**
 * Reads one trip's briefing. Server-side callers (the emails) have no `e`, so
 * they synthesise the parameter shape webGetTripMeta_ expects — the same thing
 * webGeneratePacking_ already does.
 */
function tripBriefingFor_(tripKey) {
  try {
    return String((webGetTripMeta_({ parameter: { tripKey: tripKey } }) || {}).notes || '').trim();
  } catch (e) {
    Logger.log('tripBriefingFor_: ' + e.message);
    return '';
  }
}

/**
 * GET get_packing — params: tripKey
 * Returns { ok, tripKey, items: [...], meta: { context, notes } }
 */
function webGetPacking_(e) {
  const p       = (e && e.parameter) ? e.parameter : {};
  const tripKey = (p.tripKey || '').trim();
  if (!tripKey) throw new Error('tripKey is required');

  const ss = getSpreadsheet();
  const sheet = ss.getSheetByName(TABS.PACKING_ITEMS);
  if (!sheet) return { ok: true, items: [] };

  const items = [];
  if (sheet.getLastRow() >= 2) {
    const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, PACKING_ITEM_HEADERS.length).getValues();
    data.forEach(function(row) {
      if (!tripRowIs_(row[1], row[PACKING_ITEM_HEADERS.length - 1], tripKey)) return;
      items.push({
        id:        String(row[0]).trim(),
        tripKey:   String(row[1]).trim(),
        person:    String(row[2]).trim(),
        category:  String(row[3]).trim(),
        item:      String(row[4]).trim(),
        checked:   String(row[5]).toUpperCase() === 'TRUE',
        source:    String(row[6]).trim() || 'manual',
        addedDate: String(row[7]).trim(),
        // #234: three-step ticks, quantities and their reasons, who ticked.
        status:    typeof pkStatusOf_ === 'function' ? pkStatusOf_(row[8], row[5]) : (String(row[5]).toUpperCase() === 'TRUE' ? 'bag' : 'ready'),
        qty:       Number(row[9]) > 0 ? Number(row[9]) : '',
        why:       String(row[10] || '').trim(),
        by:        String(row[11] || '').trim(),
        at:        String(row[12] || '').trim(),
      });
    });
  }

  // Sort: ahmed → victoria → shared, then category, then item
  const personOrder = { ahmed: 0, victoria: 1, shared: 2 };
  items.sort(function(a, b) {
    const pa = personOrder[a.person] !== undefined ? personOrder[a.person] : 99;
    const pb = personOrder[b.person] !== undefined ? personOrder[b.person] : 99;
    if (pa !== pb) return pa - pb;
    if (a.category < b.category) return -1;
    if (a.category > b.category) return  1;
    if (a.item < b.item) return -1;
    if (a.item > b.item) return  1;
    return 0;
  });

  // Also fetch trip meta (context, notes, traveler, travel modes, budget)
  let meta = { context: '', notes: '', traveler: '', outboundMode: '', returnMode: '', characteristics: '' };
  try {
    const metaResult = webGetTripMeta_(e);
    meta = {
      context:        metaResult.context        || '',
      notes:          metaResult.notes          || '',
      traveler:       metaResult.traveler       || '',
      tripBudget:     metaResult.tripBudget      !== undefined ? metaResult.tripBudget      : '',
      tripTravellers: metaResult.tripTravellers !== undefined ? metaResult.tripTravellers : 2,
      outboundMode:   metaResult.outboundMode   || '',
      returnMode:     metaResult.returnMode     || '',
      // The dashboard rebuilds its copy of the trip's details from this. Leaving
      // the characteristics out showed every trip as "not set" — and a chip tapped
      // from that empty view saved only itself, erasing what was there.
      characteristics: metaResult.characteristics || '',
    };
  } catch(err) { /* graceful */ }

  return { ok: true, tripKey, items, meta };
}

/**
 * GET add_packing_item — params: tripKey, person, category, item
 * Returns { ok, id }
 */
function webAddPackingItem_(e) {
  const p        = (e && e.parameter) ? e.parameter : {};
  const tripKey  = (p.tripKey  || '').trim();
  const person   = (p.person   || '').trim();
  const category = (p.category || '').trim();
  const item     = (p.item     || '').trim();
  if (!tripKey || !person || !category || !item) {
    throw new Error('tripKey, person, category and item are required');
  }

  const ss = getSpreadsheet();
  const sheet = ss.getSheetByName(TABS.PACKING_ITEMS);
  if (!sheet) throw new Error('PackingItems tab not found. Run setupVERA() to create it.');
  const tz    = Session.getScriptTimeZone();

  // Generate ID: PACK-YYYYMMDD-NN
  const dateKey = Utilities.formatDate(new Date(), tz, 'yyyyMMdd');
  let seq = 1;
  if (sheet.getLastRow() >= 2) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues().forEach(function(r) {
      if (String(r[0]).indexOf('PACK-' + dateKey) === 0) seq++;
    });
  }
  const id = 'PACK-' + dateKey + '-' + String(seq).padStart(2, '0');

  const newRow    = sheet.getLastRow() + 1;
  const addedDate = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');

  // Prevent Sheets auto-converting Checked and Added Date columns
  sheet.getRange(newRow, 6).setNumberFormat('@');
  sheet.getRange(newRow, 8).setNumberFormat('@');
  sheet.getRange(newRow, 1, 1, PACKING_ITEM_HEADERS.length).setValues([[
    id, tripKey, person, category, item, 'FALSE', 'manual', addedDate, 'ready', '', '', '', '', (typeof tripIdCell_ === 'function' ? tripIdCell_(tripKey) : ''),
  ]]);

  return { ok: true, id };
}

/**
 * GET update_packing_item — params: id, checked?, item?, category?
 * Returns { ok, id }
 */
function webUpdatePackingItem_(e) {
  const p     = (e && e.parameter) ? e.parameter : {};
  const id    = (p.id || '').trim();
  const found = findPackingRow_(id);

  if (p.checked != null) {
    const val   = (p.checked === 'true' || p.checked === 'TRUE') ? 'TRUE' : 'FALSE';
    const cell  = found.sheet.getRange(found.rowNum, 6);
    cell.setNumberFormat('@');
    cell.setValue(val);
    // #234: the three-step Status follows the old tick (in the bag, or back to ready).
    found.sheet.getRange(found.rowNum, 9).setValue(val === 'TRUE' ? 'bag' : 'ready');
  }
  if (p.item     != null) found.sheet.getRange(found.rowNum, 5).setValue(p.item.trim());
  if (p.category != null) found.sheet.getRange(found.rowNum, 4).setValue(p.category.trim());

  return { ok: true, id };
}

/**
 * GET delete_packing_item — params: id
 * Returns { ok, id }
 */
function webDeletePackingItem_(e) {
  const p     = (e && e.parameter) ? e.parameter : {};
  const id    = (p.id || '').trim();
  const found = findPackingRow_(id);
  found.sheet.deleteRow(found.rowNum);
  return { ok: true, id };
}

/**
 * Geocode a destination string via Open-Meteo geocoding API.
 * Returns { lat, lon, name } or null on failure.
 */
/**
 * What Open-Meteo's geocoder can actually find, in the order worth trying.
 *
 * It matches place NAMES and postal codes; a street address finds nothing. The hotel
 * on the November cruise is stored as
 *   "Kimpton Surfcomber Hotel\n1717 Collins Ave, Miami Beach, FL  33139, United States"
 * and that one miss cost the trip its weather AND its hemisphere, both of which need
 * the latitude this returns. So the string is broken into what can be found:
 *
 *   1. a US "City, ST 12345" address → the city, restricted to the US; then the ZIP
 *   2. "Port of Miami" → Miami;  "Miami MIA" (city + airport code) → Miami
 *   3. "75001 Paris" style parts → Paris — but not "1717 Collins Ave", where the
 *      number is a street number: a part with a street word is never a postal city
 *   4. the whole string, as it always was
 *   5. any remaining part without digits (no street lines), right to left — skipping,
 *      in a 3+ part address, the first (a business name) and the last (the country)
 *   6. each "Saint X" also as "St. X" / "St X", and the reverse, right after it
 *
 * @returns {Array<{name: string, countryCode: string}>}
 */
function geocodeCandidates_(raw) {
  var s = String(raw == null ? '' : raw).replace(/\s*\n\s*/g, ', ').replace(/\s{2,}/g, ' ').trim();
  var out = [], seen = {};
  function add(name, cc) {
    var n = String(name || '').replace(/^[\s,]+|[\s,]+$/g, '');
    if (n.length < 2) return;
    var k = n.toLowerCase() + '|' + (cc || '');
    if (seen[k]) return;
    seen[k] = true;
    out.push({ name: n, countryCode: cc || '' });
  }
  if (!s) return out;
  var parts = s.split(',').map(function(p) { return p.trim(); }).filter(Boolean);

  for (var i = 1; i < parts.length; i++) {
    var us = /^([A-Z]{2})\s+(\d{5})(?:-\d{4})?$/.exec(parts[i]);
    if (us) { add(parts[i - 1], 'US'); add(us[2], 'US'); }
    // "Chicago, IL" / "Paris, FR": a bare two-letter code marks the part before it as
    // the place. The code itself is never searched — two letters is an exact-match
    // query, and "IL" finds nothing useful.
    else if (/^[A-Z]{2}$/.test(parts[i])) add(parts[i - 1]);
  }
  var port = /^port of\s+(.+)$/i.exec(s);
  if (port) add(port[1]);
  var airport = /^(.+?)\s+([A-Z]{3})$/.exec(s);
  if (airport && parts.length === 1) add(airport[1]);
  var STREET = /\b(ave|avenue|st|street|rd|road|blvd|boulevard|dr|drive|ln|lane|way|ct|court|pl|place|hwy|highway|pkwy|parkway|rue|via|calle|strasse|str)\b\.?/i;
  // A LEADING "St" is a saint, not a street: "St Thomas" is a place, "1717 Collins
  // Ave" is not. The street words that matter come after the name.
  function isStreet(p) { return STREET.test(String(p).replace(/^(st\.?|saint)\s+/i, '')); }
  parts.forEach(function(p) {
    var pc = /^(\d{4,6})\s+([^\d]+)$/.exec(p);
    if (pc && !isStreet(pc[2])) add(pc[2]);
  });
  add(s);
  var lo = parts.length >= 3 ? 1 : 0, hi = parts.length >= 3 ? parts.length - 2 : parts.length - 1;
  for (var j = hi; j >= lo; j--) {
    if (!/\d/.test(parts[j]) && !isStreet(parts[j]) && !/^[A-Z]{2}$/.test(parts[j])) add(parts[j]);
  }
  // Saint <-> St: the geocoder knows a place by one spelling only. The cruise's
  // "Saint Thomas" found nothing; it's listed as "St. Thomas". Each spelling goes in
  // right after the one it came from, so the order of preference holds.
  var spelled = [];
  out.forEach(function(c) {
    spelled.push(c);
    var m = /^(saint|st\.?)\s+(.+)$/i.exec(c.name);
    if (!m) return;
    var rest = m[2];
    (/^saint$/i.test(m[1]) ? ['St. ' + rest, 'St ' + rest] : ['Saint ' + rest, 'St. ' + rest, 'St ' + rest])
      .forEach(function(n) {
        var k = n.toLowerCase() + '|' + c.countryCode;
        if (seen[k]) return;
        seen[k] = true;
        spelled.push({ name: n, countryCode: c.countryCode });
      });
  });
  return spelled;
}

/**
 * Of several geocoder matches, the one the surrounding words point at. "Saint Thomas"
 * alone is St. Thomas, Ontario as readily as the Virgin Islands; an event titled
 * "St Thomas, US Virgin Islands" says which. With no hint, or no match to it, the
 * geocoder's own order (by population) stands — exactly the old behaviour.
 */
function geoPickResult_(results, hint) {
  if (!results || !results.length) return null;
  // Periods go first, so "U.S. Virgin Islands" and "US Virgin Islands" read alike.
  var h = ' ' + String(hint || '').toLowerCase().replace(/\./g, '').replace(/[^a-z0-9]+/g, ' ') + ' ';
  if (h.trim() === '') return results[0];
  var best = results[0], bestScore = 0;
  results.forEach(function(r) {
    var score = 0;
    [r.country, r.admin1].forEach(function(w, i) {
      var t = String(w || '').toLowerCase().replace(/\./g, '').replace(/[^a-z0-9]+/g, ' ').trim();
      if (t && h.indexOf(' ' + t + ' ') !== -1) score += i === 0 ? 2 : 1;
    });
    if (score > bestScore) { best = r; bestScore = score; }
  });
  return best;
}

function geocodePackingDestination_(destination, hint) {
  // A name only: an object here (inferTripDestination_'s {value, source}) once came
  // from a caller with the wrong contract, and would now be searched as "[object Object]".
  if (!destination || typeof destination !== 'string') return null;
  // Cache geocoding results for 6 hours — coordinates don't change. The hint is part
  // of the key: the same name can rightly resolve differently with different context.
  // geocode2_: results cached under the old key include "ORD" → Ord, Nebraska.
  // An airport code gets its own key: the key is lower-cased, and "ORD" (Chicago)
  // must not share an entry with "ord".
  var isAirportCode = /^[A-Z]{3}$/.test(String(destination).trim());
  var cacheKey = (isAirportCode ? 'geocode2_iata_' : 'geocode2_') + (destination + (hint ? '|' + hint : '')).toLowerCase().replace(/[^a-z0-9]/g, '_').replace(/_+/g, '_');
  try {
    var cached = CacheService.getScriptCache().get(cacheKey);
    if (cached) {
      try { return JSON.parse(cached); } catch(e_) {}
    }
  } catch(e_) {}
  try {
    var cands = geocodeCandidates_(destination);
    // A bare airport code is not a place name: a flight's destination is stored as
    // "ORD", and Open-Meteo matched the town of Ord, Nebraska — weather and all.
    // Resolve it to its city first (as webGetDestWeather_ and travelAirportGeo_ do),
    // and never search the code itself.
    if (isAirportCode) {
      var iataCity = typeof resolveIataToCity_ === 'function' ? resolveIataToCity_(String(destination).trim()) : null;
      if (!iataCity) return null;
      cands = geocodeCandidates_(iataCity);
    }
    for (var c = 0; c < cands.length; c++) {
      const url = 'https://geocoding-api.open-meteo.com/v1/search?name=' +
                  encodeURIComponent(cands[c].name) + '&count=' + (hint ? 5 : 1) + '&language=en&format=json' +
                  (cands[c].countryCode ? '&countryCode=' + cands[c].countryCode : '');
      const resp = fetchTracked_('open-meteo', url, { muteHttpExceptions: true });
      const data = JSON.parse(resp.getContentText());
      const r = geoPickResult_(data.results, hint);
      if (!r) continue;
      // timezone comes back on every Open-Meteo geocoding result and used to be
      // discarded here. It is an IANA name, which is exactly what the travel-day
      // briefing needs to state a real timezone offset instead of asking a model
      // to guess one — and it costs nothing, since this response is already
      // fetched and already cached for six hours.
      var result = { lat: r.latitude, lon: r.longitude, name: r.name, timezone: r.timezone || '',
                     admin1: r.admin1 || '', country: r.country || '', countryCode: r.country_code || '',
                     matched: cands[c].name };
      try { CacheService.getScriptCache().put(cacheKey, JSON.stringify(result), 21600); } catch(e_) {}
      return result;
    }
    return null;
  } catch(err) {
    Logger.log('Packing geocode error: ' + err.message);
    return null;
  }
}

/**
 * Fetch weather summary for packing. Uses Open-Meteo forecast (≤14 days)
 * or prior-year archive (>14 days). Returns plain-English string or ''.
 *
 * Kept as a thin wrapper so the pre-trip briefings, which only want the text, are
 * unchanged. The packing and Discover generators call getPackingWeatherDetail_
 * instead, because they have to SAY what the weather was based on — or why there
 * was none.
 */
function getPackingWeather_(destination, startDate, endDate) {
  return getPackingWeatherDetail_(destination, startDate, endDate).summary;
}

/**
 * The weather for a trip, and what it rests on.
 *
 *   summary  plain-English text for the prompt, or ''
 *   mode     'forecast' (trip within 14 days) | 'last_year' (the same dates a year
 *            earlier — NOT a seasonal average, whatever older text called it) | ''
 *   reason   why there is no weather, when there isn't: said, never silent
 *   lat      the destination's latitude, which is what tells VERA the hemisphere
 *
 * The "no trip dates" check is new and deliberate. dashboard-lite sent no end date
 * for as long as it has generated packing lists; the request then went out with
 * end_date= and failed at the weather service, which read exactly like an outage.
 */
// preGeo: an already-resolved place (tripPlaces_ geocodes each cruise stop with its
// event's own words as a hint). Re-geocoding the bare name here could land elsewhere.
function getPackingWeatherDetail_(destination, startDate, endDate, preGeo) {
  var out = { summary: '', mode: '', reason: '', lat: null };
  if (!destination) { out.reason = 'no destination to look up'; return out; }
  if (!startDate || !endDate) { out.reason = 'no trip dates (' + (startDate ? 'end date' : 'start date') + ' missing)'; return out; }
  // Cache weather results for 6 hours (CacheService maximum TTL).
  // Prevents redundant fetches when nightlyRun and the dashboard request
  // weather for the same trip within the same timeframe.
  // weatherd2_: the old key holds weather fetched for Ord, Nebraska under "ORD".
  var wCacheKey = 'weatherd2_' + (destination + '_' + startDate + '_' + endDate)
    .toLowerCase().replace(/[^a-z0-9]/g, '_').replace(/_+/g, '_');
  try {
    var wCached = CacheService.getScriptCache().get(wCacheKey);
    if (wCached) return JSON.parse(wCached);
  } catch(e_) {}
  try {
    const geo = preGeo || geocodePackingDestination_(destination);
    if (!geo) { out.reason = 'couldn’t find "' + destination + '" on the map'; return out; }
    const lat = geo.lat, lon = geo.lon;
    out.lat = lat;

    const today      = new Date();
    const tripStart  = new Date(startDate + 'T00:00:00');
    const daysUntil  = Math.floor((tripStart - today) / 86400000);
    const useForecast = daysUntil <= 14;

    let weatherUrl;
    let isArchive = false;
    if (useForecast) {
      weatherUrl =
        'https://api.open-meteo.com/v1/forecast' +
        '?latitude=' + lat + '&longitude=' + lon +
        '&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code' +
        '&start_date=' + startDate + '&end_date=' + endDate +
        '&timezone=auto&temperature_unit=fahrenheit';
    } else {
      isArchive = true;
      const yearOffset = parseInt(startDate.substring(0, 4), 10) - 1;
      const prevStart  = yearOffset + startDate.substring(4);
      const prevEnd    = yearOffset + endDate.substring(4);
      weatherUrl =
        'https://archive-api.open-meteo.com/v1/archive' +
        '?latitude=' + lat + '&longitude=' + lon +
        '&start_date=' + prevStart + '&end_date=' + prevEnd +
        '&daily=temperature_2m_max,temperature_2m_min,precipitation_sum' +
        '&temperature_unit=fahrenheit';
    }

    // Issue #138: this previously parsed the body without checking the status
    // code, so an error page would throw inside JSON.parse. fetchWithHealth_
    // returns null on any non-200 and records the reason.
    const wResp = fetchWithHealth_('open-meteo', weatherUrl);
    if (!wResp) { out.reason = 'the weather service didn’t answer'; return out; }
    const wData = JSON.parse(wResp.getContentText());
    if (!wData.daily) { out.reason = 'no weather data for these dates'; return out; }

    const maxTemps  = wData.daily.temperature_2m_max  || [];
    const minTemps  = wData.daily.temperature_2m_min  || [];
    const rainSums  = wData.daily.precipitation_sum   || [];
    if (maxTemps.length === 0) { out.reason = 'no weather data for these dates'; return out; }

    const maxTemp  = Math.round(Math.max.apply(null, maxTemps.filter(function(x) { return x != null; })));
    const minTemp  = Math.round(Math.min.apply(null, minTemps.filter(function(x) { return x != null; })));
    const rainDays = rainSums.filter(function(x) { return x != null && x > 1; }).length;
    const tripDays = rainSums.length || 1;
    const rainFrac = rainDays / tripDays;

    let rainDesc;
    if (rainFrac >= 0.5)      rainDesc = 'frequent rain';
    else if (rainFrac >= 0.3) rainDesc = 'some rain';
    else if (rainFrac > 0)    rainDesc = 'minimal rain';
    else                      rainDesc = 'dry';

    let tempNote;
    if (maxTemp > 85)       tempNote = 'Hot — pack light breathable clothing.';
    else if (maxTemp > 70)  tempNote = 'Warm — light layers recommended.';
    else if (minTemp < 40)  tempNote = 'Cold — pack warm layers and a coat.';
    else                    tempNote = 'Mild — a light jacket should suffice.';

    // Not a seasonal average: it is ONE year's actual weather on these dates, and
    // saying so lets Claude (and you) weigh it as a single sample rather than a norm.
    let summary = (isArchive ? '(Last year\u2019s weather on these dates) ' : '') +
                  'Expected: ' + minTemp + '\u2013' + maxTemp + '\u00b0F, ' + rainDesc + '. ' + tempNote;
    Logger.log('Packing weather for ' + destination + ': ' + summary);
    out.summary = summary;
    out.mode    = isArchive ? 'last_year' : 'forecast';
    try { CacheService.getScriptCache().put(wCacheKey, JSON.stringify(out), 21600); } catch(e_) {}
    return out;
  } catch(err) {
    Logger.log('getPackingWeather_ error: ' + err.message);
    out.reason = 'weather lookup failed: ' + err.message;
    return out;
  }
}

/**
 * Build the Claude prompt for packing list generation.
 */
function buildPackingPrompt_(tripLabel, startDate, endDate, durationNights,
                              context, traveler, destination, season,
                              itinerarySummary, weatherSummary,
                              activityTypes, dressCodes, freeDays, briefing,
                              lessonsBlock, traits) {
  var travelersLine = traveler
    ? 'Travelers: ' + traveler
    : 'Travelers: Ahmed and Victoria';
  var contextLine = 'Trip Context: ' + (context || 'General travel');
  // Blank means no line at all, not an empty one. A label says the category; the
  // briefing says things no category can — a new baby in the house implies a
  // gift and something decent for photographs.
  var briefingLine = briefing ? 'What this trip is actually for: ' + briefing : '';
  var weatherLine = weatherSummary
    ? 'Weather: ' + weatherSummary
    : 'Weather: Unknown \u2014 pack for general conditions';
  var destLine  = destination
    ? 'Destination: ' + destination + (season ? ' (' + season + ')' : '')
    : '';
  var datesLine = 'Dates: ' + startDate + ' to ' + endDate +
                  ' (' + durationNights + ' nights' + (season ? ', ' + season : '') + ')';

  // Activity-specific hints — only emit lines relevant to this trip.
  //
  // These used to read activityTypes alone, which is built from itinerary row
  // TYPES. That is why a Florida beach trip got no beach guidance: no row was
  // typed 'beach', so the hint never fired, and the list came back without a hat
  // or a water bottle. A trip marked with the characteristic now says so directly,
  // whatever its itinerary happens to contain.
  var tripTraits = {};
  (Array.isArray(traits) ? traits : String(traits || '').split(','))
    .forEach(function(t) {
      var k = String(t || '').trim().toLowerCase();
      if (k) tripTraits[k] = true;
    });
  function isTrip(trait) { return !!tripTraits[trait]; }

  var hints = [];
  if (isTrip('beach') || activityTypes.beach || activityTypes.snorkeling || activityTypes.diving || activityTypes.swimming) {
    // Hat and refillable water bottle added after the Florida trip went without
    // either. Sun and hydration are the two things a beach day actually needs and
    // the list named neither.
    hints.push('- Beach/water activities: include swimwear, water shoes, dry bag, reef-safe sunscreen, ' +
               'a wide-brim or packable sun hat, and a refillable water bottle.');
  }
  if (isTrip('outdoors') || activityTypes.hiking || activityTypes.trekking || activityTypes.outdoor) {
    hints.push('- Hiking/outdoor: include trail shoes, daypack, moisture-wicking layers.');
  }
  if (isTrip('ski') || activityTypes.skiing || activityTypes.snowboard) {
    hints.push('- Winter sports: include thermals, ski socks, goggles, gloves, neck gaiter.');
  }
  if (activityTypes.spa) {
    hints.push('- Spa day: comfortable loose clothes and flip flops.');
  }
  if (activityTypes.show || activityTypes.museum || activityTypes.theater) {
    hints.push('- Cultural/show event: ensure at least one smart-casual or formal outfit.');
  }
  if (isTrip('themepark') || activityTypes.theme_park) {
    hints.push('- Theme park: comfortable walking shoes, layers.');
  }
  if (isTrip('cruise') || activityTypes.cruise || activityTypes.ferry) {
    hints.push('- Cruise/boat: sea-sickness meds, wind layers, formal night outfit.');
  }
  if (activityTypes.dining) {
    hints.push('- Fine dining: check dress code and pack accordingly.');
  }
  if (freeDays > 0) {
    hints.push('- ' + freeDays + ' free/unscheduled day(s): versatile casual wear for exploration.');
  }
  if (dressCodes && dressCodes.length > 0) {
    var uniqueDressCodes = dressCodes.filter(function(v, i, a) { return a.indexOf(v) === i; });
    hints.push('- Reservation dress codes noted: ' + uniqueDressCodes.join(', ') + '. Pack to match the strictest.');
  }

  return (
    'You are VERA, a smart packing assistant for Ahmed and Victoria, a US-based couple.\n\n' +
    'Trip: ' + tripLabel + '\n' +
    (destLine ? destLine + '\n' : '') +
    datesLine + '\n' +
    travelersLine + '\n' +
    contextLine + '\n' +
    (briefingLine ? briefingLine + '\n' : '') +
    weatherLine + '\n\n' +
    (itinerarySummary ? '=== ITINERARY ===\n' + itinerarySummary + '\n\n' : '') +
    // Above the rules, not below them: a lesson exists because the generic rules
    // already failed once, so it has to be read before them rather than as a
    // footnote after.
    (lessonsBlock ? lessonsBlock + '\n' : '') +
    'Generate a practical packing list split across "ahmed", "victoria", and "shared"\n' +
    '(shared = items only needed once: adapters, sunscreen, first aid kit, travel umbrella, etc.).\n' +
    'Group by category. Use concise names like: Documents, Clothing, Shoes, Toiletries,\n' +
    'Electronics, Medications, Entertainment, Beach/Pool, Outdoor/Hiking, Formal/Dress, Snacks, Romantic.\n\n' +
    'RULES:\n' +
    '- Match context: Anniversary/Romantic/Honeymoon \u2192 nicer clothes + Romantic category;\n' +
    '  Business Trip \u2192 laptop, charger, business clothes; Working Trip (working remotely) \u2192 laptop, charger and the usual holiday wardrobe;\n' +
    '  Family \u2192 shared snacks/kids items if relevant.\n' +
    '- Match weather: rain \u2192 rain jacket; hot \u2192 sunscreen + light clothes; cold \u2192 layers + coat.\n' +
    '- 30\u201360 total items max. Keep item names concise (e.g. "3 T-shirts", not "t-shirt 1, t-shirt 2").\n' +
    '- Do NOT include basic everyday items unless travel-specific (e.g. include "travel toothbrush" not just "toothbrush").\n' +
    (hints.length ? '\nACTIVITY-SPECIFIC RULES:\n' + hints.join('\n') + '\n' : '') +
    '\nCRITICAL \u2014 RESPONSE FORMAT:\n' +
    'Return ONLY a raw JSON object. No markdown. No code fences. No explanation.\n' +
    'Start with { and end with }.\n\n' +
    '{"ahmed":[{"category":"Documents","item":"Passport"},{"category":"Clothing","item":"3 T-shirts"}],' +
    '"victoria":[{"category":"Documents","item":"Passport"},{"category":"Clothing","item":"Swimsuit"}],' +
    '"shared":[{"category":"Electronics","item":"Universal adapter"},{"category":"Toiletries","item":"Sunscreen SPF 50"}]}\n\n' +
    'Generate the packing list now:'
  );
}

/**
 * Defensively parse Claude packing response. Returns { ahmed, victoria, shared } arrays.
 */
function parsePackingResponse_(rawContent) {
  try {
    let cleaned = (rawContent || '').trim()
      .replace(/^```json\s*/i, '').replace(/^```\s*/, '').replace(/\s*```$/, '').trim();
    const start = cleaned.indexOf('{');
    const end   = cleaned.lastIndexOf('}');
    if (start === -1 || end === -1) throw new Error('No JSON object found');
    const parsed = JSON.parse(cleaned.substring(start, end + 1));
    return {
      ahmed:    Array.isArray(parsed.ahmed)    ? parsed.ahmed    : [],
      victoria: Array.isArray(parsed.victoria) ? parsed.victoria : [],
      shared:   Array.isArray(parsed.shared)   ? parsed.shared   : [],
    };
  } catch(err) {
    Logger.log('parsePackingResponse_ failed: ' + err.message + ' | raw: ' + (rawContent || '').substring(0, 200));
    return { ahmed: [], victoria: [], shared: [] };
  }
}

/**
 * GET generate_packing — params: tripKey, startDate, endDate
 * Generates a Claude-powered packing list (with weather context), saves to PackingItems tab.
 * Returns { ok, items: [...] }
 */
/** This trip's packing rows as planPackingRegeneration_ reads them (#316: the preview reads the same). */
function packRegenRows_(packSheet, tripKey) {
  var tripRows = [];
  if (packSheet && packSheet.getLastRow() >= 2) {
    var allRows = packSheet.getRange(2, 1, packSheet.getLastRow() - 1, PACKING_ITEM_HEADERS.length).getValues();
    for (var i = 0; i < allRows.length; i++) {
      // The trip's rows by its Trip ID first, so a renamed trip's earlier rows are found too (#277, #239).
      if (!tripRowIs_(allRows[i][1], allRows[i][PACKING_ITEM_HEADERS.length - 1], tripKey)) continue;
      tripRows.push({
        rowNum:  i + 2,
        id:      String(allRows[i][0]).trim(),
        person:  String(allRows[i][2]).trim(),
        item:    String(allRows[i][4]).trim(),
        checked: String(allRows[i][5]).toUpperCase() === 'TRUE',
        source:  String(allRows[i][6]).trim(),
      });
    }
  }
  return tripRows;
}

/**
 * Pure (#316): a regeneration in words. Before (added === undefined): what stays, what is replaced,
 * staples. After: the same, past tense, with the counts the save made.
 */
function packRegenLines_(rows, nights, added, staples) {
  var plan = planPackingRegeneration_(rows || [], []), replaced = plan.deleteRows.length;
  var kept = (rows || []).length - replaced, ticked = (rows || []).filter(function(r) { return !(r.source === 'ai' && !r.checked) && r.checked; }).length;
  var others = kept - ticked, n = function(x, one, many) { return x + ' ' + (x === 1 ? one : many); };
  var len = nights > 0 ? ' for ' + n(nights, 'night', 'nights') : '', out = [];
  var after = added !== undefined;
  if (kept) out.push('Kept: ' + (ticked ? n(ticked, 'ticked item', 'ticked items') : '') + (ticked && others ? ' and ' : '') + (others ? n(others, 'other', 'others') + ' (yours, staples, outfits)' : ''));
  if (after) {
    out.push((replaced ? 'Replaced ' + n(replaced, 'unticked suggestion', 'unticked suggestions') + ' by a new list' : 'A new list') + len + ': ' + n(added, 'item', 'items') + ' added');
    if (staples) out.push(n(staples, 'staple', 'staples') + ' added from your profile');
  } else {
    out.push(replaced ? 'Replaced: ' + n(replaced, 'unticked suggestion', 'unticked suggestions') + ', by a new list' + len : (kept ? 'A new list' + len + ' is added; nothing is removed' : 'VERA makes the list' + len));
    out.push('Your staples are added if they’re missing');
  }
  return out;
}

function webGeneratePacking_(e) {
  const p         = (e && e.parameter) ? e.parameter : {};
  const tripKey   = tripKeyForWrite_((p.tripKey || '').trim());   // the trip's current key
  if (!tripKey) throw new Error('tripKey is required');
  // A missing end date is filled from the trip, not generated around: dashboard-lite
  // never sent one, and every list it made had no weather because of it.
  const _dates    = genTripDates_(tripKey, (p.startDate || '').trim(), (p.endDate || '').trim());
  const startDate = _dates.startDate;
  const endDate   = _dates.endDate;
  if (p.preview) {   // #316: what remaking would change, worked out without the AI and written nowhere
    var pvNights = 0; try { pvNights = Math.max(0, Math.round((new Date(endDate + 'T00:00:00') - new Date(startDate + 'T00:00:00')) / 86400000)) || 0; } catch (pvErr) {}
    return { ok: true, preview: true, lines: packRegenLines_(packRegenRows_(getSpreadsheet().getSheetByName(TABS.PACKING_ITEMS), tripKey), pvNights) };
  }

  // Step 1 — Parse trip label from tripKey ("YYYY-MM-DD|Label")
  const pipeIdx  = tripKey.indexOf('|');
  const tripLabel = pipeIdx >= 0 ? tripKey.substring(pipeIdx + 1) : tripKey;

  // Duration in nights
  let durationNights = '?';
  if (startDate && endDate) {
    try {
      const diff = (new Date(endDate + 'T00:00:00') - new Date(startDate + 'T00:00:00')) / 86400000;
      durationNights = Math.max(0, Math.round(diff)).toString();
    } catch(err) { /* ignore */ }
  }

  // Step 2 — Load itinerary items and build summary string
  //
  // Via webGetItinerary_ so this sees the same merged view the Travel tab shows:
  // stored rows plus events pulled live from the trusted calendars. A trip
  // planned entirely on the shared calendar writes nothing to the sheet, so a
  // direct TABS.ITINERARY read saw no items, no destination, and asked for the
  // weather somewhere that doesn't exist.
  const ss = getSpreadsheet();
  let itinData = [];
  try {
    const itin = webGetItinerary_(e, { skipEventTz: true }) || {};
    itinData = (itin.items || []).map(function(it) {
      return [it.id, it.tripKey, it.type, it.title, it.date,
              it.startTime, it.endTime, it.location, it.notes, it.metadata, it.tripId || ''];
    });
  } catch (itinErr) {
    Logger.log('webGeneratePacking_: itinerary load failed — ' + itinErr.message);
  }

  // How many itinerary items this trip has, for the "built from" record.
  var itinCount = itinData.filter(function(row) { return tripRowIs_(row[1], row[10], tripKey); }).length;

  let itinerarySummary = '';
  var activityTypes = {};  // e.g. { beach: true, dining: true, flight: true }
  var dressCodes    = [];  // dress codes collected from email-enriched metadata
  if (itinData.length) {
    const lines = [];
    itinData.forEach(function(row) {
      if (!tripRowIs_(row[1], row[10], tripKey)) return;
      const date  = String(row[4]).trim();
      const itype = String(row[2]).trim().toLowerCase();
      const title = String(row[3]).trim();
      const loc   = String(row[7]).trim();
      if (itype) activityTypes[itype] = true;

      var dresscode     = '';
      var importantNote = '';
      if (row[9]) {
        try {
          var meta = JSON.parse(String(row[9]));
          if (meta.dresscode)      { dresscode = meta.dresscode; dressCodes.push(meta.dresscode); }
          if (meta.importantNotes) importantNote = meta.importantNotes;
        } catch(e_) { /* skip unparseable metadata */ }
      }

      let line = '\u2022 [' + itype + '] ' + title;
      if (date)          line = date + ' ' + line;
      if (loc)           line += ' @ ' + loc;
      if (dresscode)     line += ' (dresscode: ' + dresscode + ')';
      if (importantNote) line += ' \u2014 ' + importantNote;
      lines.push(line);
    });
    itinerarySummary = lines.join('\n');

    // Step 2b — Count free/unscheduled days
    var scheduledDates = {};
    lines.forEach(function(l) {
      var m = l.match(/^(\d{4}-\d{2}-\d{2})/);
      if (m) scheduledDates[m[1]] = true;
    });
    var freeDays = Math.max(0, parseInt(durationNights, 10) - Object.keys(scheduledDates).length);
    if (isNaN(freeDays)) freeDays = 0;
  } else {
    var freeDays = 0;
  }

  // Step 3 — Load trip context, traveler and briefing
  let context   = '';
  var traveler  = '';
  var briefing  = '';
  var traits    = '';
  try {
    const metaResult = webGetTripMeta_(e);
    context  = metaResult.context  || '';
    traveler = metaResult.traveler || '';
    briefing = String(metaResult.notes || '').trim();
    traits   = String(metaResult.characteristics || '').trim();
  } catch(err) { /* graceful */ }
  // Read who's going before assuming it: the trip's setting, then the itinerary's
  // own traveller tags, then the default (GenerationInputs.js).
  const travellers = genTravellers_(traveler, itinData);
  traveler = travellers.value;

  // Step 4 — Infer destination for weather. The label guess is kept here (unlike
  // in recommendations): a wrong guess just means getPackingWeather_ finds no
  // forecast, which it already handles, and for labels that do name a place it's
  // the only weather signal available.
  // Its source is kept now: a destination guessed from the trip's name is worth
  // using for the weather, but the banner has to say it was a guess.
  // The base and every cruise stop, resolved on the map (GenerationInputs.js). The
  // prompt sees "Miami Beach, Florida; cruise stops: …", never a hotel's street address.
  const places      = tripPlaces_(itinData, tripKey, tripLabel, endDate);
  const destInfo    = places.base;
  const destination = genPlacesText_(places);

  // Step 4b/5 — Weather, then season. Weather first because its geocode gives the
  // latitude, and the latitude is what makes the season right: from the month alone,
  // December in Sydney was "Winter". tripSeason_ is in GenerationInputs.js.
  const weather        = genTripWeather_(places, startDate || '', endDate || '');
  const weatherSummary = weather.summary;
  var season = tripSeasonWithStops_(startDate, weather.lat, places.ports).season;

  // Step 6 — Build prompt with full enriched context
  // What earlier trips taught, narrowed to the ones that apply to this one.
  // Non-fatal: a packing list generated without the lessons is the old behaviour,
  // and losing the whole list because the Memory Log is unreadable is worse.
  var packingLessons = '', packingLessonsError = '';
  try {
    packingLessons = tripLessonsPromptBlock_(
      { destination: destination, context: context, activityTypes: activityTypes, traits: traits },
      ['Packing']
    );
  } catch (lsErr) {
    Logger.log('webGeneratePacking_: trip lessons unavailable (non-fatal) — ' + lsErr.message);
    packingLessonsError = lsErr.message;
  }

  // A Working or Business Trip: what the person working needs, and which days they work (WorkTrips.js).
  let workLines = '';
  try { workLines = wtPromptLines_(tripKey, startDate, endDate); } catch (wtErr) { workLines = ''; }
  const prompt = buildPackingPrompt_(
    tripLabel, startDate, endDate, durationNights,
    context, traveler, destination, season,
    itinerarySummary, weatherSummary,
    activityTypes, dressCodes, freeDays, briefing,
    (workLines ? '=== WORKING ON THIS TRIP ===\n' + workLines + '\n\n' : '') + (packingLessons || ''), traits
  );

  // Step 7 — Call Claude
  const apiKey = getApiKey();
  const requestBody = {
    model:      CLAUDE_MODEL,
    max_tokens: 2048,
    messages: [{ role: 'user', content: prompt }],
  };
  const fetchOptions = {
    method:  'post',
    headers: {
      'Content-Type':      'application/json',
      'x-api-key':         apiKey,
      'anthropic-version': '2023-06-01',
    },
    payload:            JSON.stringify(requestBody),
    muteHttpExceptions: true,
  };
  const response = veraAiFetch_('packing', fetchOptions);
  if (response.getResponseCode() !== 200 && typeof hnPackingWords_ === 'function') {
    // AI off or down: nothing is written; the closest past trip's list is offered to copy (#260 phase 5b).
    var sim = [];
    try { sim = (webPkSimilar_({ tripKey: tripKey, startDate: startDate || '', endDate: endDate || '' }).trips || []); } catch (simErr) {}
    throw new Error(hnPackingWords_(sim, /vera_ai_off/.test(response.getContentText())));
  }
  const json     = JSON.parse(response.getContentText());
  if (!json.content || !json.content[0]) throw new Error('Claude API returned unexpected response');
  const rawText = json.content[0].text || '';

  // Step 8 — Parse response
  const packingData = parsePackingResponse_(rawText);

  // Step 9 — Replace VERA's UNCHECKED suggestions. A checked item is never deleted:
  // regenerating used to wipe every checkmark, which made "regenerate now that there's
  // a forecast" cost you your packing. planPackingRegeneration_ (GenerationInputs.js)
  // decides; bottom-to-top deletion keeps the row numbers valid.
  const packSheet = ss.getSheetByName(TABS.PACKING_ITEMS);
  if (!packSheet) throw new Error('PackingItems tab not found. Run setupVERA() to create it.');
  // #277: read, replace and append under one lock, reading the list again inside it, so two
  // generations at once (a double tap, Chat and the dashboard) can't both add the whole list.
  var packLock = typeof pkLocked_ === 'function' ? pkLocked_ : function(fn) { return fn(); };
  var regen = packLock(function() {
  var tripRows = packRegenRows_(packSheet, tripKey);
  var proposed = [];
  [['ahmed', packingData.ahmed], ['victoria', packingData.victoria], ['shared', packingData.shared]]
    .forEach(function(pair) {
      (pair[1] || []).forEach(function(entry) {
        if (entry.item) proposed.push({ person: pair[0], category: entry.category || 'General', item: entry.item });
      });
    });
  const regen = planPackingRegeneration_(tripRows, proposed);
  regen.before = tripRows;
  regen.deleteRows.forEach(function(rowNum) { packSheet.deleteRow(rowNum); });

  // Step 10 — Batch-append new AI items
  const tz      = Session.getScriptTimeZone();
  const dateKey = Utilities.formatDate(new Date(), tz, 'yyyyMMdd');
  const addedDate = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  // The next number is one past the highest today, never a count: after deletions a count
  // reused an ID still on the list (#277).
  let seq = 1;
  if (packSheet.getLastRow() >= 2) {
    packSheet.getRange(2, 1, packSheet.getLastRow() - 1, 1).getValues().forEach(function(r) {
      var m = String(r[0]).match(new RegExp('^PACK-' + dateKey + '-(\\d+)$'));
      if (m && Number(m[1]) >= seq) seq = Number(m[1]) + 1;
    });
  }

  // Only what isn't already kept as a checked item.
  const packTripId = (typeof tripIdCell_ === 'function' ? tripIdCell_(tripKey) : '');   // #239
  const allNewItems = regen.append.map(function(entry) {
    return [
      'PACK-' + dateKey + '-' + String(seq++).padStart(2, '0'),
      tripKey,
      entry.person,
      entry.category,
      entry.item,
      'FALSE',
      'ai',
      addedDate,
      'ready', '', '', '', '',   // Status, Qty, Why, By, At (#234)
      packTripId,                // Trip ID (#239)
    ];
  });

  if (allNewItems.length > 0) {
    const startRow = packSheet.getLastRow() + 1;
    // Set plain-text format on Checked (col 6) and Added Date (col 8) for all new rows
    packSheet.getRange(startRow, 6, allNewItems.length, 1).setNumberFormat('@');
    packSheet.getRange(startRow, 8, allNewItems.length, 1).setNumberFormat('@');
    packSheet.getRange(startRow, 1, allNewItems.length, PACKING_ITEM_HEADERS.length).setValues(allNewItems);
  }
  return regen;
  });

  // Return all items for this trip, and say whether the trip had no characteristics
  // set. A blank field reads exactly like "not a beach trip" and would reproduce the
  // original failure in silence, so it is reported rather than left to be inferred —
  // along with what the briefing suggests, which is the actionable half.
  // Step 11 — Record what this list was built from (GenerationInputs.js). Never
  // fails the generation: the list is already written.
  recordGenerationInputs_('packing', tripKey, packingInputFactors_({
    destination:   destInfo,
    ports:         places.ports,
    startDate:     startDate,
    endDate:       endDate,
    weather:       weather,
    activityTypes: activityTypes,
    itinCount:     itinCount,
    traits:        traits,
    briefing:      briefing,
    traveler:      traveler,
    travellerSource: travellers.source,
    dressCodes:    dressCodes,
    lessons:       packingLessons,
    lessonsError:  packingLessonsError,
  }), { weatherMode: weather.mode, kept: regen.keptDropped });

  // #234: staples from the profiles, and counts for the clothes. Never fails the list.
  // Under the same lock, so a second generation's staples see the first one's (#277).
  var after = {};
  if (typeof pkAfterGenerate_ === 'function') after = packLock(function() { return pkAfterGenerate_(tripKey, startDate, endDate, pkTempsFrom_(weatherSummary)); }) || {};

  var packResult = webGetPacking_(e);
  packResult.characteristics        = traits;
  packResult.characteristicsMissing = !traits;
  packResult.lines = packRegenLines_(regen.before || [], Number(durationNights) || 0, regen.append.length, after.staples || 0);   // #316
  packResult.characteristicsSuggested = traits
    ? [] : suggestTripCharacteristics_(briefing, activityTypes);
  return packResult;
}

// ---- Trip Recommendations (Issue #73) --------------------------------------

/**
 * GET recommendations — params: tripKey
 * Returns all recommendation rows for the given trip.
 */
/**
 * TripRecommendations gained an Address column after the tab already existed.
 * ensureSheet only writes headers into a blank sheet, so it will never add one
 * to a populated tab — without this, reading TRIP_RECS_HEADERS.length columns
 * from a 12-column sheet throws, and every Discover read breaks.
 *
 * Idempotent: widens the sheet if needed, writes the missing header, and leaves
 * existing rows alone (their Address cell simply reads as empty).
 */
function ensureTripRecsSchema_(sheet) {
  if (!sheet) return sheet;
  var need = TRIP_RECS_HEADERS.length;
  if (sheet.getMaxColumns() < need) {
    sheet.insertColumnsAfter(sheet.getMaxColumns(), need - sheet.getMaxColumns());
  }
  var header = sheet.getRange(1, 1, 1, need).getValues()[0];
  for (var i = 0; i < need; i++) {
    if (String(header[i]).trim() !== TRIP_RECS_HEADERS[i]) {
      sheet.getRange(1, 1, 1, need).setValues([TRIP_RECS_HEADERS]);
      sheet.getRange(1, 1, 1, need).setFontWeight('bold');
      break;
    }
  }
  return sheet;
}

function webGetRecommendations_(e) {
  const p       = (e && e.parameter) ? e.parameter : {};
  const tripKey = (p.tripKey || '').trim();
  if (!tripKey) throw new Error('tripKey is required');
  const ss = getSpreadsheet();
  const sheet = ensureTripRecsSchema_(ss.getSheetByName(TABS.TRIP_RECOMMENDATIONS));
  if (!sheet) return { ok: true, recs: [] };
  if (sheet.getLastRow() < 2) return { ok: true, recs: [] };
  const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, TRIP_RECS_HEADERS.length).getValues();
  const recs = [];
  data.forEach(function(row) {
    if (!tripRowIs_(row[1], row[TRIP_RECS_HEADERS.length - 1], tripKey)) return;
    recs.push({
      id:          String(row[0]).trim(),
      tripKey:     String(row[1]).trim(),
      date:        String(row[2]).trim(),
      type:        String(row[3]).trim(),
      title:       String(row[4]).trim(),
      description: String(row[5]).trim(),
      rationale:   String(row[6]).trim(),
      priceRange:  String(row[7]).trim(),
      link:        String(row[8]).trim(),
      status:      String(row[9]).trim() || 'pending',
      source:      String(row[10]).trim(),
      generatedAt: String(row[11]).trim(),
      address:     String(row[12] || '').trim(),
    });
  });
  return { ok: true, recs: recs };
}

/**
 * GET update_recommendation — params: id, status ('added'|'dismissed'|'pending')
 * Updates the status of a recommendation row.
 */
function webUpdateRecommendation_(e) {
  const p      = (e && e.parameter) ? e.parameter : {};
  const id     = (p.id     || '').trim();
  const status = (p.status || '').trim();
  if (!id || !status) throw new Error('id and status are required');
  const ss    = getSpreadsheet();
  const sheet = ss.getSheetByName(TABS.TRIP_RECOMMENDATIONS);
  if (!sheet || sheet.getLastRow() < 2) throw new Error('Recommendation not found: ' + id);
  const ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === id) {
      sheet.getRange(i + 2, 10).setValue(status); // col 10 = Status (1-based)
      return { ok: true, id: id, status: status };
    }
  }
  throw new Error('Recommendation not found: ' + id);
}

/**
 * GET accept_recommendation — params: recId, tripKey
 * Converts a recommendation into a real Itinerary row and marks it as 'added'.
 */
function webAcceptRecommendation_(e) {
  const p       = (e && e.parameter) ? e.parameter : {};
  const recId   = (p.recId   || '').trim();
  const tripKey = (p.tripKey || '').trim();
  if (!recId || !tripKey) throw new Error('recId and tripKey are required');

  const ss       = getSpreadsheet();
  const recSheet = ensureTripRecsSchema_(ss.getSheetByName(TABS.TRIP_RECOMMENDATIONS));
  if (!recSheet || recSheet.getLastRow() < 2) throw new Error('Rec not found: ' + recId);

  const recData = recSheet.getRange(2, 1, recSheet.getLastRow() - 1, TRIP_RECS_HEADERS.length).getValues();
  let rec = null;
  let recRowNum = -1;
  for (let i = 0; i < recData.length; i++) {
    if (String(recData[i][0]).trim() === recId) {
      rec = {
        date:        String(recData[i][2]).trim(),
        type:        String(recData[i][3]).trim() || 'manual',
        title:       String(recData[i][4]).trim(),
        description: String(recData[i][5]).trim(),
        link:        String(recData[i][8]).trim(),
        address:     String(recData[i][12] || '').trim(),
      };
      recRowNum = i + 2;
      break;
    }
  }
  if (!rec) throw new Error('Rec not found: ' + recId);

  // Add to Itinerary sheet
  const itinSheet = ss.getSheetByName(TABS.ITINERARY);
  if (!itinSheet) throw new Error('Itinerary sheet not found');
  const tz      = Session.getScriptTimeZone();
  const dateKey = Utilities.formatDate(new Date(), tz, 'yyyyMMddHHmmss');
  const newId   = 'ITIN-REC-' + dateKey;
  const metadata = rec.link ? JSON.stringify({ link: rec.link }) : '{}';
  const newRow  = itinSheet.getLastRow() + 1;
  // The address lands in the location column, so an accepted pick is a usable
  // map point and travel-time endpoint the moment it is added — previously this
  // was hard-coded empty, which is why accepted restaurants had no location.
  itinSheet.getRange(newRow, 1, 1, ITINERARY_HEADERS.length).setValues([[
    newId, tripKey, rec.type, rec.title, rec.date, '', '', rec.address || '', rec.description, metadata, (typeof tripIdCell_ === 'function' ? tripIdCell_(tripKey) : ''),
  ]]);

  // Mark rec as 'added'
  recSheet.getRange(recRowNum, 10).setValue('added');

  // Return updated recs for this trip
  return webGetRecommendations_({ parameter: { tripKey: tripKey } });
}

/**
 * Builds the Claude system prompt for trip recommendations.
 */
function buildRecsSystemPrompt_() {
  return (
    'You are VERA, an intelligent travel advisor for Ahmed and Victoria, a couple based near Washington DC (IAD). ' +
    'Your job is to analyze a trip itinerary and suggest specific, high-quality activities, restaurants, and experiences ' +
    'that fill experiential gaps. You have access to a web_search tool — use it 1-2 times to find real, ' +
    'current venues at the destination before writing your final recommendations. ' +
    'Be specific: real venue names, real addresses, real details from your searches.'
  );
}

/**
 * Builds the user message for trip recommendations.
 */
function buildRecsUserPrompt_(tripLabel, startDate, endDate, durationNights, context, destination, itinerarySummary, gapSummary, briefing, lessonsBlock,
                              weatherSummary, season, traits) {
  return (
    'Trip: ' + tripLabel + '\n' +
    'Dates: ' + startDate + ' to ' + endDate + ' (' + durationNights + ' nights)\n' +
    'Context: ' + (context || 'General travel') + '\n' +
    // The briefing goes here, directly under the label, so the narrative frames
    // everything below it rather than arriving after the itinerary. Omitted
    // entirely when blank — an empty "Briefing:" line is something for Claude to
    // reason about, and there is nothing to reason about.
    (briefing ? 'What this trip is actually for: ' + briefing + '\n' : '') +
    // No fallback to tripLabel here. A label is a name, not a place — telling
    // Claude to "search for top attractions in Vacation: First Anniversary Trip"
    // is what produced a week of recommendations in France for a Caribbean cruise.
    'Destination: ' + (destination || '(unknown — infer it from the planned itinerary below)') + '\n' +
    // Time of year, the trip's own characteristics and the weather. Discover never
    // saw any of these, so it would cheerfully suggest a beach day in a downpour.
    // Each is omitted when there's nothing to say, rather than sent as an empty line.
    (season ? 'Time of year at the destination: ' + season + '\n' : '') +
    (traits ? 'Trip characteristics: ' + traits + '\n' : '') +
    (weatherSummary ? 'Weather: ' + weatherSummary + '\n' : '') + '\n' +
    '=== PLANNED ITINERARY ===\n' + (itinerarySummary || '(No items planned yet)') + '\n\n' +
    '=== DAY-BY-DAY GAP ANALYSIS ===\n' + gapSummary + '\n\n' +
    // Before the search instruction, so what he has already told us not to
    // suggest shapes the search rather than being applied to its results.
    (lessonsBlock ? lessonsBlock + '\n' : '') +
    (destination
      ? 'Search the web for top attractions and dining in ' + destination + ' matching the trip context, '
      : 'Search the web for top attractions and dining at the places named in the itinerary above, matching the trip context, ') +
    // 8-15 recs, each with a description and a rationale, is a lot of tokens to
    // generate — and generated length, not the max_tokens ceiling, is what makes
    // this call slow enough for the browser to give up waiting on it. 6-10 still
    // covers a trip comfortably.
    'then provide 6-10 targeted recommendations that fill the gaps above.\n\n' +
    'RULES:\n' +
    '- Never recommend a place you cannot tie to the itinerary or the stated destination. ' +
    'If neither names a location, return an empty array rather than guessing where this trip goes.\n' +
    '- Prioritize days marked "NO DINING" with a dining rec, and days marked "NO ACTIVITIES" with an activity rec.\n' +
    '- Match context: Romantic/Anniversary/Honeymoon → spas, candlelit dinners, scenic spots; Business Trip or Working Trip → quick sights near the hotel, good coffee, evening plans; Family → family-friendly attractions.\n' +
    // A label is a category picked from a menu; the briefing is a sentence
    // someone wrote about this specific trip. When they disagree, the sentence
    // is the better evidence — "Family Trip" plus "everyone is exhausted, we
    // want quiet" should not produce a theme park.
    (briefing
      ? '- The trip context label above is a category; "What this trip is actually for" is the specific truth. ' +
        'Where they conflict, follow the latter, and let it shape tone, pace and what counts as a good suggestion.\n'
      : '') +
    (function() {
      var lCfg    = getConfigValues();
      var domMinH = parseInt(lCfg['layover_domestic_min_hours'] || '5', 10);
      var intlMinH = parseInt(lCfg['layover_intl_min_hours']    || '8', 10);
      return '- Domestic layovers ≥ ' + domMinH + 'h and international layovers ≥ ' + intlMinH + 'h: ' +
        'you MAY recommend leaving the airport — use the connecting airport code and connection type ' +
        'from the gap summary to factor in realistic city access time (e.g. DXB metro = 25 min, ORD traffic = 60+ min). ' +
        'Under these thresholds, do NOT suggest leaving the airport — suggest lounge, terminal dining, or nothing.\n';
    }()) +
    '- Stay close to where they are based that day (shown as "based at ..." in the gap analysis). ' +
    'Prefer venues within roughly 20 minutes; if you suggest something further, say so in the rationale ' +
    'so they can judge whether the journey fits the gap.\n' +
    '- Include a mix of: dining, activities, coffee/morning spots, and hidden gems.\n' +
    (weatherSummary
      ? '- Fit the weather above: on rainy, very hot or very cold days lean towards indoor options; save outdoor ones for good days. If the weather is last year\u2019s rather than a forecast, treat it as a guide, not a certainty.\n'
      : '') +
    (traits ? '- Fit the trip characteristics above: they say what this trip is about.\n' : '') +
    '- Use real venue names and real details from your web search.\n\n' +
    'CRITICAL — RESPONSE FORMAT:\n' +
    'Return ONLY a raw JSON array. No markdown. No code fences. No explanation. Start with [ and end with ].\n' +
    '[{"date":"YYYY-MM-DD","type":"dining","title":"Venue Name","address":"123 Example St, City, ST","description":"1-2 sentence description.","rationale":"Why this fills a gap.","priceRange":"$$","link":"https://..."},' +
    '{"date":"YYYY-MM-DD","type":"museum","title":"Attraction Name","address":"","description":"Description.","rationale":"Rationale.","priceRange":"$","link":""}]\n\n' +
    // The address is what makes an accepted pick a usable map point and lets
    // VERA work out travel time to it. It was previously only ever mentioned
    // inside the prose description, where it could not be read back as data.
    '"address" must be the street address from your search when you have one, and an empty string when you do not. Never invent one.\n\n' +
    'Valid types: flight, train, hotel, reservation, dining, coffee, nightlife, winery, city_tour, museum, beach, mountain, camera, show, spa, skiing, snorkeling, theme_park, shopping, market, manual\n\n' +
    'Generate the recommendations now:'
  );
}

/**
 * Parses Claude's JSON array response for recommendations.
 * Returns an array of rec objects, or [] on failure.
 */
function parseRecsResponse_(rawContent) {
  try {
    var cleaned = (rawContent || '').trim()
      .replace(/^```json\s*/i, '').replace(/^```\s*/, '').replace(/\s*```$/, '').trim();
    var start = cleaned.indexOf('[');
    var end   = cleaned.lastIndexOf(']');
    if (start === -1 || end === -1) throw new Error('No JSON array found');
    var parsed = JSON.parse(cleaned.substring(start, end + 1));
    if (!Array.isArray(parsed)) throw new Error('Expected array');
    return parsed.filter(function(r) { return r && r.title; });
  } catch(err) {
    Logger.log('parseRecsResponse_ failed: ' + err.message + ' | raw: ' + (rawContent || '').substring(0, 200));
    return [];
  }
}

/**
 * inferTripDestination_(itinData, tripKey, tripLabel)
 * Works out where a trip actually goes, from strongest evidence to weakest.
 * Returns { value, source } where source is 'flight' | 'hotel' | 'locations' |
 * 'label' | '' — callers need it because a 'label' answer is a guess at a name,
 * not a known place, and shouldn't be asserted as fact.
 *
 * itinData rows are in ITINERARY_HEADERS column order.
 */
function inferTripDestination_(itinData, tripKey, tripLabel) {
  var rows = (itinData || []).filter(function(row) {
    return tripRowIs_(row[1], row[10], tripKey);   // Trip ID at 10 decides when the row has one (#239)
  });

  // a. Flight metadata.dest — the most explicit statement of destination there is.
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][2]).trim() !== 'flight' || !rows[i][9]) continue;
    try {
      var meta = JSON.parse(String(rows[i][9]));
      if (meta.dest) return { value: String(meta.dest).trim(), source: 'flight' };
    } catch (err) { /* unparseable metadata — keep looking */ }
  }

  // b. Where they're sleeping.
  for (var j = 0; j < rows.length; j++) {
    var btype = String(rows[j][2]).trim();
    if (btype !== 'hotel' && btype !== 'cruise') continue;
    var bloc = String(rows[j][7]).trim();
    if (bloc) return { value: bloc, source: 'hotel' };
  }

  // c. Any real place the trip touches. A cruise booked entirely on the shared
  // calendar has no flight metadata and no hotel row, but its port stops carry
  // genuine locations — "Puerto Plata / St Thomas / Tortola" is far better
  // grounding for a web search than anything derivable from the trip's name.
  var seen  = {};
  var places = [];
  for (var k = 0; k < rows.length && places.length < 4; k++) {
    var loc = String(rows[k][7]).trim();
    if (!loc) continue;
    if (isVirtualMeetingLocation_(loc)) continue;
    var key = loc.toLowerCase();
    if (seen[key]) continue;
    seen[key] = true;
    places.push(loc);
  }
  if (places.length) return { value: places.join(' / '), source: 'locations' };

  // d. Last resort: the trip label, stripped down. Guarded, because the naive
  // version turned "Vacation: First Anniversary Trip" into ": First Anniversary"
  // and shipped that to Claude as a destination — which it then invented a
  // country to match. Even cleaned up this is only a guess: "Alaska Cruise" is a
  // place, "First Anniversary" is not, and nothing here can tell them apart —
  // hence source: 'label', so callers can decide how much to trust it.
  var label = String(tripLabel || '')
    .replace(/^\s*(vacation|trip|work|business|personal|holiday)\s*:\s*/i, '')
    .replace(/\b(trip|adventure|vacation|holiday|weekend|getaway|tour|visit)\b/gi, '')
    .replace(/^[\s:;,\-–—]+/, '')
    .replace(/[\s:;,\-–—]+$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return label.length >= 3 ? { value: label, source: 'label' } : { value: '', source: '' };
}

/**
 * Builds a day-by-day gap analysis string for the Claude prompt.
 * Tells Claude which days have no dining / no activities planned.
 */
function buildRecsGapSummary_(tripKey, startDate, endDate, itinData) {
  var TRANSPORT = { flight: 1, train: 1, bus: 1, car: 1, ferry: 1, cruise: 1, walking: 1, bicycle: 1 };
  var DINING    = { dining: 1, reservation: 1, coffee: 1, nightlife: 1, winery: 1 };
  var ACTIVITY  = { city_tour: 1, museum: 1, beach: 1, mountain: 1, camera: 1, show: 1,
                    spa: 1, skiing: 1, snorkeling: 1, theme_park: 1, shopping: 1, market: 1 };

  function timeToMins_(t) {
    var m = String(t || '').match(/(\d{1,2}):(\d{2})/);
    return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : -1;
  }

  // Build per-date coverage map + track flights for layover detection
  var dateMap     = {};
  var flightsByDate = {};
  itinData.forEach(function(row) {
    if (!tripRowIs_(row[1], row[10], tripKey)) return;
    var date = String(row[4]).trim();
    var type = String(row[2]).trim();
    if (!date) return;
    if (!dateMap[date]) dateMap[date] = { transport: false, hotel: false, dining: false, activity: false };
    if (TRANSPORT[type]) dateMap[date].transport = true;
    if (type === 'hotel' || type === 'cruise') dateMap[date].hotel = true;
    if (DINING[type])    dateMap[date].dining   = true;
    if (ACTIVITY[type])  dateMap[date].activity = true;
    if (type === 'flight') {
      if (!flightsByDate[date]) flightsByDate[date] = [];
      flightsByDate[date].push({ start: String(row[5] || ''), end: String(row[6] || ''), meta: String(row[9] || '') });
    }
  });

  // Where they are based each day — the stay covering that date. Without this
  // Claude picks venues blind to distance and can suggest somewhere 40 minutes
  // away for a 45-minute gap, which is the exact clash the tight-connection
  // warning then reports after the pick has already been accepted. Giving it
  // the base prevents the clash instead of reporting it.
  var STAY_TYPES_GAP = { hotel: 1, cruise: 1, arranged_stay: 1 };
  var baseByDate = {};
  itinData.forEach(function(row) {
    if (!tripRowIs_(row[1], row[10], tripKey)) return;
    if (!STAY_TYPES_GAP[String(row[2]).trim()]) return;
    var loc = String(row[7] || '').replace(/\s+/g, ' ').trim();
    var from = String(row[4] || '').trim();
    if (!loc || !from) return;
    var until = from;
    try {
      var m = JSON.parse(String(row[9] || '{}')) || {};
      if (m.checkoutDate) until = String(m.checkoutDate).trim();
    } catch (e) { /* no checkout date — single night */ }
    var cur = new Date(from + 'T12:00:00');
    var lim = new Date(until + 'T12:00:00');
    while (cur <= lim) {
      var k = Utilities.formatDate(cur, Session.getScriptTimeZone(), 'yyyy-MM-dd');
      if (!baseByDate[k]) baseByDate[k] = loc;
      cur = new Date(cur.getTime() + 86400000);
    }
  });

  var tz    = Session.getScriptTimeZone();
  var lines = [];
  var d     = new Date(startDate + 'T12:00:00'); // noon to avoid DST edge cases
  var end   = new Date(endDate   + 'T12:00:00');
  while (d <= end) {
    var ds      = Utilities.formatDate(d, tz, 'yyyy-MM-dd');
    var dayName = Utilities.formatDate(d, tz, 'EEE MMM d');
    var info    = dateMap[ds] || {};
    var notes   = [];

    // Detect layover days (multiple flights on same date)
    var dayFlights  = flightsByDate[ds] || [];
    var isLayover   = dayFlights.length >= 2;
    var layoverMins = -1;
    if (isLayover) {
      // Sort by start time, then compute gap between first flight's arrival and second flight's departure
      var sorted = dayFlights.slice().sort(function(a, b) { return timeToMins_(a.start) - timeToMins_(b.start); });
      var arrMins = timeToMins_(sorted[0].end);
      var depMins = timeToMins_(sorted[1].start);
      if (arrMins >= 0 && depMins > arrMins) layoverMins = depMins - arrMins;
    }

    if (info.transport) {
      if (isLayover) {
        // Extract IATA codes from flight metadata to determine domestic vs. international
        var meta1 = {}; try { meta1 = JSON.parse(sorted[0].meta); } catch(e_) {}
        var meta2 = {}; try { meta2 = JSON.parse(sorted[1].meta); } catch(e_) {}
        var connectingCode = ((meta1.dest  || meta2.origin || '')).toUpperCase();
        var originCode     = (meta1.origin || '').toUpperCase();
        var finalCode      = (meta2.dest   || '').toUpperCase();

        var gapCfg       = getConfigValues();
        var homeCountry  = String(gapCfg['home_country'] || 'United States');
        var domesticMin  = parseInt(gapCfg['layover_domestic_min_hours'] || '5', 10) * 60;
        var intlMin      = parseInt(gapCfg['layover_intl_min_hours']     || '8', 10) * 60;

        var iataCache       = {};
        var originCountry   = resolveIataCountry_(originCode,  iataCache);
        var finalCountry    = resolveIataCountry_(finalCode,   iataCache);
        var isDomestic      = !!(originCountry && finalCountry &&
                                 originCountry === finalCountry &&
                                 originCountry === homeCountry);
        var connectionType  = isDomestic ? 'domestic' : 'international';
        var thresholdMins   = isDomestic ? domesticMin : intlMin;

        var connectLabel = connectingCode ? connectingCode + ' (' + connectionType + ')' : connectionType;
        var layoverLabel = layoverMins >= 0
          ? (Math.floor(layoverMins / 60) + 'h' + (layoverMins % 60 > 0 ? (layoverMins % 60) + 'm' : '') + ' layover')
          : 'layover (duration unknown)';
        notes.push('TRANSIT DAY — ' + connectLabel + ', ' + layoverLabel);
        if (layoverMins < 0 || layoverMins < thresholdMins) {
          notes.push('⚠ under ' + (thresholdMins / 60) + 'h threshold — DO NOT suggest leaving airport');
        }
      } else {
        notes.push('transport ✓');
      }
    }

    if (info.hotel)    notes.push('accommodation ✓');
    if (info.dining)   notes.push('dining ✓');
    else if (!isLayover) notes.push('NO DINING');
    if (info.activity) notes.push('activity ✓');
    else if (!isLayover) notes.push('NO ACTIVITIES');

    if (baseByDate[ds]) notes.push('based at ' + baseByDate[ds]);

    lines.push(dayName + ': ' + notes.join(', '));
    d = new Date(d.getTime() + 86400000);
  }
  return lines.join('\n');
}

/**
 * GET generate_recommendations — params: tripKey, startDate, endDate
 * Runs Claude (with optional web search) to generate trip recommendations,
 * saves them to the TripRecommendations sheet, and returns all recs.
 */
function webGenerateRecommendations_(e) {
  const p         = (e && e.parameter) ? e.parameter : {};
  const tripKey   = tripKeyForWrite_((p.tripKey || '').trim());   // the trip's current key
  if (!tripKey) throw new Error('tripKey is required');
  const _dates    = genTripDates_(tripKey, (p.startDate || '').trim(), (p.endDate || '').trim());
  const startDate = _dates.startDate;
  const endDate   = _dates.endDate;

  // Trip label
  const pipeIdx  = tripKey.indexOf('|');
  const tripLabel = pipeIdx >= 0 ? tripKey.substring(pipeIdx + 1) : tripKey;

  // Duration
  let durationNights = '?';
  if (startDate && endDate) {
    try {
      const diff = (new Date(endDate + 'T00:00:00') - new Date(startDate + 'T00:00:00')) / 86400000;
      durationNights = Math.max(0, Math.round(diff)).toString();
    } catch(err) { /* ignore */ }
  }

  // Load itinerary items via webGetItinerary_ so this sees the SAME merged view
  // the Travel tab shows: stored rows plus events pulled live from the trusted
  // calendars.
  //
  // Reading TABS.ITINERARY directly saw nothing at all for a trip planned
  // entirely on the calendar — nothing is written to the sheet for those. With
  // no rows, there was no flight or hotel to infer a destination from, so the
  // label fallback below mangled "Vacation: First Anniversary Trip" into
  // ": First Anniversary" and Claude invented a destination to match it. The
  // gap analysis was blind for the same reason, reporting every day as empty.
  const ss = getSpreadsheet();
  let itinData = [];
  try {
    const itin = webGetItinerary_(e, { skipEventTz: true }) || {};
    // Back into ITINERARY_HEADERS column order, so buildRecsGapSummary_ and the
    // destination loops below keep working against one consistent shape.
    itinData = (itin.items || []).map(function(it) {
      return [it.id, it.tripKey, it.type, it.title, it.date,
              it.startTime, it.endTime, it.location, it.notes, it.metadata, it.tripId || ''];
    });
  } catch (itinErr) {
    Logger.log('webGenerateRecommendations_: itinerary load failed — ' + itinErr.message);
  }

  const lines = [];
  itinData.forEach(function(row) {
    if (!tripRowIs_(row[1], row[10], tripKey)) return;
    const date  = String(row[4]).trim();
    const type  = String(row[2]).trim();
    const title = String(row[3]).trim();
    const loc   = String(row[7]).trim();
    let line = '• [' + type + '] ' + title;
    if (date) line = date + ' ' + line;
    if (loc)  line += ' @ ' + loc;
    lines.push(line);
  });
  const itinerarySummary = lines.join('\n');
  const itinCount        = lines.length;

  // Gap analysis string
  const gapSummary = buildRecsGapSummary_(tripKey, startDate, endDate, itinData);

  // Trip context
  let context = '';
  let briefing = '';
  let recTraits = '';
  // One read for all three — the label, the narrative and the characteristics come
  // from the same row.
  try {
    const rMeta = webGetTripMeta_(e) || {};
    context   = rMeta.context || '';
    briefing  = String(rMeta.notes || '').trim();
    recTraits = String(rMeta.characteristics || '').trim();
  } catch(err) { /* graceful */ }

  // Infer destination (same helper as packing).
  // A label-derived answer is deliberately discarded here: "First Anniversary"
  // is a trip's name, not somewhere you can search for restaurants. Handing it
  // over as a destination is what sent Claude looking for a country that fit.
  // The label still reaches the prompt on its own "Trip:" line, as a name.
  const places      = tripPlaces_(itinData, tripKey, tripLabel, endDate);
  const destInfo    = places.base;
  // The ports are searched too: they're where the free days are.
  // A name-only base still isn't searched as a place, but real stops still are.
  const destination = destInfo.source === 'label'
    ? (places.ports.length ? genPlacesText_({ base: { label: '', value: '' }, ports: places.ports }) : '')
    : genPlacesText_(places);

  // Weather and time of year, which Discover never used to see. A guess from the
  // trip's name IS used for the weather lookup — the worst a wrong guess does there is
  // find no forecast — while staying out of the search, as above.
  const weather    = genTripWeather_(places, startDate || '', endDate || '');
  const recsSeason = tripSeasonWithStops_(startDate, weather.lat, places.ports).season;

  // Build prompts
  const sysPrompt  = buildRecsSystemPrompt_();
  // Recommendations see Dining and Activities lessons — "we'd skip the aquarium",
  // "book dinner before 6" — so VERA stops re-suggesting what was already rejected.
  // Packing lessons are deliberately excluded: they say nothing about where to go.
  // No activityTypes here; recommendations run to FILL empty days, so matching on
  // what is already scheduled would drop exactly the lessons worth applying.
  var recsLessons = '', recsLessonsError = '';
  try {
    recsLessons = tripLessonsPromptBlock_(
      { destination: destination, context: context, activityTypes: {}, traits: recTraits },
      ['Dining', 'Activities']
    );
  } catch (lsErr) {
    Logger.log('webGenerateRecommendations_: trip lessons unavailable (non-fatal) — ' + lsErr.message);
    recsLessonsError = lsErr.message;
  }

  // On a working day, only before-work, lunch and after-work ideas (WorkTrips.js).
  let recsWork = '';
  try { recsWork = wtPromptLines_(tripKey, startDate, endDate); } catch (wtErr) { recsWork = ''; }
  const userMsg    = buildRecsUserPrompt_(tripLabel, startDate, endDate, durationNights, context, destination, itinerarySummary, gapSummary, briefing,
                                          (recsWork ? '=== WORKING ON THIS TRIP ===\n' + recsWork + '\n\n' : '') + (recsLessons || ''),
                                          weather.summary, recsSeason, recTraits);
  const apiKey     = getApiKey();
  const tools      = getSearchTools_(); // from Chat.js — empty if no VERA_SEARCH_API_KEY

  // Claude call with optional tool-use loop (mirrors callClaudeChat_ pattern)
  let messages = [{ role: 'user', content: userMsg }];
  let rawText  = '';
  let noAiRecs = null;   // #260 5b: from your history when AI is off or down
  for (let iter = 0; iter < 4; iter++) {
    const requestBody = {
      model:      CLAUDE_MODEL,
      max_tokens: 4096,
      system:     sysPrompt,
      messages:   messages,
    };
    if (tools.length) requestBody.tools = tools;

    const response     = veraAiFetch_('recommendations', {
      method:  'post',
      headers: {
        'Content-Type':      'application/json',
        'x-api-key':         apiKey,
        'anthropic-version': '2023-06-01',
      },
      payload:            JSON.stringify(requestBody),
      muteHttpExceptions: true,
    });
    if (response.getResponseCode() !== 200 && typeof hnRecsFromHistory_ === 'function') {
      noAiRecs = hnRecsFromHistory_(tripKey, [destination, tripLabel].join(' '));
      if (!noAiRecs.length) throw new Error((/vera_ai_off/.test(response.getContentText()) ? 'AI is off' : 'AI isn’t answering right now') +
        ', and there’s nothing from earlier trips to this place or your bucket list to suggest yet. Try again once AI is back.');
      break;
    }
    const json = JSON.parse(response.getContentText());
    if (response.getResponseCode() !== 200) {
      throw new Error('Claude API error ' + response.getResponseCode() + ': ' + response.getContentText().substring(0, 200));
    }

    if (json.stop_reason === 'tool_use') {
      // Execute any web_search tool calls
      const assistantMsg  = { role: 'assistant', content: json.content };
      const toolResults   = [];
      (json.content || []).forEach(function(block) {
        if (block.type !== 'tool_use') return;
        const results = doWebSearch_((block.input || {}).query || '');
        const text    = results.map(function(r) { return r.title + ': ' + r.snippet; }).join('\n\n') || 'No results found.';
        toolResults.push({ type: 'tool_result', tool_use_id: block.id, content: text });
      });
      messages = messages.concat([assistantMsg, { role: 'user', content: toolResults }]);
      continue; // next iteration
    }

    // end_turn — extract text
    rawText = (json.content || [])
      .filter(function(b) { return b.type === 'text'; })
      .map(function(b) { return b.text; })
      .join('');
    break;
  }

  // Parse JSON array from response
  const recsData = noAiRecs || parseRecsResponse_(rawText);

  // Clear existing AI recs for this trip
  const recSheet = ensureTripRecsSchema_(ss.getSheetByName(TABS.TRIP_RECOMMENDATIONS));
  if (!recSheet) throw new Error('TripRecommendations tab not found. Run setupVERA() to create it.');
  if (recSheet.getLastRow() >= 2) {
    const allRows = recSheet.getRange(2, 1, recSheet.getLastRow() - 1, TRIP_RECS_HEADERS.length).getValues();
    const toDelete = [];
    for (let i = 0; i < allRows.length; i++) {
      var recSrc = String(allRows[i][10]).trim();
      // The last AI batch, and any history suggestions still waiting (#260 5b); ones you added stay.
      if (tripRowIs_(allRows[i][1], allRows[i][TRIP_RECS_HEADERS.length - 1], tripKey) && (recSrc === 'ai' || (recSrc === 'history' && String(allRows[i][9]).trim() === 'pending'))) {
        toDelete.push(i + 2);
      }
    }
    toDelete.sort(function(a, b) { return b - a; });
    toDelete.forEach(function(rowNum) { recSheet.deleteRow(rowNum); });
  }

  // Write new recs
  const tz          = Session.getScriptTimeZone();
  const dateKey     = Utilities.formatDate(new Date(), tz, 'yyyyMMdd');
  // Seconds included so the frontend can tell one run's batch from the next.
  // When the browser's connection drops mid-generate it polls this tab to see
  // whether the server finished anyway, and detects "finished" by the stamp
  // changing — which minute-level precision couldn't distinguish for two runs
  // started inside the same minute.
  const generatedAt = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm:ss');
  let seq = 1;
  if (recSheet.getLastRow() >= 2) {
    recSheet.getRange(2, 1, recSheet.getLastRow() - 1, 1).getValues().forEach(function(r) {
      if (String(r[0]).indexOf('REC-' + dateKey) === 0) seq++;
    });
  }

  const newRows = [];
  var recTripId = (typeof tripIdCell_ === 'function' ? tripIdCell_(tripKey) : '');
  recsData.forEach(function(rec) {
    if (!rec.title) return;
    newRows.push([
      'REC-' + dateKey + '-' + String(seq++).padStart(3, '0'),
      tripKey,
      rec.date        || '',
      rec.type        || 'manual',
      rec.title       || '',
      rec.description || '',
      rec.rationale   || '',
      rec.priceRange  || '',
      rec.link        || '',
      'pending',
      noAiRecs ? 'history' : 'ai',
      generatedAt,
      rec.address     || '',
      recTripId,                  // Trip ID (#239)
    ]);
  });

  if (newRows.length > 0) {
    const startRow = recSheet.getLastRow() + 1;
    recSheet.getRange(startRow, 1, newRows.length, TRIP_RECS_HEADERS.length).setValues(newRows);
  }

  // What these suggestions were built from (GenerationInputs.js). Never fails the run.
  recordGenerationInputs_('discover', tripKey, discoverInputFactors_({
    destination:  destInfo,
    ports:        places.ports,
    startDate:    startDate,
    endDate:      endDate,
    weather:      weather,
    traits:       recTraits,
    briefing:     briefing,
    itinCount:    itinCount,
    lessons:      recsLessons,
    lessonsError: recsLessonsError,
  }), { weatherMode: weather.mode });

  return webGetRecommendations_({ parameter: { tripKey: tripKey } });
}

// ---- Ideas / Braindump (Issue #18) -----------------------------------------

function findIdeaRow_(id) {
  if (!id) throw new Error('Missing idea ID');
  const ss    = getSpreadsheet();
  const sheet = ss.getSheetByName(TABS.IDEAS);
  if (!sheet || sheet.getLastRow() < 2) throw new Error('Ideas sheet is empty');
  const numRows = sheet.getLastRow() - 1;
  const ids     = sheet.getRange(2, 1, numRows, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === String(id).trim()) {
      return { sheet: sheet, rowNum: i + 2 };
    }
  }
  throw new Error('Idea not found: ' + id);
}

function webGetIdeas_() {
  const ss    = getSpreadsheet();
  const sheet = ss.getSheetByName(TABS.IDEAS);
  if (!sheet || sheet.getLastRow() < 2) return { ok: true, ideas: [] };

  const numRows = sheet.getLastRow() - 1;
  const data    = sheet.getRange(2, 1, numRows, IDEA_HEADERS.length).getValues();
  const ideas   = [];

  data.forEach(function(row, idx) {
    const id = String(row[0] || '').trim();
    if (!id) return;
    ideas.push({
      row:       idx + 2,
      id:        id,
      dateAdded: formatDateVal_(row[1]),
      idea:      String(row[2] || '').trim(),
      category:  String(row[3] || '').trim(),
      tags:      String(row[4] || '').trim(),
      notes:     String(row[5] || '').trim(),
      status:    String(row[6] || 'New').trim(),
    });
  });

  return { ok: true, ideas: ideas };
}

function webAddIdea_(e) {
  const p        = e.parameter || {};
  const ideaText = (p.idea || '').trim();
  if (!ideaText) throw new Error('Idea text is required');
  const id = ideaAppend_(ideaText, p.category, p.tags, p.notes);
  return { ok: true, id: id, action: 'created' };
}

/**
 * Adds one row to the Ideas tab and returns its ID (IDEA-yyyyMMdd-NN). Shared by add_idea
 * and a flag kept as an idea (FlagsTasks.js), so every idea gets the same kind of ID.
 */
function ideaAppend_(text, category, tags, notes) {
  const sheet = getSpreadsheet().getSheetByName(TABS.IDEAS);
  if (!sheet) throw new Error('Ideas tab not found');

  // Generate ID: IDEA-YYYYMMDD-NN
  const tz       = Session.getScriptTimeZone();
  const today    = new Date();
  const dateStr  = Utilities.formatDate(today, tz, 'yyyyMMdd');
  const addedStr = Utilities.formatDate(today, tz, 'yyyy-MM-dd');

  let seq = 1;
  if (sheet.getLastRow() >= 2) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues()
      .forEach(function(r) { if (String(r[0] || '').indexOf('IDEA-' + dateStr) === 0) seq++; });
  }
  const ideaId = 'IDEA-' + dateStr + '-' + String(seq).padStart(2, '0');

  // IDEA_HEADERS: ID | Date Added | Idea | Category | Tags | Notes | Status
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, IDEA_HEADERS.length).setValues([[
    ideaId, addedStr, String(text || '').trim(),
    String(category || 'General').trim() || 'General',
    String(tags  || '').trim(),
    String(notes || '').trim(),
    'New',
  ]]);
  return ideaId;
}

function webUpdateIdea_(e) {
  const p     = e.parameter || {};
  const id    = (p.id || '').trim();
  const found = findIdeaRow_(id);

  // IDEA_HEADERS: ID(1) | Date Added(2) | Idea(3) | Category(4) | Tags(5) | Notes(6) | Status(7)
  if (p.idea     != null) found.sheet.getRange(found.rowNum, 3).setValue(p.idea.trim());
  if (p.category != null) found.sheet.getRange(found.rowNum, 4).setValue(p.category.trim());
  if (p.tags     != null) found.sheet.getRange(found.rowNum, 5).setValue(p.tags.trim());
  if (p.notes    != null) found.sheet.getRange(found.rowNum, 6).setValue(p.notes.trim());
  if (p.status   != null) found.sheet.getRange(found.rowNum, 7).setValue(p.status.trim());

  return { ok: true, id: id, action: 'updated' };
}

function webDeleteIdea_(e) {
  const id    = ((e.parameter && e.parameter.id) || '').trim();
  const found = findIdeaRow_(id);
  found.sheet.deleteRow(found.rowNum);
  return { ok: true, id: id, action: 'deleted' };
}

/**
 * Promotes an idea to a new open task in the Tasks tab.
 * Marks the idea Status = "Promoted".
 */
function webPromoteIdea_(e) {
  const p  = e.parameter || {};
  const id = (p.id || p.ideaId || '').trim();
  if (!id) throw new Error('Idea ID is required');

  // 1. Find the idea row
  const found    = findIdeaRow_(id);
  const ideaData = found.sheet.getRange(found.rowNum, 1, 1, IDEA_HEADERS.length).getValues()[0];
  // IDEA_HEADERS: ID(0) | Date Added(1) | Idea(2) | Category(3) | Tags(4) | Notes(5) | Status(6)
  const ideaText  = String(ideaData[2] || '').trim();
  const ideaNotes = String(ideaData[5] || '').trim();
  if (!ideaText) throw new Error('Idea text is empty for: ' + id);

  // 2. Create a task — pattern mirrors webAddTask_
  const taskSheet = getSpreadsheet().getSheetByName(TABS.TASKS);
  if (!taskSheet) throw new Error('Tasks tab not found');

  const tz       = Session.getScriptTimeZone();
  const today    = new Date();
  const dateStr  = Utilities.formatDate(today, tz, 'yyyyMMdd');
  const addedStr = Utilities.formatDate(today, tz, 'yyyy-MM-dd');

  // TASK_HEADERS: ID | Task | Added Date | Due Date | Status | Recurring | Notes | Flagged | Completed
  const taskId = veraLocked_(function() {
    const id = taskNextId_(taskSheet, dateStr);
    taskSheet.getRange(taskSheet.getLastRow() + 1, 1, 1, TASK_HEADERS.length)
      .setValues([[id, ideaText, addedStr, '', 'Open', '', ideaNotes, '', '']]);
    return id;
  });

  // 3. Mark idea as Promoted
  found.sheet.getRange(found.rowNum, 7).setValue('Promoted'); // Col G = Status

  return { ok: true, ideaId: id, taskId: taskId, action: 'promoted' };
}

/**
 * Graduates a Thought-status idea into a proper Idea by setting its
 * status to 'New' and assigning a category. Used during chat triage.
 */
function webShelveThought_(e) {
  const p        = e.parameter || {};
  const id       = (p.id || p.ideaId || '').trim();
  const category = (p.category || 'General').trim();
  if (!id) throw new Error('Idea ID is required');

  const found = findIdeaRow_(id);
  found.sheet.getRange(found.rowNum, 4).setValue(category); // Col D = Category
  found.sheet.getRange(found.rowNum, 7).setValue('New');    // Col G = Status
  return { ok: true, id: id, category: category, action: 'shelved' };
}

// ---- Chat ------------------------------------------------------------------

/**
 * Chat handler — accepts both GET (text-only, existing path) and POST (with optional image).
 * @param {Object} source - Either the Apps Script event `e` (GET) or a parsed POST body object
 */
function webProcessChat_(source) {
  // GET: params are in source.parameter; POST: params are top-level on the body object
  const message       = source.message       || (source.parameter && source.parameter.message)  || '';
  const sessionId     = source.session       || (source.parameter && source.parameter.session)  || 'dashboard';
  const imageBase64   = source.imageBase64   || null;
  const imageMimeType = source.imageMimeType || null;
  // Issue #158: Log chat session type to #vera-logs
  try {
    const src   = source.source || (source.parameter && source.parameter.source) || 'dashboard';
    const label = src === 'dashboard' ? 'dashboard (Ahmed)' : src === 'dashboard-lite' ? 'dashboard-lite (Victoria)' : src;
    sendSlackLog_('\ud83d\udcac Chat \u2014 ' + label);
  } catch (logErr) { /* non-fatal */ }
  return processChat_(message, sessionId, imageBase64, imageMimeType);
}

// ============================================================
// UTILITIES
// ============================================================

// ---- Goals (Yearly Goals Kanban) -------------------------------------------

function webGetGoals_() {
  const goals = getGoals_();
  return { ok: true, count: goals.length, goals: goals };
}

function webAddGoal_(e) {
  const p = e.parameter || {};
  const goal = createGoal_(
    p.title || '',
    p.description || '',
    p.status || 'To Do',
    p.category || '',
    p.year || '',
    p.notes || ''
  );
  return { ok: true, goal: goal };
}

function webUpdateGoal_(e) {
  const p  = e.parameter || {};
  const id = (p.id || '').trim();
  if (!id) throw new Error('Goal ID is required');

  const fields = {};
  ['title', 'description', 'status', 'category', 'year', 'progress', 'notes'].forEach(function(k) {
    if (p[k] != null) fields[k] = p[k];
  });

  const updated = updateGoal_(id, fields);
  if (!updated) return { ok: false, error: 'Goal not found: ' + id };
  return { ok: true, goal: updated };
}

function webDeleteGoal_(e) {
  const id = ((e.parameter && e.parameter.id) || '').trim();
  if (!id) throw new Error('Goal ID is required');
  const deleted = deleteGoal_(id);
  return { ok: deleted, id: id, action: 'deleted' };
}

// ---- Countries Visited (Issue #74) -----------------------------------------

function webGetCountries_() {
  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.COUNTRIES);
  if (!sheet || sheet.getLastRow() < 2) return { ok: true, entries: [] };
  var rows    = sheet.getDataRange().getValues();
  var headers = rows[0];
  var entries = rows.slice(1)
    .filter(function(r) { return r[0] !== ''; })
    .map(function(r) {
      var obj = {};
      headers.forEach(function(h, i) { obj[h] = r[i]; });
      return obj;
    });
  return { ok: true, entries: entries };
}

function webAddCountry_(e) {
  var p         = e.parameter || {};
  var country   = (p.country   || '').trim();
  var city      = (p.city      || '').trim();
  var year      = parseInt(p.year,  10) || new Date().getFullYear();
  var traveller = (p.traveller || 'Both').trim();
  var tripKey   = (p.tripKey   || '').trim();
  var notes     = (p.notes     || '').trim();
  var occasion  = (p.occasion  || '').trim();
  if (!country) throw new Error('Country is required.');
  var sheet = plCountriesSheet_();   // Places.js: adds the Occasion header to an older tab
  var id = 'c_' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('_') : '');
  sheet.appendRow([id, country, city, year, traveller, tripKey, notes, occasion]);
  return { ok: true, entry: { ID: id, Country: country, City: city, Year: year,
                               Traveller: traveller, 'Trip Key': tripKey, Notes: notes, Occasion: occasion } };
}

function webDeleteCountry_(e) {
  var id    = ((e.parameter && e.parameter.id) || '').trim();
  if (!id) throw new Error('Country entry ID is required.');
  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.COUNTRIES);
  if (!sheet || sheet.getLastRow() < 2) return { ok: false, error: 'Entry not found.' };
  var rows = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === id) {
      sheet.deleteRow(i + 1);
      return { ok: true, id: id, action: 'deleted' };
    }
  }
  return { ok: false, error: 'Entry not found: ' + id };
}

// ---- Bucket List (Travel wishlist) -----------------------------------------

function webGetBucketList_() {
  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.BUCKET_LIST);
  if (!sheet || sheet.getLastRow() < 2) return { ok: true, entries: [] };
  var rows    = sheet.getDataRange().getValues();
  var headers = rows[0];
  var entries = rows.slice(1)
    .filter(function(r) { return r[0] !== ''; })
    .map(function(r) {
      var obj = {};
      headers.forEach(function(h, i) { obj[h] = r[i]; });
      return obj;
    });
  return { ok: true, entries: entries };
}

function webAddBucketItem_(e) {
  var p          = e.parameter || {};
  var country    = (p.country    || '').trim();
  var city       = (p.city       || '').trim();
  var targetYear = parseInt(p.targetYear, 10) || '';
  var traveller  = (p.traveller  || 'Both').trim();
  var stars      = parseInt(p.stars, 10) || '';
  var dreamTrip  = (p.dreamTrip  || '').trim();
  var notes      = (p.notes      || '').trim();
  var occasion   = (p.occasion   || '').trim();
  if (!country) throw new Error('Country is required.');
  var sheet = plBucketSheet_();   // Places.js: adds Occasion and Trip Idea to an older tab
  var id = 'b_' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('_') : '');
  var bestMonths = typeof bpMonthsText_ === 'function' ? bpMonthsText_(bpMonths_(p.bestMonths || '')) : '';
  sheet.appendRow([id, country, city, targetYear, traveller, stars, dreamTrip, notes, '', occasion, '', bestMonths]);
  return { ok: true, entry: { ID: id, Country: country, City: city,
    'Target Year': targetYear, Traveller: traveller, Stars: stars,
    'Dream Trip': dreamTrip, Notes: notes, Visited: '', Occasion: occasion, 'Trip Idea': '' } };
}

function webUpdateBucketItem_(e) {
  var p  = e.parameter || {};
  var id = (p.id || '').trim();
  if (!id) throw new Error('Bucket item ID is required.');
  var ss    = getSpreadsheet();
  var sheet = plBucketSheet_();
  if (!sheet || sheet.getLastRow() < 2) return { ok: false, error: 'Entry not found.' };
  var rows    = sheet.getDataRange().getValues();
  var headers = rows[0].map(function(h) { return String(h).trim(); });
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === id) {
      // Update only the fields present in params
      if (p.visited !== undefined) {
        var visitedCol = headers.indexOf('Visited');
        if (visitedCol >= 0) sheet.getRange(i + 1, visitedCol + 1).setValue(p.visited);
      }
      if (p.stars !== undefined) {
        var starsCol = headers.indexOf('Stars');
        if (starsCol >= 0) sheet.getRange(i + 1, starsCol + 1).setValue(parseInt(p.stars, 10) || '');
      }
      // #228: the rest of a place, by header, only the fields sent
      [['occasion', 'Occasion'], ['notes', 'Notes'], ['city', 'City'], ['traveller', 'Traveller'], ['dreamTrip', 'Dream Trip'], ['targetYear', 'Target Year'], ['bestMonths', 'Best Months']].forEach(function(f) {
        if (p[f[0]] === undefined) return;
        var col = headers.indexOf(f[1]);
        if (col >= 0) sheet.getRange(i + 1, col + 1).setValue(f[0] === 'targetYear' ? (parseInt(p.targetYear, 10) || '') : f[0] === 'bestMonths' ? bpMonthsText_(bpMonths_(p.bestMonths)) : String(p[f[0]]).trim());
      });
      return { ok: true, id: id };
    }
  }
  return { ok: false, error: 'Entry not found: ' + id };
}

function webDeleteBucketItem_(e) {
  var id = ((e.parameter && e.parameter.id) || '').trim();
  if (!id) throw new Error('Bucket item ID is required.');
  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.BUCKET_LIST);
  if (!sheet || sheet.getLastRow() < 2) return { ok: false, error: 'Entry not found.' };
  var rows = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === id) {
      sheet.deleteRow(i + 1);
      return { ok: true, id: id, action: 'deleted' };
    }
  }
  return { ok: false, error: 'Entry not found: ' + id };
}

// ---- Flight Status (Issue #66) ---------------------------------------------

/**
 * Returns the flight_status object from metadata for every flight item in a trip.
 * GET ?action=flight_statuses&tripKey=ENCODED_TRIP_KEY
 * Response: { ok: true, statuses: { itemId: { status, dep_scheduled, ... }, ... } }
 */
function webGetFlightStatuses_(e) {
  var tripKey = (e.parameter && e.parameter.tripKey) || '';
  if (!tripKey) return { ok: false, error: 'Missing tripKey' };
  var sheet    = getSpreadsheet().getSheetByName(TABS.ITINERARY);
  var statuses = {};
  var tz       = Session.getScriptTimeZone();
  var now      = Date.now();
  var gapMin   = flightPollGapMin_(getConfigValues());   // FlightStatus.js

  /**
   * Issue #138: attaches freshness so the client can render "Not live" rather
   * than a confident value. The staleness threshold tracks the polling cadence
   * the flight should be on, so a flight 30 minutes out goes stale far sooner
   * than one two days away.
   */
  function withFreshness(statusObj, depMs) {
    var minsUntilDep = isNaN(depMs) ? 9999 : (depMs - now) / 60000;
    var staleAfter   = flightStaleAfterMin_(minsUntilDep, gapMin);
    var fresh        = freshnessOf_(statusObj.lastChecked, staleAfter);
    return Object.assign({}, statusObj, {
      freshness:     fresh.state,      // 'live' | 'aging' | 'stale'
      freshnessLabel: fresh.label,     // 'Live' | 'Aging' | 'Not live'
      ageMinutes:    fresh.ageMin,
      ageText:       fresh.ageText,
      staleAfterMin: staleAfter,
      lastCheckedIso: statusObj.lastChecked
        ? Utilities.formatDate(new Date(statusObj.lastChecked), tz, "yyyy-MM-dd'T'HH:mm:ssXXX")
        : null,
    });
  }

  // Phase 1: Itinerary sheet rows (manually added or CSV-imported flights)
  if (sheet) {
    var rows = sheet.getDataRange().getValues();
    for (var i = 1; i < rows.length; i++) {
      if (!tripRowIs_(rows[i][1], rows[i][ITINERARY_HEADERS.length - 1], tripKey)) continue;   // col B = Trip Key; its Trip ID decides when it has one
      if (String(rows[i][2] || '').trim() !== 'flight') continue;  // col C = Type
      var id   = String(rows[i][0] || '');                         // col A = ID
      var meta = {};
      try { meta = JSON.parse(String(rows[i][9] || '{}') || '{}'); } catch(e_) {}
      if (!meta.flight_status) continue;

      var rDateRaw = rows[i][4];
      var rDate    = (rDateRaw instanceof Date)
        ? Utilities.formatDate(rDateRaw, tz, 'yyyy-MM-dd')
        : String(rDateRaw || '').trim();
      var rTimeRaw = rows[i][5];
      var rTime    = (rTimeRaw instanceof Date)
        ? Utilities.formatDate(rTimeRaw, tz, 'HH:mm')
        : String(rTimeRaw || '').trim();

      statuses[id] = withFreshness(
        meta.flight_status,
        new Date(rDate + 'T' + (rTime || '00:00') + ':00').getTime()
      );
    }
  }

  // Phase 2: Calendar-sourced flight statuses stored in Script Properties cache.
  // These are flights that came from Google Calendar (not the Itinerary sheet),
  // keyed by the same CAL-xxx IDs assigned in webGetItinerary_().
  var calCache = getCalFlightStatusCache_();
  for (var calId in calCache) {
    var entry = calCache[calId];
    if (entry && entry.tripKey === tripKey && entry.status) {
      var cTime = entry.time || entry.status.dep_scheduled || '00:00';
      statuses[calId] = withFreshness(
        entry.status,
        entry.date ? new Date(entry.date + 'T' + cTime + ':00').getTime() : NaN
      );
    }
  }

  // Source-level health, so the client can show one banner rather than
  // decorating every row when the provider itself is down.
  var health = getApiHealth_('aviationstack');

  return {
    ok:       true,
    statuses: statuses,
    sourceHealth: {
      aviationstack: {
        healthy:             health.healthy,
        consecutiveFailures: health.consecutiveFailures,
        lastError:           health.lastError,
        lastSuccessAgo:      health.lastSuccess ? formatAge_(now - health.lastSuccess) : null,
      },
    },
  };
}

/**
 * Force-polls AviationStack for all flights in the given trip, bypassing
 * rate limiting and window guards. Writes fresh status to the sheet, then
 * returns the updated statuses immediately.
 * GET ?action=force_flight_statuses&tripKey=ENCODED_TRIP_KEY
 */
function webForceFlightStatuses_(e) {
  var tripKey = (e.parameter && e.parameter.tripKey) || '';
  if (!tripKey) return { ok: false, error: 'Missing tripKey' };
  try {
    var ran = checkFlightStatuses_(true, tripKey) || {};
    var result = webGetFlightStatuses_(e);
    // Why nothing was looked up, when nothing was: the plan's month is used, a backoff
    // is on, or each flight was tried a few minutes ago (the ↺ toast says which).
    if (result && typeof result === 'object') {
      result.skippedWhy = ran.budget ? 'budget' : ran.paused ? 'paused' : (ran.recent && !ran.polled && !ran.errors) ? 'recent' : '';
      if (ran.paused) result.pausedUntil = new Date(ran.paused).toISOString();
      if (ran.budget) { result.lookupsUsed = ran.used; result.lookupsBudget = ran.budget; }
    }
    return result;
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// ---- Shared Interest Ledger (Issue #28) ------------------------------------

function webGetInterests_() {
  const interests = getSharedInterestLedger_();
  return { ok: true, count: interests.length, interests: interests };
}

function webAddInterest_(e) {
  const p        = e.parameter || {};
  const person   = (p.person   || 'Ahmed').trim();
  const interest = (p.interest || '').trim();
  const category = (p.category || 'Other').trim();
  const notes    = (p.notes    || '').trim();
  if (!interest) throw new Error('Interest text is required.');
  const created = createInterest_(person, interest, category, 'Manual', notes);
  return { ok: true, interest: created };
}

function webDeleteInterest_(e) {
  const id = ((e.parameter && e.parameter.id) || '').trim();
  if (!id) throw new Error('Interest ID is required.');
  const archived = deleteInterest_(id);
  return { ok: archived, id: id, action: 'archived' };
}

function formatDateVal_(val) {
  if (!val || val === '') return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return String(val);
}

// ---- Email Parser — Confirm Pending Enrichment (Issue #98) ------------------

/**
 * Confirms a held email enrichment match and writes it to the Itinerary row.
 * GET ?action=confirm_enrich&messageId=<gmail_message_id>&token=<VERA_WEB_TOKEN>
 * Called from the dashboard when the user approves a "confirm match" flag.
 */
function webConfirmEnrich_(e) {
  var messageId = (e.parameter && e.parameter.messageId) || '';
  if (!messageId) return { ok: false, error: 'messageId required' };
  return confirmPendingEnrichment_(messageId);
}

// ---- Morning Routine AI Generation (Issue #101) ----------------------------

/**
 * Calls Claude to generate a personalized morning routine checklist.
 * Writes VERA-sourced items to the Morning Routine sheet tab (replacing
 * any previous VERA items), preserving manually-added items.
 * GET ?action=generate_morning_routine&token=<VERA_WEB_TOKEN>
 * Returns: { ok: true, items: [...] } — full updated list from sheet
 */
function webGenerateMorningRoutine_(e) {
  // Routine.js: one list at a time (Weekday by default); VERA's earlier items on that list are
  // replaced, yours stay, and the other list is untouched.
  var list = mrList_(((e && e.parameter) || {}).list) || 'Weekday';
  var prompt = mrPrompt_(list);
  var generatedTexts = callClaudeJson_(prompt, []);
  if (!Array.isArray(generatedTexts)) generatedTexts = [];
  if (generatedTexts.length === 0) return { ok: false, error: 'Claude returned no items' };

  var sheet = getSpreadsheet().getSheetByName(TABS.MORNING_ROUTINE);
  if (!sheet) throw new Error('Morning Routine tab not found — run createSheetTabs() first');

  mrEnsureListCol_(sheet);
  // Delete VERA's earlier rows on this list (an old VERA row with no list counts as Weekday),
  // bottom-to-top to keep row indices valid.
  if (sheet.getLastRow() > 1) {
    var allRows = sheet.getRange(2, 1, sheet.getLastRow() - 1, MR_OWNER_COL_).getValues(), who = mrWho_();
    for (var i = allRows.length - 1; i >= 0; i--) {
      if (String(allRows[i][2] || '') === 'vera' && (mrList_(allRows[i][MR_LIST_COL_ - 1]) || 'Weekday') === list && mrOwnerOf_(allRows[i][MR_OWNER_COL_ - 1]) === who) sheet.deleteRow(i + 2);
    }
  }

  // Shift sort orders of remaining manual items to make room at top for vera items
  var veraCount = generatedTexts.length;
  if (sheet.getLastRow() > 1) {
    var manualCount = sheet.getLastRow() - 1;
    var sorts = sheet.getRange(2, 4, manualCount, 1).getValues();
    for (var j = 0; j < sorts.length; j++) {
      sheet.getRange(j + 2, 4).setValue((parseInt(sorts[j][0], 10) || 0) + veraCount);
    }
  }

  // Append new vera items with sort orders 1..veraCount (displayed before manual items)
  var tz        = Session.getScriptTimeZone();
  var dateStr   = Utilities.formatDate(new Date(), tz, 'yyyyMMdd');
  var addedDate = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  generatedTexts.forEach(function(text, idx) {
    var itemId = 'ROUTINE-' + dateStr + (list === 'Weekend' ? 'W' : list === 'Evening' ? 'E' : 'V') + (mrIsOwner_() ? '' : 'X') + '-' + String(idx).padStart(2, '0');
    sheet.getRange(sheet.getLastRow() + 1, 1, 1, MR_OWNER_COL_)
         .setValues([[itemId, text, 'vera', idx + 1, false, '', addedDate, list, mrIsOwner_() ? '' : mrWho_()]]);
  });

  return webGetMorningRoutine_(); // Return full updated list sorted by Sort
}

// ============================================================
// MORNING ROUTINE — Sheet-backed checklist (cross-device)
// ============================================================

/**
 * Returns all morning routine items sorted by Sort order.
 * GET ?action=morning_routine
 */
function webGetMorningRoutine_() {
  // Routine.js (#310): only the viewer's own items, plus today's set, the start times and "Also today".
  var who = mrWho_(), tz = Session.getScriptTimeZone(), todayIso = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var cfg = {}; try { cfg = getConfigValues(); } catch (err) {}
  var extra = { who: who, today: mrTodayFor_(new Date()), starts: mrStarts_(cfg, who), alsoToday: [] };
  try { extra.alsoToday = mrAlsoToday_(who, mrIsOwner_(), todayIso); } catch (err) { Logger.log('mrAlsoToday_: ' + err.message); }
  var sheet = getSpreadsheet().getSheetByName(TABS.MORNING_ROUTINE);
  if (!sheet || sheet.getLastRow() < 2) return Object.assign({ ok: true, items: [] }, extra);
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, Math.min(MR_OWNER_COL_, sheet.getMaxColumns())).getValues();   // + List, Owner (Routine.js)
  var items = rows
    .filter(function(r) { return String(r[0] || '').trim() !== '' && mrOwnerOf_(r[MR_OWNER_COL_ - 1]) === who; })
    .map(function(r) {
      return {
        id:        String(r[0]),
        text:      String(r[1]),
        source:    String(r[2] || 'manual'),
        sort:      parseInt(r[3], 10) || 0,
        checked:   r[4] === true || String(r[4]).toLowerCase() === 'true',
        checkedAt: String(r[5] || ''),
        addedDate: String(r[6] || ''),
        list:      mrList_(r[MR_LIST_COL_ - 1]),
      };
    })
    .sort(function(a, b) { return a.sort - b.sort; });
  return Object.assign({ ok: true, items: items }, extra);
}

/**
 * Toggles the checked state of a single morning routine item.
 * GET ?action=morning_routine_toggle&id=ROUTINE-...
 */
function webToggleMorningRoutineItem_(e) {
  var id    = (e.parameter && e.parameter.id) || '';
  var found = findMorningRoutineRow_(id);
  if (!mrMine_(found)) return { ok: false, error: 'That isn’t on your routine.' };
  var curr  = found.sheet.getRange(found.rowNum, 5).getValue();
  var nowOn = !(curr === true || String(curr).toLowerCase() === 'true');
  var ts    = nowOn
    ? Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd'T'HH:mm:ss")
    : '';
  found.sheet.getRange(found.rowNum, 5).setValue(nowOn);
  found.sheet.getRange(found.rowNum, 6).setValue(ts);
  return { ok: true, id: id, checked: nowOn };
}

/**
 * Adds a new manual item to the morning routine.
 * GET ?action=morning_routine_add&text=...&source=manual
 */
function webAddMorningRoutineItem_(e) {
  var text   = ((e.parameter && e.parameter.text)   || '').trim();
  var source =  (e.parameter && e.parameter.source) || 'manual';
  var list   = mrList_(e.parameter && e.parameter.list);   // Routine.js: '' shows on both
  if (!text) throw new Error('Item text is required');
  var sheet = getSpreadsheet().getSheetByName(TABS.MORNING_ROUTINE);
  if (!sheet) throw new Error('Morning Routine tab not found');
  var tz      = Session.getScriptTimeZone();
  var dateStr = Utilities.formatDate(new Date(), tz, 'yyyyMMdd');
  // Generate unique ID
  var seq = 0;
  if (sheet.getLastRow() > 1) {
    var existingIds = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
    existingIds.forEach(function(r) { if (String(r[0]).indexOf('ROUTINE-' + dateStr) === 0) seq++; });
  }
  var itemId = 'ROUTINE-' + dateStr + '-' + String(seq).padStart(2, '0');
  // Sort order: append at end (higher number = shown later)
  var maxSort = 0;
  if (sheet.getLastRow() > 1) {
    var sorts = sheet.getRange(2, 4, sheet.getLastRow() - 1, 1).getValues();
    sorts.forEach(function(r) { var n = parseInt(r[0], 10) || 0; if (n > maxSort) maxSort = n; });
  }
  var addedDate = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  mrEnsureListCol_(sheet);
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, MR_OWNER_COL_)
       .setValues([[itemId, text, source, maxSort + 1, false, '', addedDate, list, mrIsOwner_() ? '' : mrWho_()]]);
  return { ok: true, id: itemId, action: 'added', list: list };
}

/**
 * Deletes a morning routine item by ID.
 * GET ?action=morning_routine_delete&id=ROUTINE-...
 */
function webDeleteMorningRoutineItem_(e) {
  var found = findMorningRoutineRow_((e.parameter && e.parameter.id) || '');
  if (!mrMine_(found)) return { ok: false, error: 'That isn’t on your routine.' };
  found.sheet.deleteRow(found.rowNum);
  return { ok: true, action: 'deleted' };
}

/**
 * Moves a morning routine item up (dir=-1) or down (dir=1) by swapping Sort values.
 * GET ?action=morning_routine_move&id=ROUTINE-...&dir=-1
 */
function webMoveMorningRoutineItem_(e) {
  var id  = (e.parameter && e.parameter.id)  || '';
  var dir = parseInt((e.parameter && e.parameter.dir) || '0', 10);
  if (!id || dir === 0) throw new Error('Missing id or dir');
  var sheet = getSpreadsheet().getSheetByName(TABS.MORNING_ROUTINE);
  if (!sheet || sheet.getLastRow() < 2) return { ok: true, action: 'no_change' };
  var numRows = sheet.getLastRow() - 1;
  var data    = sheet.getRange(2, 1, numRows, Math.min(MR_OWNER_COL_, sheet.getMaxColumns())).getValues(); // [ID, Item, Source, Sort, …, List, Owner]
  var mover   = mrWho_();
  data = data.filter(function(r) { return mrOwnerOf_(r[MR_OWNER_COL_ - 1]) === mover; });   // #310: only your own items swap
  // Routine.js: moving within a list swaps with the next item shown on that list.
  var onList = (e.parameter && e.parameter.list) || '';
  if (onList) data = data.filter(function(r) { return mrInList_(r[MR_LIST_COL_ - 1], onList); });
  data.sort(function(a, b) { return (parseInt(a[3], 10) || 0) - (parseInt(b[3], 10) || 0); });
  var idx = -1;
  for (var i = 0; i < data.length; i++) { if (String(data[i][0]) === id) { idx = i; break; } }
  if (idx === -1) throw new Error('Item not found: ' + id);
  var swapIdx = idx + dir;
  if (swapIdx < 0 || swapIdx >= data.length) return { ok: true, action: 'no_change' };
  // Swap Sort values between the two items
  var thisFound = findMorningRoutineRow_(String(data[idx][0]));
  var swapFound = findMorningRoutineRow_(String(data[swapIdx][0]));
  var thisSort  = parseInt(data[idx][3],    10) || 0;
  var swapSort  = parseInt(data[swapIdx][3],10) || 0;
  thisFound.sheet.getRange(thisFound.rowNum, 4).setValue(swapSort);
  swapFound.sheet.getRange(swapFound.rowNum, 4).setValue(thisSort);
  return { ok: true, action: 'moved' };
}

/**
 * Finds the sheet row number for a morning routine item by ID.
 * @returns {{ sheet: Sheet, rowNum: number }}
 */
/** Routine.js (#310): is a found row the viewer's own item? */
function mrMine_(found) {
  var cell = found.sheet.getMaxColumns() >= MR_OWNER_COL_ ? found.sheet.getRange(found.rowNum, MR_OWNER_COL_).getValue() : '';
  return mrOwnerOf_(cell) === mrWho_();
}

function findMorningRoutineRow_(id) {
  if (!id) throw new Error('Missing routine item ID');
  var sheet = getSpreadsheet().getSheetByName(TABS.MORNING_ROUTINE);
  if (!sheet || sheet.getLastRow() < 2) throw new Error('Morning Routine tab is empty');
  var ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === String(id).trim()) return { sheet: sheet, rowNum: i + 2 };
  }
  throw new Error('Routine item not found: ' + id);
}

// ---- Gym Log (Issue #97) ---------------------------------------------------

function webGetGymLog_() {
  return { ok: true, sessions: getGymLog_(), target: wkTarget_(getConfigValues()) };   // Workouts.js: the weekly target
}

function webLogGymAttend_(e, attended) {
  var id = ((e.parameter && e.parameter.id) || '').trim();
  if (!id) throw new Error('id is required');
  return logGymAttendance_(id, attended);
}

/**
 * Logs attendance on the most recent gym session that has no answer yet.
 * Called from Slack evening check-in button handlers (no session id needed).
 * @param {string} attended  'Yes' or 'No'
 */
function webGymAttendLatest_(attended) {
  var sessions = getGymLog_();
  // Find the most recent session with no attendance logged
  var open = sessions.filter(function(s) { return !s.attended; });
  if (!open.length) {
    Logger.log('webGymAttendLatest_: no open gym sessions to log');
    return { ok: false, error: 'no open sessions' };
  }
  // Sort descending by date, take the latest
  open.sort(function(a, b) { return b.date > a.date ? 1 : b.date < a.date ? -1 : 0; });
  return logGymAttendance_(open[0].id, attended);
}

// ── Habits / Year in Review (Issue #179) ──────────────────────

function webGetYearReview_(e) {
  try {
    var year = parseInt((e.parameter && e.parameter.year) || new Date().getFullYear(), 10);
    var result = getYearReview_(year);
    return Object.assign({ ok: true }, result);
  } catch (err) {
    Logger.log('webGetYearReview_ error: ' + err.message + '\n' + err.stack);
    return { ok: false, error: 'year_review: ' + err.message };
  }
}

function webAddHabit_(e) {
  var b = parseBody_(e);
  if (!b.name) return { ok: false, error: 'name required' };
  return addHabit_(b.name, b.cadence, b.color, b.notes);
}

function webUpdateHabit_(e) {
  var b = parseBody_(e);
  if (!b.id) return { ok: false, error: 'id required' };
  var fields = {};
  if (b.name    !== undefined) fields.Name    = b.name;
  if (b.cadence !== undefined) fields.Cadence = b.cadence;
  if (b.color   !== undefined) fields.Color   = b.color;
  if (b.active  !== undefined) fields.Active  = b.active;
  if (b.notes   !== undefined) fields.Notes   = b.notes;
  return updateHabit_(b.id, fields);
}

function webDeleteHabit_(e) {
  var b = parseBody_(e);
  if (!b.id) return { ok: false, error: 'id required' };
  return deleteHabit_(b.id);
}

function webLogHabit_(e) {
  var b = parseBody_(e);
  if (!b.habitId) return { ok: false, error: 'habitId required' };
  if (!b.date)    return { ok: false, error: 'date required' };
  return logHabitCompletion_(b.habitId, b.date, b.notes || '');
}

function webUnlogHabit_(e) {
  var b = parseBody_(e);
  if (!b.habitId) return { ok: false, error: 'habitId required' };
  if (!b.date)    return { ok: false, error: 'date required' };
  return unlogHabitCompletion_(b.habitId, b.date);
}

// ── Purchase History (Issue #111) ─────────────────────────────

function webGetPurchaseHistory_() {
  return { ok: true, items: getPurchaseStats_() };
}

function webLogPurchaseRun_(e) {
  var storeId   = ((e.parameter && e.parameter.storeId) || '').trim();
  var rawItems  = ((e.parameter && e.parameter.items)   || '[]').trim();
  if (!storeId) throw new Error('storeId is required');
  var itemTexts = JSON.parse(rawItems);
  if (!Array.isArray(itemTexts) || !itemTexts.length) throw new Error('items must be a non-empty JSON array');
  return logPurchaseRun_(storeId, itemTexts);
}

function webGetPurchaseSuggestions_() {
  var cfg  = getConfigValues();
  var days = parseInt(cfg['pantry_restock_days_ahead'] || '7', 10) || 7;
  return { ok: true, suggestions: getItemsDue_(days) };
}

// ============================================================
// PRESCRIPTIONS (Issue #116)
// ============================================================

function webGetPrescriptions_() {
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.PRESCRIPTIONS);
  if (!sheet) return { ok: true, prescriptions: [] };
  var rows = sheet.getDataRange().getValues();
  if (rows.length <= 1) return { ok: true, prescriptions: [] };

  var prescriptions = [], tzRx = Session.getScriptTimeZone();
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r[0]) continue; // skip empty rows
    prescriptions.push({
      row:        i + 1,
      id:         r[0]  || '',
      person:     r[1]  || '',
      medication: r[2]  || '',
      dosage:     r[3]  || '',
      frequency:  r[4]  || '',
      doctor:     r[5]  || '',
      pharmacy:   r[6]  || '',
      rxNumber:   r[7]  || '',
      lastFilled: rxYmd_(r[8], tzRx) || (r[8] || ''),   // Rx.js: dates as yyyy-MM-dd
      refillDate: rxYmd_(r[9], tzRx) || (r[9] || ''),
      daysSupply: r[10] || '',
      active:     r[11] || 'Yes',
      notes:      r[12] || '',
    });
  }

  // Sort: active first, then by refill date ascending (no refill date last)
  prescriptions.sort(function(a, b) {
    var aActive = (a.active === 'Yes') ? 0 : 1;
    var bActive = (b.active === 'Yes') ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;
    if (!a.refillDate && !b.refillDate) return 0;
    if (!a.refillDate) return 1;
    if (!b.refillDate) return -1;
    return new Date(a.refillDate) - new Date(b.refillDate);
  });

  return { ok: true, prescriptions: prescriptions };
}

function webAddPrescription_(e) {
  var p          = (e && e.parameter) ? e.parameter : {};
  var medication = (p.medication || '').trim();
  if (!medication) throw new Error('medication is required');

  var id = 'RX-' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('-') : '');
  var row = [
    id,
    (p.person     || 'Ahmed').trim(),
    medication,
    (p.dosage     || '').trim(),
    (p.frequency  || '').trim(),
    (p.doctor     || '').trim(),
    (p.pharmacy   || '').trim(),
    (p.rxNumber   || '').trim(),
    (p.lastFilled || '').trim(),
    (p.refillDate || '').trim(),
    (p.daysSupply || '').trim(),
    (p.active     || 'Yes').trim(),
    (p.notes      || '').trim(),
  ];

  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.PRESCRIPTIONS);
  sheet.appendRow(row);
  return { ok: true, id: id };
}

function webUpdatePrescription_(e) {
  var p  = (e && e.parameter) ? e.parameter : {};
  var id = (p.id || '').trim();
  if (!id) throw new Error('id is required');

  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.PRESCRIPTIONS);
  var rows  = sheet.getDataRange().getValues();

  for (var i = 1; i < rows.length; i++) {
    if (rows[i][0] === id) {
      var rowNum = i + 1;
      // Only overwrite columns that were explicitly provided
      var fieldMap = {
        person:     2,  // col B → index 1 → column 2
        medication: 3,
        dosage:     4,
        frequency:  5,
        doctor:     6,
        pharmacy:   7,
        rxNumber:   8,
        lastFilled: 9,
        refillDate: 10,
        daysSupply: 11,
        active:     12,
        notes:      13,
      };
      for (var key in fieldMap) {
        if (p[key] != null) {
          sheet.getRange(rowNum, fieldMap[key]).setValue(p[key].toString().trim());
        }
      }
      return { ok: true };
    }
  }
  throw new Error('Prescription not found: ' + id);
}

function webDeletePrescription_(e) {
  var p  = (e && e.parameter) ? e.parameter : {};
  var id = (p.id || '').trim();
  if (!id) throw new Error('id is required');

  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.PRESCRIPTIONS);
  var rows  = sheet.getDataRange().getValues();

  for (var i = 1; i < rows.length; i++) {
    if (rows[i][0] === id) {
      sheet.deleteRow(i + 1);
      return { ok: true, action: 'deleted' };
    }
  }
  throw new Error('Prescription not found: ' + id);
}

// ============================================================
// CREDIT CARD HUB (Issues #115 + #117)
// ============================================================

function webGetCards_() {
  var ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);

  function readSheet(tabKey) {
    var s = ss.getSheetByName(TABS[tabKey]);
    if (!s || s.getLastRow() < 2) return [];
    return s.getRange(2, 1, s.getLastRow() - 1, s.getLastColumn()).getValues();
  }

  // --- Credit Cards ---
  var cardRows = readSheet('CREDIT_CARDS');
  var cards = cardRows.filter(function(r) { return r[0]; }).map(function(r) {
    return {
      id:              String(r[0]  || ''),
      cardName:        String(r[1]  || ''),
      issuer:          String(r[2]  || ''),
      last4:           String(r[3]  || ''),
      annualFee:       r[4]  !== '' ? Number(r[4])  : null,
      dueDay:          r[5]  !== '' ? Number(r[5])  : null,
      lastUsed:        String(r[6]  || ''),
      owner:           String(r[7]  || 'Ahmed'),
      authUser:        String(r[8]  || ''),
      active:          String(r[9]  || 'Yes'),
      statementCredit: String(r[10] || ''),
      notes:           String(r[11] || ''),
      // Guards undefined as well as '': on a sheet that predates the Credit
      // Limit header, readSheet reads getLastColumn() columns and r[12] comes
      // back undefined. The `!== ''` shape used above would make that NaN.
      creditLimit:     (r[12] == null || r[12] === '') ? null : Number(r[12]),
      // A BOOLEAN WITH BLANK MEANING FALSE, not active's default-to-'Yes'. This is
      // what the cheat sheet's International Travel row filters on, and the costs are
      // asymmetric: a card wrongly offered for a purchase abroad costs ~3% of it,
      // while a card wrongly withheld costs a tick in a box. So an unset, absent or
      // unrecognised value reads as "do not offer this one" — same shape as the Card
      // Perks needsReview/autopay flags.
      noFxFee:         String(r[13] == null ? '' : r[13]).trim().toLowerCase() === 'yes',
      // Whether anyone has ANSWERED the question, which is not the same as the answer.
      // An unset cell and an explicit 'No' both read noFxFee === false on purpose, but
      // the card tracker has to tell them apart or there is no way to see what still
      // needs setting across a dozen cards — which is exactly how this flag shipped
      // invisible: nothing was set, so nothing rendered.
      //
      // NOTHING FILTERS ON THIS. It is display only and must stay that way: the moment
      // a filter reads it, blank stops meaning "do not offer this one" and the asymmetry
      // above is lost. test_cardfx.js asserts it appears in no filter.
      noFxFeeSet:      String(r[13] == null ? '' : r[13]).trim() !== '',
      // Card Hub: blank cells (or a sheet that predates the columns) read as unset.
      feeMonth:        cardDay_(r[14]),   // a month, or the full renewal date (CardFees.js); a Date cell reads as yyyy-MM-dd
      fxFeePct:        cardCell_(r[15]),
      network:         cardCell_(r[16]),
      opened:          cardMonth_(r[17]),
      closed:          cardMonth_(r[18]),
      // Payments (HomeUtilities.js): the day it's paid (blank = the due day) and whether autopay pays it.
      payDay:          r[19] == null || r[19] === '' ? null : Number(r[19]),
      autopay:         cardCell_(r[20]),
    };
  });
  // Sort: active first → owner order → name alpha
  var ownerOrder = { 'Ahmed': 0, 'Victoria': 1 };
  cards.sort(function(a, b) {
    var aA = a.active === 'Yes' ? 0 : 1, bA = b.active === 'Yes' ? 0 : 1;
    if (aA !== bA) return aA - bA;
    var ao = ownerOrder[a.owner] != null ? ownerOrder[a.owner] : 3;
    var bo = ownerOrder[b.owner] != null ? ownerOrder[b.owner] : 3;
    if (ao !== bo) return ao - bo;
    return a.cardName.localeCompare(b.cardName);
  });

  // --- Card Rewards ---
  var rewardRows = readSheet('CARD_REWARDS');
  var rewards = rewardRows.filter(function(r) { return r[0]; }).map(function(r) {
    return {
      id:         String(r[0] || ''),
      cardName:   String(r[1] || ''),
      category:   String(r[2] || ''),
      rate:       String(r[3] || ''),
      rateType:   String(r[4] || ''),
      conditions: String(r[5] || ''),
    };
  });

  // --- Card Perks ---
  var perkRows = readSheet('CARD_PERKS');
  var perks = perkRows.filter(function(r) { return r[0]; }).map(function(r) {
    return {
      id:        String(r[0] || ''),
      cardName:  String(r[1] || ''),
      perk:      String(r[2] || ''),
      amount:    r[3] !== '' ? Number(r[3]) : null,
      frequency: String(r[4] || 'Monthly'),
      category:  String(r[5] || ''),
      lastUsed:  String(r[6] || ''),
      needsReview: String(r[7] || '').trim().toLowerCase() === 'yes',
      autopay:     String(r[8] || '').trim().toLowerCase() === 'yes',
    };
  });

  // --- Loyalty Programs ---
  var progRows = readSheet('LOYALTY_PROGRAMS');
  var programs = progRows.filter(function(r) { return r[0]; }).map(function(r) {
    return {
      id:            String(r[0] || ''),
      program:       String(r[1] || ''),
      linkedCard:    String(r[2] || ''),
      totalPoints:   r[3] !== '' ? Number(r[3]) : 0,
      centsPerPoint: r[4] !== '' ? Number(r[4]) : 1.0,
      bestUse:       String(r[5] || ''),
      expiry:        cardDay_(r[6]),
      notes:         String(r[7] || ''),
      owner:         cardCell_(r[8]),
      memberNo:      cardCell_(r[9]),
      status:        cardCell_(r[10]),
      statusRenews:  cardDay_(r[11]),
      transfersFrom: cardCell_(r[12]),
      typicalCpp:    cardCell_(r[13]),
    };
  });
  // A program on two rows (one per linked card) is one program: merge them, keeping the
  // first row's details and every row's linked cards.
  var progById = {}, mergedPrograms = [];
  programs.forEach(function(p) {
    var k = p.id || p.program;
    if (!progById[k]) { progById[k] = p; mergedPrograms.push(p); return; }
    var into = progById[k];
    if (p.linkedCard) into.linkedCard = [into.linkedCard, p.linkedCard].filter(Boolean).join(', ');
    if (!into.totalPoints && p.totalPoints) into.totalPoints = p.totalPoints;
  });
  programs = mergedPrograms;
  programs.forEach(function(p) { p.cpp = cvCpp_(p); p.typical = cvTypicalCpp_(p.program); p.value = Math.round((p.totalPoints || 0) * p.cpp) / 100; });

  // Points History: the last 12 balances per program, oldest first, for the trend line.
  var history = {};
  readSheet('POINTS_HISTORY').forEach(function(r) {
    var id = String(r[1] || '').trim(); if (!id) return;
    (history[id] = history[id] || []).push({ date: cardDay_(r[0]), points: Number(r[2]) || 0 });
  });
  Object.keys(history).forEach(function(id) { history[id] = history[id].sort(function(a, b) { return a.date < b.date ? -1 : 1; }).slice(-12); });

  // Perk Uses this year, and what each card's perks have paid back.
  var yearNow = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy');
  var perkUses = readSheet('PERK_USES').filter(function(r) { return String(r[1] || '').trim() && cardDay_(r[0]).slice(0, 4) === yearNow; })
    .map(function(r) { return { date: cardDay_(r[0]), perkId: String(r[1]), cardName: String(r[2] || ''), amount: Number(r[3]) || 0, period: String(r[4] || '') }; });
  cards.forEach(function(c) { c.perksUsedValue = perkUses.filter(function(u) { return u.cardName === c.cardName; }).reduce(function(n, u) { return n + u.amount; }, 0); c.program = (cvProgramFor_(c, programs) || {}).program || ''; });

  // --- Rewards Goals ---
  var goalRows = readSheet('REWARDS_GOALS');
  var goals = goalRows.filter(function(r) { return r[0]; }).map(function(r) {
    return {
      id:            String(r[0] || ''),
      goal:          String(r[1] || ''),
      targetProgram: String(r[2] || ''),
      targetPoints:  r[3] !== '' ? Number(r[3]) : 0,
      currentPoints: r[4] !== '' ? Number(r[4]) : 0,
      notes:         String(r[5] || ''),
      countTransfers: String(r[6] || '').trim().toLowerCase() === 'yes',
    };
  });
  // A goal reads its program's balance (plus bank points that transfer in, when ticked);
  // a goal whose program isn't listed keeps its typed Current Points.
  goals.forEach(function(g) { var r = cardGoalPoints_(g, programs); g.fromProgram = r.fromProgram; g.transferable = r.transferable; if (r.fromProgram) g.currentPoints = r.points; });

  return { ok: true, cards: cards, rewards: rewards, perks: perks, programs: programs, goals: goals, history: history, perkUses: perkUses };
}

// ---- Card Hub helpers ----

/** Adds any missing headers at the end of a card tab (never moves a column). Pure on the sheet. */
function cardEnsureHeaders_(sheet, headers) {
  if (!sheet) return sheet;
  var need = headers.length;
  if (sheet.getMaxColumns() < need) sheet.insertColumnsAfter(sheet.getMaxColumns(), need - sheet.getMaxColumns());
  var have = sheet.getRange(1, 1, 1, need).getValues()[0];
  for (var i = 0; i < need; i++) if (!String(have[i] || '').trim()) sheet.getRange(1, i + 1).setValue(headers[i]).setFontWeight('bold');
  return sheet;
}

/** Points History: a dated balance for a program (the trend on Card Hub › Points). */
function cardLogPoints_(programId, points, source) {
  try {
    var sh = ensureSheet(getSpreadsheet(), TABS.POINTS_HISTORY, POINTS_HISTORY_HEADERS);
    sh.appendRow([Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'), String(programId), Number(String(points).replace(/,/g, '')) || 0, String(source || 'dashboard')]);
  } catch (e) { Logger.log('cardLogPoints_: ' + e.message); }
}

function cardCell_(v) { return String(v == null ? '' : v).trim(); }
/** A date cell as yyyy-MM-dd (Sheets hands back Dates), else the text. */
function cardDay_(v) {
  if (v instanceof Date && !isNaN(v.getTime())) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return String(v == null ? '' : v).trim();
}
/** A month cell as yyyy-MM. */
function cardMonth_(v) { var d = cardDay_(v); return /^\d{4}-\d{2}/.test(d) ? d.slice(0, 7) : d; }

/**
 * Pure: a goal's points from its program: { fromProgram, points, transferable }. With Count
 * Transfers, bank programs whose Transfers From names reach the goal's program add theirs
 * (the target program lists "Chase UR 1:1", and Chase UR is a program you hold).
 */
function cardGoalPoints_(goal, programs) {
  var want = String(goal.targetProgram || '').trim().toLowerCase();
  var prog = (programs || []).filter(function(p) { return String(p.program).trim().toLowerCase() === want || String(p.id).toLowerCase() === want; })[0];
  if (!prog) return { fromProgram: false, points: Number(goal.currentPoints) || 0, transferable: 0 };
  var extra = 0;
  if (goal.countTransfers) {
    String(prog.transfersFrom || '').split(/[,;]/).forEach(function(part) {
      var name = part.replace(/\s*\d+(?:\.\d+)?\s*:\s*\d+(?:\.\d+)?\s*$/, '').trim().toLowerCase();
      var ratio = /(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)\s*$/.exec(part), mult = ratio ? Number(ratio[2]) / Number(ratio[1]) : 1;
      var bank = name && (programs || []).filter(function(p) { var n = String(p.program).toLowerCase(); return p !== prog && (n === name || n.indexOf(name) !== -1 || name.indexOf(n) !== -1); })[0];
      if (bank) extra += Math.floor((Number(bank.totalPoints) || 0) * mult);
    });
  }
  return { fromProgram: true, points: (Number(prog.totalPoints) || 0) + extra, transferable: extra };
}

// ---- Credit Card CRUD ----

function webAddCard_(e) {
  var p = (e && e.parameter) ? e.parameter : {};
  var cardName = (p.cardName || p.card_name || '').trim();
  if (!cardName) throw new Error('cardName is required');
  var id = 'CC-' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('-') : '');
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ensureCreditCardSchema_(ss.getSheetByName(TABS.CREDIT_CARDS));
  sheet.appendRow([
    id,
    cardName,
    (p.issuer          || '').trim(),
    (p.last4           || '').trim(),
    (p.annualFee       || '').toString().trim(),
    (p.dueDay          || '').toString().trim(),
    (p.lastUsed        || '').trim(),
    (p.owner           || 'Ahmed').trim(),
    (p.authUser        || '').trim(),
    (p.active          || 'Yes').trim(),
    (p.statementCredit || '').trim(),
    (p.notes           || '').trim(),
    (p.creditLimit     || '').toString().trim(),
    cardFxFlag_(p.noFxFee, p.fxFeePct),
    (p.feeMonth        || '').toString().trim(),
    (p.fxFeePct        == null ? '' : p.fxFeePct).toString().trim(),
    (p.network         || '').toString().trim(),
    (p.opened          || '').toString().trim(),
    (p.closed          || '').toString().trim(),
    (p.payDay          || '').toString().trim(),
    (p.autopay         || '').toString().trim(),
  ]);
  // Its annual fee on the Bills calendar (CardFees.js); the card is saved either way.
  var fx = ''; try { fx = cfSyncFor_(id); } catch (fxErr) { Logger.log('webAddCard_ fee: ' + fxErr.message); }
  // Its payment day on the Bills calendar (HomeUtilities.js).
  var pw = ''; try { pw = utSyncFor_('card:' + id); } catch (pwErr) { Logger.log('webAddCard_ payment: ' + pwErr.message); }
  return { ok: true, id: id, message: 'Added ' + cardName + '.' + (fx ? ' ' + fx : '') + (pw ? ' ' + pw : '') };
}

/**
 * The No FX Fee cell, kept in step with FX Fee %: 0% means Yes, any other % means No, and
 * with no % given the Yes/No sent (or blank) stands. Pure.
 */
function cardFxFlag_(noFxFee, fxFeePct) {
  var pct = String(fxFeePct == null ? '' : fxFeePct).trim();
  if (pct !== '' && !isNaN(Number(pct.replace('%', '')))) return Number(pct.replace('%', '')) === 0 ? 'Yes' : 'No';
  return String(noFxFee == null ? '' : noFxFee).trim();
}

/**
 * CREDIT_CARDS gained a Credit Limit column after the tab already existed.
 * ensureSheet only writes headers into a blank sheet, so it will never add one
 * to a populated tab — and without the header the column can never be written,
 * because webUpdateCard_ addresses it by number.
 *
 * Reads survive without this (readSheet uses getLastColumn, so r[12] just comes
 * back undefined and the guard turns it into null) — this is what makes the
 * column writable and visible, not a crash fix.
 *
 * Idempotent: widens the sheet if needed, writes the missing header, and leaves
 * existing rows alone (their Credit Limit cell simply reads as empty).
 */
function ensureCreditCardSchema_(sheet) {
  if (!sheet) return sheet;
  var need = CREDIT_CARD_HEADERS.length;
  if (sheet.getMaxColumns() < need) {
    sheet.insertColumnsAfter(sheet.getMaxColumns(), need - sheet.getMaxColumns());
  }
  var header = sheet.getRange(1, 1, 1, need).getValues()[0];
  for (var i = 0; i < need; i++) {
    if (String(header[i]).trim() !== CREDIT_CARD_HEADERS[i]) {
      sheet.getRange(1, 1, 1, need).setValues([CREDIT_CARD_HEADERS]);
      sheet.getRange(1, 1, 1, need).setFontWeight('bold');
      break;
    }
  }
  return sheet;
}

function webUpdateCard_(e) {
  var p  = (e && e.parameter) ? e.parameter : {};
  var id = (p.id || '').trim();
  if (!id) throw new Error('id is required');
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ensureCreditCardSchema_(ss.getSheetByName(TABS.CREDIT_CARDS));
  var rows  = sheet.getDataRange().getValues();
  // Column NUMBERS, so an index that drifts from CREDIT_CARD_HEADERS writes a field
  // into the wrong column — the FX flag into Notes, silently. test_cardfx.js derives
  // the expected numbers from the header list rather than restating them here, so that
  // whole class of off-by-one is caught rather than trusted.
  var colMap = { cardName:2, issuer:3, last4:4, annualFee:5, dueDay:6, lastUsed:7, owner:8, authUser:9, active:10, statementCredit:11, notes:12, creditLimit:13, noFxFee:14,
                 feeMonth:15, fxFeePct:16, network:17, opened:18, closed:19, payDay:20, autopay:21 };
  for (var i = 1; i < rows.length; i++) {
    if (rows[i][0] === id) {
      // A foreign fee % decides the No FX flag, so the two can't disagree.
      if (p.fxFeePct != null && String(p.fxFeePct).trim() !== '') p.noFxFee = cardFxFlag_(p.noFxFee, p.fxFeePct);
      for (var key in colMap) {
        if (p[key] != null) sheet.getRange(i + 1, colMap[key]).setValue(p[key].toString().trim());
      }
      // Its annual fee on the Bills calendar follows the edit (CardFees.js).
      var fx = ''; try { fx = cfSyncFor_(id); } catch (fxErr) { Logger.log('webUpdateCard_ fee: ' + fxErr.message); }
      var pw = ''; try { pw = utSyncFor_('card:' + id); } catch (pwErr) { Logger.log('webUpdateCard_ payment: ' + pwErr.message); }
      return { ok: true, message: 'Saved ' + String(rows[i][1] || 'the card') + '.' + (fx ? ' ' + fx : '') + (pw ? ' ' + pw : '') };
    }
  }
  throw new Error('Card not found: ' + id);
}

function webDeleteCard_(e) {
  var p  = (e && e.parameter) ? e.parameter : {};
  var id = (p.id || '').trim();
  if (!id) throw new Error('id is required');
  var ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);

  // Find card name first (for cascade delete)
  var cardSheet = ss.getSheetByName(TABS.CREDIT_CARDS);
  var cardRows  = cardSheet.getDataRange().getValues();
  var cardName  = null;
  for (var i = 1; i < cardRows.length; i++) {
    if (cardRows[i][0] === id) { cardName = String(cardRows[i][1]); cardSheet.deleteRow(i + 1); break; }
  }
  if (!cardName) throw new Error('Card not found: ' + id);

  // Cascade: delete matching rows in Card Rewards + Card Perks (iterate in reverse to avoid row shift)
  function cascadeDelete(tabName) {
    var s = ss.getSheetByName(tabName);
    if (!s || s.getLastRow() < 2) return;
    var r = s.getDataRange().getValues();
    for (var j = r.length - 1; j >= 1; j--) {
      if (String(r[j][1]) === cardName) s.deleteRow(j + 1);
    }
  }
  cascadeDelete(TABS.CARD_REWARDS);
  cascadeDelete(TABS.CARD_PERKS);
  // Its annual fee series on the Bills calendar goes too (CardFees.js).
  try { cfSync_(); } catch (fxErr) { Logger.log('webDeleteCard_ fee: ' + fxErr.message); }
  try { utSync_(); } catch (pwErr) { Logger.log('webDeleteCard_ payment: ' + pwErr.message); }
  return { ok: true, action: 'deleted' };
}

// ---- Card Rewards CRUD ----

function webAddCardReward_(e) {
  var p = (e && e.parameter) ? e.parameter : {};
  var cardName = (p.cardName || '').trim();
  var category = (p.category || '').trim();
  var rate     = (p.rate     || '').toString().trim();
  var rateType = (p.rateType || '').trim();
  if (!cardName || !category || !rate || !rateType) throw new Error('cardName, category, rate, rateType are required');
  var id    = 'CR-' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('-') : '');
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.CARD_REWARDS);
  sheet.appendRow([id, cardName, category, rate, rateType, (p.conditions || '').trim()]);
  return { ok: true, id: id };
}

function webUpdateCardReward_(e) {
  var p  = (e && e.parameter) ? e.parameter : {};
  var id = (p.id || '').trim();
  if (!id) throw new Error('id is required');
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.CARD_REWARDS);
  var rows  = sheet.getDataRange().getValues();
  var colMap = { cardName:2, category:3, rate:4, rateType:5, conditions:6 };
  for (var i = 1; i < rows.length; i++) {
    if (rows[i][0] === id) {
      for (var key in colMap) {
        if (p[key] != null) sheet.getRange(i + 1, colMap[key]).setValue(p[key].toString().trim());
      }
      return { ok: true };
    }
  }
  throw new Error('Card reward not found: ' + id);
}

function webDeleteCardReward_(e) {
  var p  = (e && e.parameter) ? e.parameter : {};
  var id = (p.id || '').trim();
  if (!id) throw new Error('id is required');
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.CARD_REWARDS);
  var rows  = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (rows[i][0] === id) { sheet.deleteRow(i + 1); return { ok: true, action: 'deleted' }; }
  }
  throw new Error('Card reward not found: ' + id);
}

// ---- Card Perks CRUD + toggle ----

/**
 * Validates a Last Used value a HUMAN typed, and returns what to store.
 *
 * The one place that decides whether a hand-entered stamp may reach the cell, so
 * the add form, the edit form and the inline date box on the perk row cannot
 * disagree about what is acceptable.
 *
 * Only a use-anchored perk gets one. For Monthly through Annual the cell holds a
 * period key that the used/unused checkbox owns and cardPerkPeriodKey_ mints
 * ('2026-09', '2026-Q3'); letting someone type one by hand is how you end up with
 * a '2026-Q5' that no reader will ever match and a perk that reads unused forever.
 *
 * A blank is allowed and means CLEAR — "I have never claimed this" is a real
 * answer, and the alternative is a wrong date you cannot take back.
 *
 * @param {string} frequency the perk's effective frequency
 * @param {string} raw       what the user typed
 * @returns {string} the value to write: '' or a 'yyyy-MM-dd' date
 * @throws with a message naming the expected form — it surfaces in the dashboard's
 *         error banner, so it is the whole of the user's feedback.
 */
function perkAnchorForWrite_(frequency, raw) {
  var lu = String(raw === undefined || raw === null ? '' : raw).trim();
  if (!lu) return '';

  if (!perkCycleYears_(frequency)) {
    throw new Error('Last Used can only be set by hand for an "Every N Years" perk. ' +
                    'A ' + (frequency || 'Monthly') + ' perk is marked used with its checkbox.');
  }
  // Rejects '2023-02-30', which the Date constructor would silently turn into
  // March 2 and shift the whole cycle by two days.
  var anchor = perkAnchorDate_(lu);
  if (!anchor) {
    throw new Error('Last Used must be a real date in yyyy-mm-dd form, e.g. 2023-12-14 — got "' + lu + '"');
  }
  // A fat-fingered 2033 for 2023 would hide the perk for fourteen years with no
  // error anywhere, which is exactly the kind of silence this tab keeps producing.
  var today = new Date();
  today.setHours(0, 0, 0, 0);
  if (anchor > today) {
    throw new Error('Last Used cannot be in the future — got "' + lu + '"');
  }
  return lu;
}

function webAddCardPerk_(e) {
  var p = (e && e.parameter) ? e.parameter : {};
  var cardName  = (p.cardName  || '').trim();
  var perk      = (p.perk      || '').trim();
  var frequency = (p.frequency || 'Monthly').trim();
  var autopay   = (p.autopay   || '').trim().toLowerCase() === 'yes' ? 'Yes' : '';
  if (!cardName || !perk) throw new Error('cardName and perk are required');
  // Adding a Global Entry row with the date it was actually claimed is one step,
  // not "add it, then go and edit it". Validated before the row exists, so a bad
  // date fails loudly instead of creating a perk with a stamp nothing can read.
  var lastUsed = perkAnchorForWrite_(frequency, p.lastUsed);
  var id    = 'CP-' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('-') : '');
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.CARD_PERKS);
  sheet.appendRow([id, cardName, perk, (p.amount || '').toString().trim(), frequency, (p.category || '').trim(), lastUsed, '', autopay]);
  return { ok: true, id: id };
}

function webDeleteCardPerk_(e) {
  var p  = (e && e.parameter) ? e.parameter : {};
  var id = (p.id || '').trim();
  if (!id) throw new Error('id is required');
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.CARD_PERKS);
  var rows  = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (rows[i][0] === id) { sheet.deleteRow(i + 1); return { ok: true, action: 'deleted' }; }
  }
  throw new Error('Card perk not found: ' + id);
}

/**
 * Resolves one Card Perks row by ID and works out everything both writers need:
 * the row, which column 'Last Used' is, the current period key, and when that
 * period ends.
 *
 * webToggleCardPerk_ and webMarkCardPerkUsed_ both go through this so they can
 * never disagree about which column they stamp or which key they stamp it with.
 * The toggle used to hardcode index 6 on the read and column 7 on the write, in
 * two separate expressions — a second copy of that is how they would drift.
 *
 * Reads the header row rather than calling ensureCardPerkColumns_ (Code.js) on
 * purpose: that function WRITES missing headers, and the dashboard checkbox must
 * not gain a header-writing side effect it does not have today. A missing
 * Autopay or Needs Review column simply reads as absent.
 *
 * @returns {Object} sheet, rowNum, lastUsedCol, id, cardName, perkName, amount,
 *                   freq, lastUsed, used, period, periodEnd, periodEndIso,
 *                   periodEndLabel, daysLeft, cycleYears, eligibleFrom,
 *                   eligibleFromIso, eligibleFromLabel, autopay, needsReview
 * @throws if id is blank or no row matches — matching the sibling handlers.
 */
function resolveCardPerkRow_(id) {
  id = String(id || '').trim();
  if (!id) throw new Error('id is required');
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.CARD_PERKS);
  if (!sheet) throw new Error('Card Perks tab not found');
  var rows = sheet.getDataRange().getValues();
  var hdr  = rows.length ? rows[0].map(function(h) { return String(h || '').trim(); }) : [];
  function colOf(name, fallback) {
    var i = hdr.indexOf(name);
    return i === -1 ? fallback : i + 1;
  }
  var lastUsedCol = colOf('Last Used',   7);
  var reviewCol   = colOf('Needs Review', 0);
  var autopayCol  = colOf('Autopay',      0);

  var tz  = Session.getScriptTimeZone();
  var now = new Date();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() !== id) continue;
    var row  = rows[i];
    var freq = String(row[4] || 'Monthly').trim() || 'Monthly';
    // Standing benefits have no period end — cardPerkPeriodEnd_ returns null, and
    // every field derived from it must stay null rather than reaching formatDate.
    // A multi-year perk has no period end either: there is no deadline to miss,
    // only a day it becomes available again, which is eligibleFrom below.
    var standing   = freq === 'Standing';
    var cycleYears = perkCycleYears_(freq);
    var periodEnd  = cardPerkPeriodEnd_(freq, now, tz);
    var lastUsed   = String(row[lastUsedCol - 1] || '').trim();
    var eligible   = cycleYears ? cardPerkEligibleFrom_(lastUsed, cycleYears) : null;
    var amountRaw = row[3];
    var amountNum = (amountRaw === '' || amountRaw === null || amountRaw === undefined)
                      ? null : Number(amountRaw);
    return {
      sheet:          sheet,
      rowNum:         i + 1,
      lastUsedCol:    lastUsedCol,
      id:             id,
      cardName:       String(row[1] || '').trim(),
      perkName:       String(row[2] || '').trim(),
      // Amount can be NaN when the cell holds "$15" rather than 15 — callers
      // must only render it when finite.
      amount:         (amountNum !== null && isFinite(amountNum)) ? amountNum : null,
      freq:           freq,
      standing:       standing,
      cycleYears:     cycleYears,
      lastUsed:       lastUsed,
      period:         cardPerkPeriodKey_(freq, now, tz),
      // Whether the perk is ALREADY used, which for a multi-year perk is a range
      // test against its anchor and not an equality test against today's stamp.
      // Both writers below branch on this: comparing lastUsed to period directly
      // would read a credit used in 2023 as unused, re-stamp it, and lose the one
      // anchor the cycle is measured from.
      used:           cardPerkIsUsed_(freq, lastUsed, now, tz),
      eligibleFrom:      eligible,
      eligibleFromIso:   eligible ? Utilities.formatDate(eligible, tz, 'yyyy-MM-dd') : null,
      eligibleFromLabel: eligible ? Utilities.formatDate(eligible, tz, 'MMM d, yyyy') : null,
      periodEnd:      periodEnd,
      periodEndIso:   periodEnd ? Utilities.formatDate(periodEnd, tz, 'yyyy-MM-dd') : null,
      periodEndLabel: periodEnd ? Utilities.formatDate(periodEnd, tz, 'MMM d, yyyy') : null,
      daysLeft:       periodEnd ? Math.round((periodEnd - now) / 86400000) : null,
      autopay:        autopayCol ? String(row[autopayCol - 1] || '').trim().toLowerCase() === 'yes' : false,
      needsReview:    reviewCol  ? String(row[reviewCol  - 1] || '').trim() !== '' : false,
    };
  }
  throw new Error('Card perk not found: ' + id);
}

/**
 * Everything that has to happen once a perk is stamped used, beyond the stamp
 * itself: the open flag is resolved, and the reminder event is taken off the
 * shared calendar if its day has not arrived yet.
 *
 * It is one function because the two writers below have to agree, and for a long
 * time they did not: webMarkCardPerkUsed_ resolved the flag and the dashboard
 * checkbox — the path actually used — did neither. Both now end here.
 *
 * Only ever called on the transition INTO used. Un-ticking a mis-click restores
 * the unused stamp and stops there: the flag stays resolved and the event stays
 * gone. Re-raising them would mean clearing writeFlags' fingerprint and the
 * PERK_NOTIFY latch as well, and a mis-click is far commoner than genuinely
 * wanting the reminder back.
 *
 * Both halves are best-effort. A perk marked used that kept a flag or an event is
 * a much smaller problem than a mark that failed over bookkeeping.
 */
function finishCardPerkMarkedUsed_(perkId, periodKey) {
  var out = { flagsResolved: 0, eventsRemoved: 0 };
  try {
    out.flagsResolved = resolveCardPerkFlag_(perkId, periodKey);
  } catch (fe) {
    Logger.log('finishCardPerkMarkedUsed_: could not resolve the expiry flag — ' + fe.message);
  }
  try {
    out.eventsRemoved = deletePerkReminderEvent_(perkId, periodKey);
  } catch (ce) {
    Logger.log('finishCardPerkMarkedUsed_: could not remove the reminder event — ' + ce.message);
  }
  // Perk Uses: what this perk paid back, for "perks used this year" (Card Hub).
  try { cardPerkUseLog_(perkId, periodKey, true); } catch (ue) { Logger.log('finishCardPerkMarkedUsed_: perk use not logged — ' + ue.message); }
  // A multi-year perk's open "available again" notice, if it has one. Matched on
  // the perk alone rather than on the anchor it was raised with: the anchor has
  // just been overwritten by the caller, and a notice raised against a stamp that
  // was since edited by hand on the sheet should still close when he acts on it.
  try {
    out.eligibleResolved = resolveCardPerkEligibleFlags_(perkId);
    out.flagsResolved   += out.eligibleResolved;
  } catch (ge) {
    out.eligibleResolved = 0;
    Logger.log('finishCardPerkMarkedUsed_: could not resolve the eligibility flag — ' + ge.message);
  }
  return out;
}

/**
 * Perk Uses: adds one row for a perk and its cycle's period (never twice), or removes
 * that row when the tick is taken back. The card and amount come from the perk's row.
 */
function cardPerkUseLog_(perkId, periodKey, add) {
  var id = String(perkId || '').trim(), period = String(periodKey || '').trim();
  if (!id || !period) return false;
  var ss = getSpreadsheet();
  var sh = ensureSheet(ss, TABS.PERK_USES, PERK_USE_HEADERS);
  var w = Math.max(PERK_USE_HEADERS.length, sh.getLastColumn());
  var heads = sh.getRange(1, 1, 1, w).getValues()[0].map(function(x) { return String(x).trim(); }), keyAt = heads.indexOf('Bank Key');
  var rows = sh.getLastRow() >= 2 ? sh.getRange(2, 1, sh.getLastRow() - 1, w).getValues() : [];
  var at = -1, tick = -1, tz = Session.getScriptTimeZone();
  rows.forEach(function(r, i) {
    if (String(r[1]).trim() !== id || !cardPeriodSame_(r[4], period, tz)) return;
    at = i; if (keyAt === -1 || !String(r[keyAt] || '').trim()) tick = i;
  });
  // Unticking removes only your own tick; a credit the bank shows stays (Card worth, Dec 30).
  if (!add) { if (tick !== -1) sh.deleteRow(tick + 2); return tick !== -1; }
  // Ticking a perk the bank already shows for this period just confirms it: no second row.
  if (at !== -1) return false;
  var perks = ss.getSheetByName(TABS.CARD_PERKS), card = '', amount = 0;
  if (perks && perks.getLastRow() >= 2) perks.getRange(2, 1, perks.getLastRow() - 1, 4).getValues().forEach(function(r) { if (String(r[0]).trim() === id) { card = String(r[1] || ''); amount = Number(r[3]) || 0; } });
  // The period goes in as text ('2026-11'): left bare, Sheets turns it into a date and the
  // "already logged?" check above never matched again (duplicate rows, Dec 29).
  sh.appendRow([Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'), id, card, amount, "'" + period]);
  return true;
}

/**
 * Pure: whether a Perk Uses Period cell is this period key. The cell may be text ('2026-11'),
 * a number (2026) or a date Sheets made from '2026-11' / '2026-11-16'.
 */
function cardPeriodSame_(cell, period, tz) {
  if (Object.prototype.toString.call(cell) === '[object Date]' && !isNaN(cell.getTime())) {
    var f = function(p) { return typeof Utilities !== 'undefined' ? Utilities.formatDate(cell, tz, p) : ''; };
    return f('yyyy-MM') === period || f('yyyy-MM-dd') === period;
  }
  return String(cell == null ? '' : cell).trim() === period;
}

/**
 * Toggles a perk's used state for the current period. This is what the dashboard
 * checkbox calls, and a second click must still clear the stamp so a mis-click can
 * be undone.
 *
 * Ticking it now runs the same cleanup Chat and the API run — it previously wrote
 * the cell and nothing else, which is why a perk marked used from the dashboard
 * kept its High-urgency flag and still had its calendar reminder fire on the
 * deadline. Un-ticking writes only the cell, by design.
 *
 * Deliberately still toggles an Autopay perk: that is a manual override on a row
 * the user is looking at. Chat refuses instead (see webMarkCardPerkUsed_), and
 * that asymmetry is pinned by a test.
 */
function webToggleCardPerk_(e) {
  var p = (e && e.parameter) ? e.parameter : {};
  var r = resolveCardPerkRow_((p.id || '').trim());
  var newUsed = r.used ? '' : r.period;
  r.sheet.getRange(r.rowNum, r.lastUsedCol).setValue(newUsed);

  var out = { ok: true, used: newUsed !== '', period: r.period };
  if (newUsed !== '') {
    var done = finishCardPerkMarkedUsed_(r.id, r.period);
    out.flagsResolved = done.flagsResolved;
    out.eventsRemoved = done.eventsRemoved;
    out.eligibleResolved = done.eligibleResolved;
  } else {
    // Taken back: it no longer counts as used this cycle.
    try { cardPerkUseLog_(r.id, r.period, false); } catch (ue) { Logger.log('webToggleCardPerk_: perk use not removed — ' + ue.message); }
  }
  return out;
}

/**
 * GET action=mark_card_perk_used&id=<perk id>
 *
 * SETS Last Used to the current period key and never clears it, so calling it
 * twice in one period is a no-op — unlike webToggleCardPerk_, whose second call
 * would UNMARK. This is the write Chat uses: "I used the Uber credit" must never
 * undo itself, and a repeated or retried request must be harmless.
 *
 * Refuses Autopay perks. They are excluded from perk tracking entirely, so
 * stamping one writes a cell nothing ever reads.
 */
function webMarkCardPerkUsed_(e) {
  var p = (e && e.parameter) ? e.parameter : {};
  var r = resolveCardPerkRow_((p.id || '').trim());

  var out = {
    ok:             true,
    marked:         false,
    alreadyMarked:  false,
    reason:         '',
    id:             r.id,
    perk:           r.perkName,
    cardName:       r.cardName,
    amount:         r.amount,
    frequency:      r.freq,
    period:         r.period,
    periodEndIso:   r.periodEndIso,
    periodEndLabel: r.periodEndLabel,
    daysLeft:       r.daysLeft,
    standing:       r.standing,
    needsReview:    r.needsReview,
    // Multi-year perks have no reset date to report, so Chat has to say when the
    // credit comes BACK instead. Zero/null for every other frequency.
    cycleYears:        r.cycleYears,
    lastUsed:          r.lastUsed,
    eligibleFromIso:   r.eligibleFromIso,
    eligibleFromLabel: r.eligibleFromLabel,
  };

  if (r.autopay) {
    out.reason = 'autopay';
    return out;
  }
  // Nothing to mark: the benefit is always available, so there is no period in
  // which it is either used or unused. Writes no cell, same as autopay.
  if (r.standing) {
    out.reason = 'standing';
    return out;
  }
  if (r.used) {
    // Already used in this period. Write nothing at all — the point of an
    // idempotent setter is that the second call touches no cells. For a
    // multi-year perk this also protects the anchor: re-stamping it with today
    // would silently push the next cycle four years further out.
    out.alreadyMarked = true;
    out.marked        = true;
    return out;
  }

  r.sheet.getRange(r.rowNum, r.lastUsedCol).setValue(r.period);
  out.marked = true;

  // The nightly pass stops re-flagging once the stamp matches, but the flag and the
  // calendar reminder it already raised would outlive the redemption.
  var done = finishCardPerkMarkedUsed_(r.id, r.period);
  out.flagsResolved = done.flagsResolved;
  out.eventsRemoved = done.eventsRemoved;
  out.eligibleResolved = done.eligibleResolved;
  return out;
}

/**
 * Resolves any open expiry flag for this perk and period.
 *
 * checkCardPerksExpiring_ writes key 'perk_expiry_<id>_<periodKey>' and
 * writeFlags fingerprints against every flag ever written, so nothing re-raises
 * it — but nothing cleared it either, and the High-urgency row stayed visible
 * after the perk was redeemed.
 *
 * Called from webMarkCardPerkUsed_ only, never from the toggle: resolving on a
 * toggle would mean un-marking a perk silently leaves its flag resolved.
 *
 * @returns {number} rows marked resolved
 */
function resolveCardPerkFlag_(perkId, periodKey) {
  var sheet = SpreadsheetApp.openById(CONFIG.SHEET_ID).getSheetByName(TABS.FLAGS);
  if (!sheet || sheet.getLastRow() < 2) return 0;
  var wantKey     = ('perk_expiry_' + perkId + '_' + periodKey).toLowerCase();
  var keyCol      = FLAG_HEADERS.indexOf('Key') + 1;
  var resolvedCol = FLAG_HEADERS.indexOf('Resolved') + 1;
  if (keyCol < 1 || resolvedCol < 1) return 0;
  var n    = sheet.getLastRow() - 1;
  var keys = sheet.getRange(2, keyCol, n, 1).getValues();
  var done = 0;
  for (var i = 0; i < keys.length; i++) {
    if (String(keys[i][0] || '').trim().toLowerCase() !== wantKey) continue;
    var cell = sheet.getRange(i + 2, resolvedCol);
    // 'Yes', not 'TRUE' — webResolve_ writes 'Yes' and every reader tests
    // String(...).toLowerCase() === 'yes' (PatternRecognition.js:121,
    // MonthlyReview.js:288, Code.js:1276). Anything else reads as UNresolved.
    if (String(cell.getValue() || '').trim().toLowerCase() !== 'yes') {
      cell.setValue('Yes');
      done++;
      // Same hook webResolve_ runs: the flag was resolved because he acted on
      // it, which is exactly the signal the learning pass wants.
      try { recordFlagOutcome_(String(keys[i][0]).trim(), 'resolved'); }
      catch (slErr) { Logger.log('resolveCardPerkFlag_: signal hook (non-fatal) — ' + slErr.message); }
    }
  }
  return done;
}

/**
 * Resolves any open "available again" notice for a multi-year perk.
 *
 * Deliberately a PREFIX match on 'perk_eligible_<id>_', where resolveCardPerkFlag_
 * above matches one exact key. The expiry flag's period comes from the calendar, so
 * the caller can always reconstruct it; the eligibility flag's key carries the
 * anchor the notice was raised against, and by the time this runs the caller has
 * already overwritten that anchor with today. Matching on the perk closes the
 * notice whatever anchor raised it — including one raised before the Last Used cell
 * was edited by hand.
 *
 * The trailing underscore in the prefix is load-bearing: without it 'CP-1' matches
 * every flag belonging to CP-14, CP-17 and CP-23, which is the exact trap
 * perkCalendarMark_ (Code.js) exists to document.
 *
 * It stays a separate loop from resolveCardPerkFlag_ rather than sharing one with a
 * predicate: they differ in how they match and the shared version would be a third
 * thing to understand to read either.
 *
 * @returns {number} rows marked resolved
 */
function resolveCardPerkEligibleFlags_(perkId) {
  var id = String(perkId || '').trim();
  if (!id) return 0;
  var sheet = SpreadsheetApp.openById(CONFIG.SHEET_ID).getSheetByName(TABS.FLAGS);
  if (!sheet || sheet.getLastRow() < 2) return 0;
  var prefix      = ('perk_eligible_' + id + '_').toLowerCase();
  var keyCol      = FLAG_HEADERS.indexOf('Key') + 1;
  var resolvedCol = FLAG_HEADERS.indexOf('Resolved') + 1;
  if (keyCol < 1 || resolvedCol < 1) return 0;
  var n    = sheet.getLastRow() - 1;
  var keys = sheet.getRange(2, keyCol, n, 1).getValues();
  var done = 0;
  for (var i = 0; i < keys.length; i++) {
    var key = String(keys[i][0] || '').trim();
    if (key.toLowerCase().indexOf(prefix) !== 0) continue;
    var cell = sheet.getRange(i + 2, resolvedCol);
    // 'Yes', not TRUE — every reader tests String(...).toLowerCase() === 'yes'.
    if (String(cell.getValue() || '').trim().toLowerCase() === 'yes') continue;
    cell.setValue('Yes');
    done++;
    try { recordFlagOutcome_(key, 'resolved'); }
    catch (slErr) { Logger.log('resolveCardPerkEligibleFlags_: signal hook (non-fatal) — ' + slErr.message); }
  }
  return done;
}

function webClearPerkReview_(e) {
  var p  = (e && e.parameter) ? e.parameter : {};
  var id = (p.id || '').trim();
  if (!id) throw new Error('id is required');
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.CARD_PERKS);
  var reviewCol = ensureCardPerkColumns_(sheet).reviewCol;
  var rows  = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (rows[i][0] === id) { sheet.getRange(i + 1, reviewCol).setValue(''); return { ok: true }; }
  }
  throw new Error('Card perk not found: ' + id);
}

/**
 * Updates one Card Perks row field by field.
 *
 * TWO PARAMETERS CARRY A PRESENCE FLAG, and the reason is makeUrl in the
 * dashboards: `Object.entries(params).forEach(([k, v]) => { if (v) url.searchParams.set(k, v); })`
 * drops every falsy value instead of sending it. So a blank never arrives at all —
 * it is indistinguishable from a caller that never mentioned the field, and
 * `p.x !== undefined` reads it as "leave it alone". That is why un-checking Autopay
 * used to do nothing: `autopay: ''` was dropped, this function skipped the write,
 * and the cell kept 'Yes'. `autopaySet=yes` and `lastUsedSet=yes` say "I mean this
 * field, even if the value is empty".
 */
function webUpdateCardPerk_(e) {
  var p  = (e && e.parameter) ? e.parameter : {};
  var id = (p.id || '').trim();
  if (!id) throw new Error('id is required');
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.CARD_PERKS);
  var cols  = ensureCardPerkColumns_(sheet);
  var rows  = sheet.getDataRange().getValues();
  var hdr   = rows.length ? rows[0].map(function(h) { return String(h || '').trim(); }) : [];
  // Header-driven with the same fallback resolveCardPerkRow_ uses, so the two
  // writers to this cell can never target different columns.
  var lastUsedCol = hdr.indexOf('Last Used') === -1 ? 7 : hdr.indexOf('Last Used') + 1;
  for (var i = 1; i < rows.length; i++) {
    if (rows[i][0] === id) {
      var rowNum = i + 1;
      // The frequency the anchor is judged against. The inline date box on the perk
      // row sends only the id and the date, so when no frequency comes with the
      // request the row's own is the right one to validate against — not 'Monthly',
      // which would reject every date the box could possibly send.
      var effFreq = (p.frequency !== undefined)
                      ? (p.frequency.trim() || 'Monthly')
                      : (String(rows[i][4] || 'Monthly').trim() || 'Monthly');
      // Validate BEFORE writing anything: a request that is going to be refused
      // must not leave half the row updated.
      var newAnchor = (p.lastUsedSet === 'yes') ? perkAnchorForWrite_(effFreq, p.lastUsed) : null;

      if (p.perk      !== undefined) sheet.getRange(rowNum, 3).setValue(p.perk.trim());
      if (p.amount     !== undefined) sheet.getRange(rowNum, 4).setValue(p.amount.toString().trim());
      if (p.frequency !== undefined) sheet.getRange(rowNum, 5).setValue(effFreq);
      if (p.category  !== undefined) sheet.getRange(rowNum, 6).setValue(p.category.trim());
      if (newAnchor !== null)        sheet.getRange(rowNum, lastUsedCol).setValue(newAnchor);
      // The flag clears it; the bare parameter still sets it, so an existing API
      // caller that passes autopay=yes keeps working.
      if (p.autopaySet === 'yes' || p.autopay !== undefined) {
        sheet.getRange(rowNum, cols.autopayCol)
             .setValue(String(p.autopay || '').trim().toLowerCase() === 'yes' ? 'Yes' : '');
      }
      return { ok: true };
    }
  }
  throw new Error('Card perk not found: ' + id);
}

// ---- Loyalty Programs CRUD ----

function webAddLoyaltyProgram_(e) {
  var p = (e && e.parameter) ? e.parameter : {};
  var program     = (p.program     || '').trim();
  var totalPoints = (p.totalPoints || '0').toString().trim();
  if (!program) throw new Error('program is required');
  var id    = 'LP-' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('-') : '');
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = cardEnsureHeaders_(ss.getSheetByName(TABS.LOYALTY_PROGRAMS), LOYALTY_PROGRAM_HEADERS);
  sheet.appendRow([
    id, program,
    (p.linkedCard    || '').trim(),
    totalPoints,
    (p.centsPerPoint || '').toString().trim(),
    (p.bestUse       || '').trim(),
    (p.expiry        || '').trim(),
    (p.notes         || '').trim(),
    (p.owner         || '').trim(),
    (p.memberNo      || '').toString().trim(),
    (p.status        || '').trim(),
    (p.statusRenews  || '').trim(),
    (p.transfersFrom || '').trim(),
    (p.typicalCpp    || '').toString().trim(),
  ]);
  cardLogPoints_(id, totalPoints, p.source || 'dashboard');
  return { ok: true, id: id };
}

function webUpdateLoyaltyProgram_(e) {
  var p  = (e && e.parameter) ? e.parameter : {};
  var id = (p.id || '').trim();
  if (!id) throw new Error('id is required');
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = cardEnsureHeaders_(ss.getSheetByName(TABS.LOYALTY_PROGRAMS), LOYALTY_PROGRAM_HEADERS);
  var rows  = sheet.getDataRange().getValues();
  var colMap = { program:2, linkedCard:3, totalPoints:4, centsPerPoint:5, bestUse:6, expiry:7, notes:8,
                 owner:9, memberNo:10, status:11, statusRenews:12, transfersFrom:13, typicalCpp:14 };
  for (var i = 1; i < rows.length; i++) {
    if (rows[i][0] === id) {
      for (var key in colMap) {
        if (p[key] != null) sheet.getRange(i + 1, colMap[key]).setValue(p[key].toString().trim());
      }
      // A new balance is dated in Points History, for the trend line.
      if (p.totalPoints != null && String(p.totalPoints).trim() !== '' && Number(p.totalPoints) !== Number(rows[i][3])) cardLogPoints_(id, p.totalPoints, p.source || 'dashboard');
      return { ok: true };
    }
  }
  throw new Error('Loyalty program not found: ' + id);
}

function webDeleteLoyaltyProgram_(e) {
  var p  = (e && e.parameter) ? e.parameter : {};
  var id = (p.id || '').trim();
  if (!id) throw new Error('id is required');
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.LOYALTY_PROGRAMS);
  var rows  = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (rows[i][0] === id) { sheet.deleteRow(i + 1); return { ok: true, action: 'deleted' }; }
  }
  throw new Error('Loyalty program not found: ' + id);
}

// ---- Rewards Goals CRUD ----

function webAddRewardsGoal_(e) {
  var p = (e && e.parameter) ? e.parameter : {};
  var goal         = (p.goal         || '').trim();
  var targetProgram = (p.targetProgram || '').trim();
  var targetPoints  = (p.targetPoints  || '0').toString().trim();
  if (!goal || !targetProgram) throw new Error('goal and targetProgram are required');
  var id    = 'RG-' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('-') : '');
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = cardEnsureHeaders_(ss.getSheetByName(TABS.REWARDS_GOALS), REWARDS_GOAL_HEADERS);
  sheet.appendRow([
    id, goal, targetProgram, targetPoints,
    (p.currentPoints || '0').toString().trim(),
    (p.notes         || '').trim(),
    String(p.countTransfers || '').trim().toLowerCase() === 'yes' ? 'Yes' : '',
  ]);
  return { ok: true, id: id };
}

function webUpdateRewardsGoal_(e) {
  var p  = (e && e.parameter) ? e.parameter : {};
  var id = (p.id || '').trim();
  if (!id) throw new Error('id is required');
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = cardEnsureHeaders_(ss.getSheetByName(TABS.REWARDS_GOALS), REWARDS_GOAL_HEADERS);
  var rows  = sheet.getDataRange().getValues();
  var colMap = { goal:2, targetProgram:3, targetPoints:4, currentPoints:5, notes:6, countTransfers:7 };
  for (var i = 1; i < rows.length; i++) {
    if (rows[i][0] === id) {
      for (var key in colMap) {
        if (p[key] != null) sheet.getRange(i + 1, colMap[key]).setValue(p[key].toString().trim());
      }
      return { ok: true };
    }
  }
  throw new Error('Rewards goal not found: ' + id);
}

function webDeleteRewardsGoal_(e) {
  var p  = (e && e.parameter) ? e.parameter : {};
  var id = (p.id || '').trim();
  if (!id) throw new Error('id is required');
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.REWARDS_GOALS);
  var rows  = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (rows[i][0] === id) { sheet.deleteRow(i + 1); return { ok: true, action: 'deleted' }; }
  }
  throw new Error('Rewards goal not found: ' + id);
}

// ============================================================
// Gift Ideas (Issue #105)
// ============================================================

function webGetGiftData_() {
  var ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var peopleSheet = ss.getSheetByName(TABS.GIFT_PEOPLE);
  var ideasSheet  = ss.getSheetByName(TABS.GIFT_IDEAS);
  var people = [];
  if (peopleSheet && peopleSheet.getLastRow() >= 2) {
    var pRows = peopleSheet.getRange(2, 1, peopleSheet.getLastRow() - 1, 1).getValues();
    pRows.forEach(function(r) { if (r[0]) people.push(String(r[0]).trim()); });
  }
  var ideas = [];
  if (ideasSheet && ideasSheet.getLastRow() >= 2) {
    var iRows = ideasSheet.getDataRange().getValues();
    var hdrs  = iRows[0], tzG = Session.getScriptTimeZone();
    iRows.slice(1).forEach(function(r) {
      if (!r[0]) return;
      // Gifts.js: Price, Link, Given On, Occasion follow Added Date; dates as yyyy-MM-dd.
      var obj = {}; hdrs.forEach(function(h, i) { obj[h] = r[i] instanceof Date ? Utilities.formatDate(r[i], tzG, 'yyyy-MM-dd') : r[i]; }); ideas.push(obj);
    });
  }
  return { ok: true, people: people, ideas: ideas };
}

function webAddGiftPerson_(e) {
  var name = ((e.parameter && e.parameter.name) || '').trim();
  if (!name) return { ok: false, error: 'name required' };
  var ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  ss.getSheetByName(TABS.GIFT_PEOPLE).appendRow([name]);
  return { ok: true, name: name };
}

function webDeleteGiftPerson_(e) {
  var name = ((e.parameter && e.parameter.name) || '').trim();
  if (!name) return { ok: false, error: 'name required' };
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.GIFT_PEOPLE);
  var rows  = sheet.getDataRange().getValues();
  for (var i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][0]).trim() === name) { sheet.deleteRow(i + 1); break; }
  }
  // Also delete all ideas belonging to this person
  var ideasSheet = ss.getSheetByName(TABS.GIFT_IDEAS);
  if (ideasSheet && ideasSheet.getLastRow() >= 2) {
    var iRows = ideasSheet.getDataRange().getValues();
    for (var j = iRows.length - 1; j >= 1; j--) {
      if (String(iRows[j][1]).trim() === name) ideasSheet.deleteRow(j + 1);
    }
  }
  return { ok: true, name: name };
}

function webAddGiftIdea_(e) {
  var p      = e.parameter || {};
  var person = (p.person || '').trim();
  var idea   = (p.idea   || '').trim();
  if (!person || !idea) return { ok: false, error: 'person and idea required' };
  var id = 'gi_' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('_') : '');
  var ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var date = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var gs = ss.getSheetByName(TABS.GIFT_IDEAS), price = giPrice_(p.price), link = giLink_(p.link);   // Gifts.js
  if (price !== '' || link) { giEnsureCols_(gs); gs.appendRow([id, person, idea, date, price, link]); }
  else gs.appendRow([id, person, idea, date]);
  return { ok: true, entry: { ID: id, Person: person, Idea: idea, 'Added Date': date, Price: price, Link: link } };
}

function webDeleteGiftIdea_(e) {
  var id = ((e.parameter && e.parameter.id) || '').trim();
  if (!id) return { ok: false, error: 'id required' };
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.GIFT_IDEAS);
  var rows  = sheet.getDataRange().getValues();
  for (var i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][0]).trim() === id) { sheet.deleteRow(i + 1); return { ok: true, id: id }; }
  }
  return { ok: false, error: 'not found' };
}

// ============================================================
// Important Dates (Issue #80)
// ============================================================

/**
 * Widens a populated Important Dates tab to the current header set.
 *
 * ensureSheet only writes headers into a *blank* sheet, so an existing tab would
 * never gain the calendar columns. Load-bearing beyond those columns:
 * PatternRecognition.js reads getRange(2, 1, n, IMPORTANT_DATES_HEADERS.length),
 * which would overrun a narrower sheet.
 */
function ensureImportantDatesSchema_(sheet) {
  if (!sheet) return sheet;
  var need = IMPORTANT_DATES_HEADERS.length;
  if (sheet.getMaxColumns() < need) {
    sheet.insertColumnsAfter(sheet.getMaxColumns(), need - sheet.getMaxColumns());
  }
  var header = sheet.getRange(1, 1, 1, need).getValues()[0];
  for (var i = 0; i < need; i++) {
    if (String(header[i]).trim() !== IMPORTANT_DATES_HEADERS[i]) {
      sheet.getRange(1, 1, 1, need).setValues([IMPORTANT_DATES_HEADERS]);
      sheet.getRange(1, 1, 1, need).setFontWeight('bold');
      break;
    }
  }
  return sheet;
}

function webGetImportantDates_() {
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ensureImportantDatesSchema_(ss.getSheetByName(TABS.IMPORTANT_DATES));
  var dates = [];
  if (sheet && sheet.getLastRow() >= 2) {
    var rows = sheet.getDataRange().getValues();
    var hdrs = rows[0];
    // Resolved here, not in the browser: the Date column now accepts rules, and
    // a second rule parser in client JS would be guaranteed to drift from this
    // one. The dashboard reads nextDate/daysUntil rather than parsing Date.
    var ruleRows = ruleRowsFromSheetValues_(rows);
    var today    = new Date();
    today = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    var tz = Session.getScriptTimeZone();

    rows.slice(1).forEach(function(r) {
      if (!r[0]) return;
      var obj = {}; hdrs.forEach(function(h, i) { obj[h] = r[i]; });
      try {
        var occ = nextOccurrence_(r[1], today, ruleRows);
        obj.nextDate  = occ ? Utilities.formatDate(occ, tz, 'yyyy-MM-dd') : null;
        obj.daysUntil = occ ? Math.round((occ.getTime() - today.getTime()) / 86400000) : null;
      } catch (err) {
        obj.nextDate = null; obj.daysUntil = null;
      }
      obj.isRule = !!parseDateRule_(r[1]);
      dates.push(obj);
    });
  }
  return { ok: true, dates: dates };
}

function webAddImportantDate_(e) {
  var p         = e.parameter || {};
  var label     = (p.label     || '').trim();
  var date      = (p.date      || '').trim();
  var person    = (p.person    || '').trim();
  var recurring = (p.recurring || 'Yes').trim();
  var leadTime  = parseInt(p.leadTime || '30', 10);
  var notes     = (p.notes     || '').trim();
  var addToCal  = (p.addToCalendar || '').trim();
  var calLead   = (p.calendarLeadDays || '').toString().trim();
  if (!label || !date) return { ok: false, error: 'label and date required' };
  // #316: the next date, the reminders and the calendar, before it's written.
  var lines = []; try { lines = idSavePreview_({ date: date, label: label, person: person, leadTime: p.leadTime || '', addToCalendar: addToCal, calendarLeadDays: calLead }, ''); } catch (err) { Logger.log('add_important_date lines: ' + err.message); }
  if (p.preview) return { ok: true, preview: true, lines: roSayLines_(lines, p.reachOut, person) };
  var id = 'id_' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('_') : '');
  var ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  ensureImportantDatesSchema_(ss.getSheetByName(TABS.IMPORTANT_DATES))
    .appendRow([id, date, label, person, recurring, leadTime, notes, '', addToCal, calLead, '', typeof roHow_ === 'function' ? roHow_(p.reachOut) : '']);
  return { ok: true, entry: { ID: id, Date: date, Label: label, Person: person,
                               Recurring: recurring, 'Lead Time Days': leadTime, Notes: notes, 'Last Actioned Year': '',
                               'Add to Calendar': addToCal, 'Calendar Lead Days': calLead, 'Last Calendar Year': '', 'Reach Out': typeof roHow_ === 'function' ? roHow_(p.reachOut) : '' }, lines: roSayLines_(lines, p.reachOut, person) };
}

/** Adds the Reach out line to an Important Date's save words (#293). */
function roSayLines_(lines, reachOut, person) {
  var how = typeof roHow_ === 'function' ? roHow_(reachOut) : '';
  return how ? (lines || []).concat([{ t: (how === 'Call' ? '📞 A Google Task to call ' : '💬 A Google Task to text ') + (person || 'them') + ' on the day' }]) : (lines || []);
}

function webUpdateImportantDate_(e) {
  var p     = e.parameter || {};
  var id    = (p.id || '').trim();
  if (!id) return { ok: false, error: 'id required' };
  // #316: the same lines before (preview, written nowhere) and after.
  var lines = []; try { lines = idSavePreview_({ date: p.date, label: p.label, person: p.person, leadTime: p.leadTime, addToCalendar: p.addToCalendar, calendarLeadDays: p.calendarLeadDays }, id); } catch (err) { Logger.log('update_important_date lines: ' + err.message); }
  if (p.preview) return { ok: true, preview: true, lines: roSayLines_(lines, p.reachOut, p.person) };
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ensureImportantDatesSchema_(ss.getSheetByName(TABS.IMPORTANT_DATES));
  var rows  = sheet.getDataRange().getValues();
  var hdrs  = rows[0];
  var idIdx = hdrs.indexOf('ID');
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][idIdx]).trim() !== id) continue;
    var rowNum = i + 1;
    var fields = {
      'Date':           (p.date      || String(rows[i][hdrs.indexOf('Date')])).trim(),
      'Label':          (p.label     || String(rows[i][hdrs.indexOf('Label')])).trim(),
      'Person':         (p.person    !== undefined ? p.person    : String(rows[i][hdrs.indexOf('Person')])).trim(),
      'Recurring':      (p.recurring || String(rows[i][hdrs.indexOf('Recurring')])).trim(),
      'Lead Time Days': p.leadTime !== undefined ? parseInt(p.leadTime, 10) : rows[i][hdrs.indexOf('Lead Time Days')],
      'Notes':          (p.notes     !== undefined ? p.notes     : String(rows[i][hdrs.indexOf('Notes')])).trim(),
    };
    // Changing when or whether an occasion lands on a calendar must clear the
    // stamp, or the edit would not take effect until next year.
    if (p.addToCalendar !== undefined || p.date !== undefined) {
      fields['Add to Calendar'] = (p.addToCalendar !== undefined
        ? p.addToCalendar
        : String(rows[i][hdrs.indexOf('Add to Calendar')] || '')).trim();
      fields['Last Calendar Year'] = '';
    }
    if (p.calendarLeadDays !== undefined) {
      fields['Calendar Lead Days'] = String(p.calendarLeadDays).trim();
    }
    // ReachOut.js: Call / Text makes a Google Task on the day; blank, nothing.
    if (p.reachOut !== undefined && typeof roHow_ === 'function') fields['Reach Out'] = roHow_(p.reachOut);
    hdrs.forEach(function(h, ci) {
      if (fields[h] !== undefined) sheet.getRange(rowNum, ci + 1).setValue(fields[h]);
    });
    return { ok: true, id: id, lines: roSayLines_(lines, p.reachOut, fields.Person) };
  }
  return { ok: false, error: 'not found' };
}

function webDeleteImportantDate_(e) {
  var id = ((e.parameter && e.parameter.id) || '').trim();
  if (!id) return { ok: false, error: 'id required' };
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.IMPORTANT_DATES);
  var rows  = sheet.getDataRange().getValues();
  for (var i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][0]).trim() === id) { sheet.deleteRow(i + 1); return { ok: true, id: id }; }
  }
  return { ok: false, error: 'not found' };
}

// ---- Traveler Profiles (Issue #123) ----------------------------------------

// The profile routes now live in TravelerProfiles.js (issue #227): webGetProfiles_,
// webSaveProfile_ and webDeleteProfile_ read and write Traveler Items.

// ---------------------------------------------------------------------------

function webPreviewCalendarBirthdays_() {
  var found    = [];
  var now      = new Date();
  var lookAhead = new Date(now.getFullYear() + 1, 11, 31);
  CalendarApp.getAllCalendars().forEach(function(cal) {
    var name = cal.getName().toLowerCase();
    if (name.indexOf('birthday') === -1 && name.indexOf('contact') === -1) return;
    cal.getEvents(now, lookAhead).forEach(function(ev) {
      var title  = ev.getTitle();
      var start  = ev.getStartTime();
      var mm     = String(start.getMonth() + 1).padStart(2, '0');
      var dd     = String(start.getDate()).padStart(2, '0');
      var person = title.replace(/'?s?\s*birthday\s*$/i, '').trim();
      if (!found.find(function(f) { return f.person === person; })) {
        found.push({ person: person, date: mm + '-' + dd, label: person + "'s Birthday" });
      }
    });
  });
  found.sort(function(a, b) { return a.person.localeCompare(b.person); });
  // Reach out: anniversaries and other yearly occasions on Joint Chaos, as suggestions to approve one by one.
  try {
    var have = {}, sheet = SpreadsheetApp.openById(CONFIG.SHEET_ID).getSheetByName(TABS.IMPORTANT_DATES);
    if (sheet && sheet.getLastRow() >= 2) sheet.getRange(2, 1, sheet.getLastRow() - 1, 4).getValues().forEach(function(r) { have[bdImportKey_(r[3], r[2])] = true; });
    var evs = [], horizon = new Date(now.getTime() + 366 * 86400000);
    CalendarApp.getAllCalendars().forEach(function(cal) {
      if (cal.getName().toLowerCase().indexOf('joint chaos') === -1) return;
      cal.getEvents(now, horizon).forEach(function(ev) {
        if (!ev.isAllDayEvent()) return;
        var d = ev.getAllDayStartDate();
        evs.push({ title: ev.getTitle(), md: String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'),
                   recurring: ev.isRecurringEvent(), desc: ev.getDescription() || '' });
      });
    });
    found = found.concat(bdOccasionPicks_(evs, have));
  } catch (err) { Logger.log('preview_calendar_birthdays occasions: ' + err.message); }
  return { ok: true, previews: found };
}

/** Pure: yearly occasions from Joint Chaos to suggest. Recurring all-day events seen once in the year,
 *  not birthdays (those sync nightly), not VERA's own (✦ or a VERA-DATE marker), not already a date. */
function bdOccasionPicks_(evs, have) {
  var t = function(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); };
  var seen = {}, out = [];
  (evs || []).forEach(function(e) { var k = t(e.title).toLowerCase(); seen[k] = (seen[k] || 0) + 1; });
  (evs || []).forEach(function(e) {
    var title = t(e.title), k = title.toLowerCase();
    if (!title || !e.recurring || seen[k] !== 1) return;
    if (/birthday/i.test(title) || /^✦/.test(title) || /VERA-DATE:/.test(e.desc || '')) return;
    var anniv = /anniversary/i.test(title);
    var person = anniv ? title.replace(/'?s?\s*(wedding\s+)?anniversary\s*$/i, '').trim() || title : title.replace(/'s\s.*$/, '').trim();
    if (have && have[bdImportKey_(person, title)]) return;
    out.push({ person: person, date: e.md, label: title, kind: anniv ? 'anniversary' : 'occasion' });
  });
  out.sort(function(a, b) { return a.date.localeCompare(b.date); });
  return out;
}

function webImportCalendarBirthdays_(e) {
  var entries = JSON.parse((e.parameter && e.parameter.entries) || '[]');
  var ss      = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet   = ss.getSheetByName(TABS.IMPORTANT_DATES);
  // #278: an entry already in Important Dates (same person and label) is skipped, and the reply says which.
  var have = {}, added = [], skipped = [];
  if (sheet && sheet.getLastRow() >= 2) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 4).getValues().forEach(function(r) { have[bdImportKey_(r[3], r[2])] = true; });
  }
  entries.forEach(function(en) {
    var key = bdImportKey_(en.person, en.label);
    if (have[key]) { skipped.push(String(en.person || en.label || '')); return; }
    have[key] = true;
    var id = 'id_' + Date.now() + '_' + Utilities.getUuid().replace(/-/g, '').slice(0, 8);   // IdCheck.js
    sheet.appendRow([id, en.date, en.label, en.person, 'Yes', 30, '', '']);
    added.push(String(en.person || en.label || ''));
    Utilities.sleep(50);
  });
  return { ok: true, count: added.length, added: added, skipped: skipped };
}

/** Pure: the same date for the import's duplicate check: person and label, case and spaces ignored. */
function bdImportKey_(person, label) {
  var t = function(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().toLowerCase(); };
  return t(person) + '|' + t(label);
}

// ---- Chores (Issue #124) ----------------------------------------------------

function webGetChores_() {
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.CHORES);
  var chores = [], today = hfToday_(), homeNames = {};
  try { hmHomes_().forEach(function(h) { homeNames[h.id] = h.nickname || h.name; }); } catch (hmErr) {}
  if (sheet && sheet.getLastRow() >= 2) {
    var rows = sheet.getDataRange().getValues();
    var hdrs = rows[0];
    rows.slice(1).forEach(function(r) {
      if (!r[0]) return;
      var obj = {};
      hdrs.forEach(function(h, i) { obj[h] = (h === 'Last Done' || h === 'Due By') ? hfYmd_(r[i]) : r[i]; });
      var up = hfUpkeepState_(obj, today);   // quarterly, seasonal, yearly, or a home's job: tracked by date (HomeFront.js)
      if (up) obj.upkeep = up;
      if (String(obj.Home || '').trim()) obj.homeName = homeNames[String(obj.Home).trim()] || 'a home';   // HomeUpkeep.js (#274)
      chores.push(obj);
    });
  }
  return { ok: true, chores: chores };
}

function webAddChore_(e) {
  var p       = e.parameter || {};
  var chore   = (p.chore   || '').trim();
  var cadence = (p.cadence || 'Daily').trim();
  if (!chore) return { ok: false, error: 'chore required' };
  var dueBy = hfYmd_(p.dueBy || '');   // upkeep only: "by Nov 15"
  var sheet = hfChoresSheet_();
  var sort  = sheet.getLastRow(); // append at end of cadence group
  var id    = 'ch_' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('_') : '');
  var added = new Date().toISOString().slice(0, 10);
  sheet.appendRow([id, chore, cadence, sort, false, '', added, '', dueBy]);
  var owner = chOwner_(p.owner);   // Chores.js
  sheet.getRange(sheet.getLastRow(), chCol_(sheet, 'Owner') + 1).setValue(owner);
  var out = { ID: id, Chore: chore, Cadence: cadence, Sort: sort, Checked: false, 'Checked At': '', 'Added Date': added, 'Last Done': '', 'Due By': dueBy, Owner: owner, 'Checked By': '' };
  var up = hfUpkeepState_(out, hfToday_());
  if (up) out.upkeep = up;
  return { ok: true, chore: out };
}

function webDeleteChore_(e) {
  var id = ((e.parameter && e.parameter.id) || '').trim();
  if (!id) return { ok: false, error: 'id required' };
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.CHORES);
  var rows  = sheet.getDataRange().getValues();
  for (var i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][0]).trim() === id) { sheet.deleteRow(i + 1); return { ok: true, id: id }; }
  }
  return { ok: false, error: 'not found' };
}

function webToggleChore_(e) {
  var id      = ((e.parameter && e.parameter.id)      || '').trim();
  var checked = ((e.parameter && e.parameter.checked) || 'false') === 'true';
  if (!id) return { ok: false, error: 'id required' };
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.CHORES);
  var rows  = sheet.getDataRange().getValues();
  var hdrs  = rows[0];
  var checkedIdx   = hdrs.indexOf('Checked');
  var checkedAtIdx = hdrs.indexOf('Checked At');
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === id) {
      sheet.getRange(i + 1, checkedIdx + 1).setValue(checked);
      var at = checked ? new Date().toISOString() : '';
      if (checkedAtIdx !== -1) {
        sheet.getRange(i + 1, checkedAtIdx + 1).setValue(at);
      }
      var by = checked ? chWho_() : '';   // Chores.js: who ticked it
      sheet.getRange(i + 1, chCol_(sheet, 'Checked By') + 1).setValue(by);
      // A tied chore's open Task is done with it (#306).
      var taskClosed = false;
      if (checked && typeof chCloseTask_ === 'function') { try { taskClosed = chCloseTask_(id); } catch (tErr) { Logger.log('toggle_chore task: ' + tErr.message); } }
      return { ok: true, id: id, checked: checked, checkedAt: at, checkedBy: by, taskClosed: taskClosed, message: taskClosed ? 'Done in both: Chores and Tasks.' : '' };
    }
  }
  return { ok: false, error: 'not found' };
}

function webUpdateChore_(e) {
  var p       = e.parameter || {};
  var id      = (p.id      || '').trim();
  var chore   = (p.chore   || '').trim();
  var cadence = (p.cadence || '').trim();
  if (!id) return { ok: false, error: 'id required' };
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.CHORES);
  var rows  = sheet.getDataRange().getValues();
  var hdrs  = rows[0];
  var choreIdx   = hdrs.indexOf('Chore');
  var cadenceIdx = hdrs.indexOf('Cadence');
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === id) {
      if (chore   && choreIdx   !== -1) sheet.getRange(i + 1, choreIdx   + 1).setValue(chore);
      if (cadence && cadenceIdx !== -1) sheet.getRange(i + 1, cadenceIdx + 1).setValue(cadence);
      if (p.owner != null && p.owner !== '') sheet.getRange(i + 1, chCol_(sheet, 'Owner') + 1).setValue(chOwner_(p.owner));   // Chores.js
      if (p.sitter != null && p.sitter !== '') sheet.getRange(i + 1, chCol_(sheet, 'For Sitter') + 1).setValue(String(p.sitter) === 'true');   // GuestPage.js: on every sitter's Jobs
      // Tie to Tasks (#306): Off / When due / Always, then its Task is made or removed right away.
      if (p.tie != null && typeof chTie_ === 'function') {
        var tie = chTie_(p.tie);
        sheet.getRange(i + 1, chCol_(sheet, CH_TIE_COL_) + 1).setValue(tie);
        var name = String(rows[i][choreIdx] || chore).trim(), r = { made: 0, removed: 0 };
        try { r = chSyncTasks_(Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'), id); } catch (sErr) { Logger.log('update_chore tie: ' + sErr.message); }
        var msg = tie ? 'Tied to Tasks: ' + name + ' (' + tie.toLowerCase() + ')' + (r.made ? '. Its Task is in your list.' : '. Its Task appears ' + (tie === 'Always' ? 'once it’s unticked.' : 'near the end of its window.'))
                      : 'Untied: ' + name + (r.removed ? '. Its open Task is removed.' : '.');
        return { ok: true, id: id, tie: tie, made: r.made, removed: r.removed, message: msg };
      }
      return { ok: true, id: id };
    }
  }
  return { ok: false, error: 'not found' };
}

// ============================================================
// RESELL LIST (Issue #170)
// ============================================================

function webGetResellList_() {
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.RESELL_LIST);
  var items = [];
  if (sheet && sheet.getLastRow() >= 2) {
    var rows = sheet.getDataRange().getValues();
    var hdrs = rows[0];
    var tz = Session.getScriptTimeZone();
    rows.slice(1).forEach(function(r) {
      if (!r[0]) return;
      var obj = {};
      hdrs.forEach(function(h, i) { obj[h] = r[i] instanceof Date ? rsYmd_(r[i], tz) : r[i]; });   // Resell.js: dates as yyyy-MM-dd
      items.push(obj);
    });
  }
  return { ok: true, items: items };
}

function webAddResellItem_(e) {
  var p    = e.parameter || {};
  var item = (p.item || '').trim();
  if (!item) return { ok: false, error: 'item required' };
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.RESELL_LIST);
  var id    = 'rs_' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('_') : '');
  var added = new Date().toISOString().slice(0, 10);
  var askP  = p.askingPrice   ? parseFloat(p.askingPrice)   : '';
  var origP = p.originalPrice ? parseFloat(p.originalPrice) : '';
  sheet.appendRow([id, item, p.category || 'Other', askP, origP,
                   p.platform || '', p.priority || 'Medium', 'Unlisted', p.notes || '', added]);
  return { ok: true, item: {
    ID: id, Item: item, Category: p.category || 'Other',
    'Asking Price': askP, 'Original Price': origP,
    Platform: p.platform || '', Priority: p.priority || 'Medium',
    Status: 'Unlisted', Notes: p.notes || '', 'Added Date': added
  }};
}

function webDeleteResellItem_(e) {
  var id = ((e.parameter && e.parameter.id) || '').trim();
  if (!id) return { ok: false, error: 'id required' };
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.RESELL_LIST);
  var rows  = sheet.getDataRange().getValues();
  for (var i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][0]).trim() === id) { sheet.deleteRow(i + 1); return { ok: true }; }
  }
  return { ok: false, error: 'not found' };
}

function webUpdateResellItem_(e) {
  var p  = e.parameter || {};
  var id = (p.id || '').trim();
  if (!id) return { ok: false, error: 'id required' };
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.RESELL_LIST);
  var rows  = sheet.getDataRange().getValues();
  var hdrs  = rows[0];
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() !== id) continue;
    var stamps = rsApplyStamps_(sheet, hdrs, rows[i], i + 1, p);   // Resell.js: Listed / Sold / Dropped dates, before the fields change
    var fields = {
      'Item':           p.item          !== undefined ? (p.item || '').trim()                                : undefined,
      'Category':       p.category      !== undefined ? p.category                                          : undefined,
      'Asking Price':   p.askingPrice   !== undefined ? (p.askingPrice   ? parseFloat(p.askingPrice)   : '') : undefined,
      'Original Price': p.originalPrice !== undefined ? (p.originalPrice ? parseFloat(p.originalPrice) : '') : undefined,
      'Platform':       p.platform      !== undefined ? p.platform                                          : undefined,
      'Priority':       p.priority      !== undefined ? p.priority                                          : undefined,
      'Status':         p.status        !== undefined ? p.status                                            : undefined,
      'Notes':          p.notes         !== undefined ? p.notes                                             : undefined
    };
    Object.keys(fields).forEach(function(key) {
      if (fields[key] === undefined) return;
      var col = hdrs.indexOf(key);
      if (col !== -1) sheet.getRange(i + 1, col + 1).setValue(fields[key]);
    });
    return { ok: true, stamps: stamps };
  }
  return { ok: false, error: 'not found' };
}

// ============================================================
// CONTRACTS (Issue #146)
// ============================================================

function webGetContracts_() {
  return { ok: true, contracts: getContracts_() };
}

function webAddContract_(e) {
  var p = e.parameter || {};
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.CONTRACTS);
  var id    = 'con_' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('_') : '');
  var tz    = Session.getScriptTimeZone();
  sheet.appendRow([
    id,
    (p.name         || '').trim(),
    (p.category     || '').trim(),
    (p.counterparty || '').trim(),
    (p.startDate    || ''),
    (p.endDate      || ''),
    (p.autoRenews   || 'Unknown'),
    ctNoticeCell_(p.noticeDays),   // Contracts.js: its own notice period, or blank for its kind's default
    p.monthlyCost !== '' && p.monthlyCost !== undefined ? Number(p.monthlyCost) : '',
    (p.status       || 'Active'),
    (p.docLink      || ''),
    (p.notes        || '')
  ]);
  if (p.paidThrough !== undefined && typeof hrSetPaid_ === 'function') hrSetPaid_(sheet, sheet.getLastRow(), p.paidThrough);   // HomeRent.js
  if (p.rentOn !== undefined && typeof hrSetOn_ === 'function') hrSetOn_(sheet, sheet.getLastRow(), p.rentOn);
  if (p.rentDay !== undefined && typeof hrSetDay_ === 'function') hrSetDay_(sheet, sheet.getLastRow(), p.rentDay);
  return { ok: true, id: id, rent: typeof hrSyncFor_ === 'function' ? hrSyncFor_(id) : '' };   // HomeRent.js
}

function webUpdateContract_(e) {
  var p  = e.parameter || {};
  var id = (p.id || '').trim();
  if (!id) return { ok: false, error: 'id required' };
  if (p.preview) return { ok: true, preview: true, lines: typeof hmContractEndLines_ === 'function' ? hmContractEndLines_(id, p.endDate) : [] };   // #316 (Homes.js)
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.CONTRACTS);
  if (!sheet || sheet.getLastRow() < 2) return { ok: false, error: 'no data' };
  var data = sheet.getRange(2, 1, sheet.getLastRow() - 1, CONTRACT_HEADERS.length).getValues();
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][0]).trim() === id) {
      var row = i + 2;
      var fields = {
        'Name':               p.name,
        'Category':           p.category,
        'Counterparty':       p.counterparty,
        'Start Date':         p.startDate,
        'End Date':           p.endDate,
        'Auto-Renews':        p.autoRenews,
        'Notice Period Days': p.noticeDays !== undefined ? ctNoticeCell_(p.noticeDays) : undefined,
        'Monthly Cost':       p.monthlyCost !== undefined ? (p.monthlyCost !== '' ? Number(p.monthlyCost) : '') : undefined,
        'Status':             p.status,
        'Document Link':      p.docLink,
        'Notes':              p.notes
      };
      CONTRACT_HEADERS.forEach(function(hdr, col) {
        if (fields[hdr] !== undefined) {
          sheet.getRange(row, col + 1).setValue(fields[hdr]);
        }
      });
      if (p.paidThrough !== undefined && typeof hrSetPaid_ === 'function') hrSetPaid_(sheet, row, p.paidThrough);
      if (p.rentOn !== undefined && typeof hrSetOn_ === 'function') hrSetOn_(sheet, row, p.rentOn);
      if (p.rentDay !== undefined && typeof hrSetDay_ === 'function') hrSetDay_(sheet, row, p.rentDay);
      // HomeRent.js: a lease's new end date, amount or status moves its rent days on Bills.
      return { ok: true, id: id, rent: typeof hrSyncFor_ === 'function' ? hrSyncFor_(id) : '' };
    }
  }
  return { ok: false, error: 'not found' };
}

function webDeleteContract_(e) {
  var p  = e.parameter || {};
  var id = (p.id || '').trim();
  if (!id) return { ok: false, error: 'id required' };
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.CONTRACTS);
  if (!sheet || sheet.getLastRow() < 2) return { ok: false, error: 'no data' };
  var data = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][0]).trim() === id) {
      sheet.deleteRow(i + 2);
      return { ok: true };
    }
  }
  return { ok: false, error: 'not found' };
}

// Log a renewal or termination action — updates contract status and
// resolves any open contract_expiry flag for this contract.
function webLogContractAction_(e) {
  var p      = e.parameter || {};
  var id     = (p.id || '').trim();
  // 'Renewed' | 'Terminated'. Sent as outcome: the route name already uses action (a second action
  // in the same URL never arrived). action is still read for older callers.
  var action = String(p.outcome || (p.action !== 'log_contract_action' ? p.action : '') || '').trim();
  var newEndDate = (p.newEndDate || '').trim(); // for renewals
  if (!id || !action) return { ok: false, error: 'id and action required' };

  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.CONTRACTS);
  if (!sheet || sheet.getLastRow() < 2) return { ok: false, error: 'no data' };
  var data = sheet.getRange(2, 1, sheet.getLastRow() - 1, CONTRACT_HEADERS.length).getValues();
  var found = false;
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][0]).trim() === id) {
      var row = i + 2;
      // Update Status
      sheet.getRange(row, CONTRACT_HEADERS.indexOf('Status') + 1).setValue(action);
      // Update End Date if renewing with new date
      if (action === 'Renewed' && newEndDate) {
        sheet.getRange(row, CONTRACT_HEADERS.indexOf('End Date') + 1).setValue(newEndDate);
        // Reset status back to Active for the renewed term
        sheet.getRange(row, CONTRACT_HEADERS.indexOf('Status') + 1).setValue('Active');
      }
      found = true;
      break;
    }
  }
  if (!found) return { ok: false, error: 'not found' };

  // Resolve the open contract_expiry flag if it exists
  var flagKey   = 'contract_expiry_' + id;
  var flagSheet = ss.getSheetByName(TABS.FLAGS);
  if (flagSheet && flagSheet.getLastRow() > 1) {
    var flags = flagSheet.getRange(2, 1, flagSheet.getLastRow() - 1, FLAG_HEADERS.length).getValues();
    flags.forEach(function(r, fi) {
      if (String(r[9]).trim() === flagKey && String(r[8]).toLowerCase() !== 'yes') {
        flagSheet.getRange(fi + 2, FLAG_HEADERS.indexOf('Resolved') + 1).setValue('Yes');
      }
    });
  }

  // HomeRent.js: a renewed lease's rent days run to the new end; a terminated one's stop.
  return { ok: true, rent: typeof hrSyncFor_ === 'function' ? hrSyncFor_(id) : '' };
}

// ============================================================
// VEHICLES (Issue #125)
// ============================================================

function webGetVehicles_() {
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.VEHICLES);
  if (!sheet || sheet.getLastRow() < 2) return { ok: true, vehicles: [] };
  var hdrs  = VEHICLE_HEADERS;
  // A tab made before a column was added has fewer columns: read what it has (#245).
  var width = Math.min(hdrs.length, sheet.getMaxColumns ? sheet.getMaxColumns() : hdrs.length);
  var rows  = sheet.getRange(2, 1, sheet.getLastRow() - 1, width).getValues();
  var today = new Date(); today.setHours(0, 0, 0, 0);
  var todayIso = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  // Miles over time (VehicleMiles.js): every reading, read once for all the cars.
  var vmAll = {}, vmTyp = 12000;
  if (typeof vmReadings_ === 'function') { try { vmAll = vmReadings_(); vmTyp = vmTypical_(getConfigValues()); } catch (vmErr) { Logger.log('get_vehicles miles: ' + vmErr.message); } }

  var vehicles = rows.map(function(row) {
    var v = {};
    hdrs.forEach(function(h, i) { v[h] = row[i]; });
    if (!v['ID']) return null;

    function daysUntil(val) {
      if (!val) return null;
      var d = new Date(val); d.setHours(0, 0, 0, 0);
      return Math.round((d - today) / 86400000);
    }

    v.registrationDays       = daysUntil(v['Registration Expiry']);
    v.insuranceDays          = daysUntil(v['Insurance Expiry']);
    v.warrantyB2bDays        = daysUntil(v['Warranty Expiry (B2B)']);
    v.warrantyPowertrainDays = daysUntil(v['Warranty Expiry (Powertrain)']);
    v.serviceDays            = daysUntil(v['Next Service']);
    v.emissionDays           = daysUntil(v['Emission Inspection Expiry']);
    v.safetyDays             = daysUntil(v['Safety Inspection Expiry']);

    var curMi       = parseFloat(v['Current Mileage'])        || null;
    var lastOilMi   = parseFloat(v['Last Oil Change Mileage']) || null;
    var oilInterval = parseFloat(v['Oil Interval (mi)'])      || 5000;
    v.milesUntilOilChange = (curMi !== null && lastOilMi !== null)
      ? (lastOilMi + oilInterval) - curMi : null;

    var tireLastMi   = parseFloat(v['Tires Last Replaced Mileage']) || null;
    var tireInterval = parseFloat(v['Tire Interval (mi)'])          || 50000;
    v.milesUntilTireChange = (curMi !== null && tireLastMi !== null)
      ? (tireLastMi + tireInterval) - curMi : null;

    // What's coming up, by the same rules as the renewal flags (Renewals.js, #245).
    var r = renewalItems_(v, todayIso);
    v.comingUp = r.coming; v.history = r.history; v.milesAge = r.milesAge; v.milesStale = r.milesStale; v.name = renewalVehicleName_(v); v.body = renewalBodyOf_(v);
    // Its upkeep list and last visits (VehicleUpkeep.js #290).
    if (typeof vuForVehicle_ === 'function') { try { var vu = vuForVehicle_(String(v['ID']).trim(), curMi || 0, todayIso); v.upkeep = vu.upkeep; v.visits = vu.visits; } catch (vuErr) { Logger.log('get_vehicles upkeep: ' + vuErr.message); } }
    // Miles over time: the card's line ("Last 12 months: …") and the newest readings.
    if (typeof vmForVehicle_ === 'function') { try { var vm = vmForVehicle_(v, vmAll, vmTyp); v.milesLine = vm.line; v.milesLog = vm.log; } catch (vmErr2) { Logger.log('get_vehicles miles line: ' + vmErr2.message); } }
    hdrs.forEach(function(h) { if (v[h] instanceof Date) v[h] = renewalIso_(v[h]); });

    return v;
  }).filter(function(v) { return v !== null; });

  return { ok: true, vehicles: vehicles };
}

function webAddVehicle_(e) {
  var p     = e.parameter || {};
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.VEHICLES);
  var id    = 'veh_' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('_') : '');
  if (p['Current Mileage'] && !p['Mileage Updated']) p['Mileage Updated'] = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');   // #245
  var row   = VEHICLE_HEADERS.map(function(h) {
    if (h === 'ID') return id;
    return p[h] !== undefined ? p[h] : '';
  });
  sheet.appendRow(row);
  if (p['Current Mileage'] && typeof vmLog_ === 'function') vmLog_(id, p['Current Mileage'], p['Mileage Updated'], 'added');   // VehicleMiles.js
  return { ok: true, vehicle: webGetVehicleById_(ss, id) };
}

function webDeleteVehicle_(e) {
  var p  = e.parameter || {};
  var id = (p.id || '').trim();
  if (!id) return { ok: false, error: 'id required' };
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.VEHICLES);
  if (!sheet || sheet.getLastRow() < 2) return { ok: false, error: 'no data' };
  var ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === id) {
      sheet.deleteRow(i + 2);
      return { ok: true };
    }
  }
  return { ok: false, error: 'not found' };
}

function webVehicleOilChange_(e) {
  var p  = e.parameter || {};
  var id = (p.id || '').trim();
  if (!id) return { ok: false, error: 'id required' };
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.VEHICLES);
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var fields = { 'Last Oil Change Date': today };
  if (p.currentMileage) {
    fields['Last Oil Change Mileage'] = p.currentMileage;
    fields['Current Mileage']         = p.currentMileage;
  }
  _vehicleSetFields_(sheet, id, fields);
  return { ok: true, vehicle: webGetVehicleById_(ss, id) };
}

function webVehicleService_(e) {
  var p  = e.parameter || {};
  var id = (p.id || '').trim();
  if (!id) return { ok: false, error: 'id required' };
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.VEHICLES);
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var on = /^\d{4}-\d{2}-\d{2}$/.test(String(p.date || '')) ? String(p.date) : today;
  if (on > today) return { ok: false, error: 'The service date can\'t be in the future' };
  // Done… (#245): Last Service, and Next Service one interval on (Service Interval (mo), else 6).
  var v = webGetVehicleById_(ss, id);
  var months = (v && parseInt(v['Service Interval (mo)'], 10)) || 6;
  var fields = { 'Last Service': on, 'Next Service': renewalAddMonths_(on, months) };
  if (p.currentMileage) fields['Current Mileage'] = p.currentMileage;
  _vehicleSetFields_(sheet, id, fields);
  return { ok: true, vehicle: webGetVehicleById_(ss, id) };
}

function webVehicleMileage_(e) {
  var p  = e.parameter || {};
  var id = (p.id || '').trim();
  if (!id) return { ok: false, error: 'id required' };
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.VEHICLES);
  _vehicleSetFields_(sheet, id, { 'Current Mileage': p.mileage || '' });
  return { ok: true, vehicle: webGetVehicleById_(ss, id) };
}

function webVehicleTireChange_(e) {
  var p  = e.parameter || {};
  var id = (p.id || '').trim();
  if (!id) return { ok: false, error: 'id required' };
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.VEHICLES);
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var fields = { 'Tires Last Replaced Date': today };
  if (p.currentMileage) {
    fields['Tires Last Replaced Mileage'] = p.currentMileage;
    fields['Current Mileage']             = p.currentMileage;
  }
  _vehicleSetFields_(sheet, id, fields);
  return { ok: true, vehicle: webGetVehicleById_(ss, id) };
}

function webVehicleEmissionInspect_(e) {
  var p  = e.parameter || {};
  var id = (p.id || '').trim();
  if (!id) return { ok: false, error: 'id required' };
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.VEHICLES);
  _vehicleSetFields_(sheet, id, { 'Emission Inspection Expiry': p.expiryDate || '' });
  return { ok: true, vehicle: webGetVehicleById_(ss, id) };
}

function webVehicleSafetyInspect_(e) {
  var p  = e.parameter || {};
  var id = (p.id || '').trim();
  if (!id) return { ok: false, error: 'id required' };
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.VEHICLES);
  _vehicleSetFields_(sheet, id, { 'Safety Inspection Expiry': p.expiryDate || '' });
  return { ok: true, vehicle: webGetVehicleById_(ss, id) };
}

/**
 * Sets cells on one vehicle's row, by header. → true when the vehicle was found.
 * New miles stamp Mileage Updated (#245); a tab made before that column existed gets
 * it at the end (the header is labelled, no column moves).
 */
function _vehicleSetFields_(sheet, id, fields) {
  if (!sheet || sheet.getLastRow() < 2) return false;
  if (fields['Current Mileage'] !== undefined && fields['Current Mileage'] !== '' && fields['Mileage Updated'] === undefined) {
    fields['Mileage Updated'] = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  var need = 0;
  Object.keys(fields).forEach(function(h) { need = Math.max(need, VEHICLE_HEADERS.indexOf(h) + 1); });
  if (sheet.getMaxColumns && need > sheet.getMaxColumns()) sheet.insertColumnsAfter(sheet.getMaxColumns(), need - sheet.getMaxColumns());
  if (need) {
    var head = sheet.getRange(1, need);
    if (!String(head.getValue() || '').trim()) head.setValue(VEHICLE_HEADERS[need - 1]);
  }
  var ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === id) {
      var rowNum = i + 2;
      Object.keys(fields).forEach(function(hdr) {
        var col = VEHICLE_HEADERS.indexOf(hdr);
        if (col !== -1) sheet.getRange(rowNum, col + 1).setValue(fields[hdr]);
      });
      // Miles over time (VehicleMiles.js): every new reading is kept with its date. An upkeep
      // visit's miles (_milesOn) are already in the Vehicle Upkeep Log on the visit's day, and
      // leave with it when the visit is undone, so they aren't kept twice.
      if (fields['Current Mileage'] !== undefined && fields['Current Mileage'] !== '' && !fields._milesOn && typeof vmLog_ === 'function') vmLog_(id, fields['Current Mileage'], fields['Mileage Updated'], 'update');
      return true;
    }
  }
  return false;
}

function webGetVehicleById_(ss, id) {
  var result   = webGetVehicles_();
  var vehicles = result.vehicles || [];
  for (var i = 0; i < vehicles.length; i++) {
    if (String(vehicles[i]['ID']).trim() === id) return vehicles[i];
  }
  return null;
}

// ============================================================
// FINANCIAL GOALS (Issue #127)
// ============================================================

function webGetFinancialGoals_() {
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.FINANCIAL_GOALS);
  if (!sheet || sheet.getLastRow() < 2) return { ok: true, goals: [] };
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, FINANCIAL_GOAL_HEADERS.length).getValues();
  var goals = rows.map(function(row) {
    var id = String(row[0]).trim();
    if (!id) return null;
    return {
      id:                  id,
      name:                String(row[1]).trim(),
      targetAmount:        Number(row[2]) || 0,
      currentAmount:       Number(row[3]) || 0,
      monthlyContribution: Number(row[4]) || 0,
      targetDate:          row[5] ? Utilities.formatDate(new Date(row[5]), Session.getScriptTimeZone(), 'yyyy-MM-dd') : '',
      apy:                 Number(row[6]) || 0,
      owner:               String(row[7]).trim() || 'Joint',
      account:             String(row[8]).trim(),
      status:              String(row[9]).trim() || 'Active',
      notes:               String(row[10]).trim(),
      createdAt:           row[11] ? String(row[11]) : ''
    };
  }).filter(function(g) { return g !== null; });
  return { ok: true, goals: goals };
}

function webAddFinancialGoal_(e) {
  var p     = e.parameter || {};
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.FINANCIAL_GOALS);
  var id    = 'fg_' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('_') : '');
  var tz    = Session.getScriptTimeZone();
  sheet.appendRow([
    id,
    (p.name                || '').trim(),
    Number(p.targetAmount)        || 0,
    Number(p.currentAmount)       || 0,
    Number(p.monthlyContribution) || 0,
    (p.targetDate          || ''),
    Number(p.apy)                 || 0,
    (p.owner               || 'Joint'),
    (p.account             || ''),
    (p.status              || 'Active'),
    (p.notes               || ''),
    Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd')
  ]);
  return { ok: true, id: id };
}

function webUpdateFinancialGoal_(e) {
  var p  = e.parameter || {};
  var id = (p.id || '').trim();
  if (!id) return { ok: false, error: 'id required' };
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.FINANCIAL_GOALS);
  if (!sheet || sheet.getLastRow() < 2) return { ok: false, error: 'no data' };
  var data = sheet.getRange(2, 1, sheet.getLastRow() - 1, FINANCIAL_GOAL_HEADERS.length).getValues();
  var fieldMap = {
    'Name':                 p.name,
    'Target Amount':        p.targetAmount        !== undefined ? Number(p.targetAmount)        : undefined,
    'Current Amount':       p.currentAmount       !== undefined ? Number(p.currentAmount)       : undefined,
    'Monthly Contribution': p.monthlyContribution !== undefined ? Number(p.monthlyContribution) : undefined,
    'Target Date':          p.targetDate,
    'APY':                  p.apy                 !== undefined ? Number(p.apy)                 : undefined,
    'Owner':                p.owner,
    'Account':              p.account,
    'Status':               p.status,
    'Notes':                p.notes
  };
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][0]).trim() === id) {
      var rowNum = i + 2;
      FINANCIAL_GOAL_HEADERS.forEach(function(hdr, col) {
        if (fieldMap[hdr] !== undefined) sheet.getRange(rowNum, col + 1).setValue(fieldMap[hdr]);
      });
      return { ok: true };
    }
  }
  return { ok: false, error: 'not found' };
}

function webDeleteFinancialGoal_(e) {
  var p  = e.parameter || {};
  var id = (p.id || '').trim();
  if (!id) return { ok: false, error: 'id required' };
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.FINANCIAL_GOALS);
  if (!sheet || sheet.getLastRow() < 2) return { ok: false, error: 'no data' };
  var ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === id) { sheet.deleteRow(i + 2); return { ok: true }; }
  }
  return { ok: false, error: 'not found' };
}

// Simulate a what-if scenario for a goal without saving it.
// changeType: 'one-time' | 'monthly-increase' | 'monthly-decrease'
// Returns baseline projection and modified projection for comparison.
function webSimulateScenario_(e) {
  var p          = e.parameter || {};
  var goalId     = (p.goalId || '').trim();
  var changeType = (p.changeType || 'one-time').trim();
  var amount     = Number(p.amount) || 0;

  var goalsRes = webGetFinancialGoals_();
  var goal = (goalsRes.goals || []).filter(function(g) { return g.id === goalId; })[0];
  if (!goal) return { ok: false, error: 'goal not found' };

  function project(currentAmount, monthlyContribution, apy, targetAmount, targetDate) {
    var remaining = targetAmount - currentAmount;
    if (remaining <= 0) return { achieved: true };
    if (!monthlyContribution) return { noContribution: true };
    var r = (apy || 0) / 100 / 12;
    var months;
    if (r > 0) {
      var lo = 0, hi = 1200, mid = 0;
      for (var iter = 0; iter < 80; iter++) {
        mid = (lo + hi) / 2;
        var fv = currentAmount * Math.pow(1+r, mid) + monthlyContribution * (Math.pow(1+r, mid) - 1) / r;
        if (fv < targetAmount) lo = mid; else hi = mid;
      }
      months = mid;
    } else {
      months = remaining / monthlyContribution;
    }
    var projDate  = new Date(new Date().getTime() + months * 30.4375 * 86400000);
    var targetDt  = targetDate ? new Date(targetDate + 'T12:00:00') : null;
    var onTrack   = targetDt ? projDate <= targetDt : true;
    var daysEarly = targetDt ? Math.ceil((targetDt - projDate) / 86400000) : null;
    return {
      projectedDate:   projDate.toISOString().slice(0, 10),
      monthsRemaining: Math.round(months * 10) / 10,
      onTrack:         onTrack,
      daysEarlyOrLate: daysEarly
    };
  }

  var baseline = project(goal.currentAmount, goal.monthlyContribution, goal.apy, goal.targetAmount, goal.targetDate);

  var newCurrent  = goal.currentAmount;
  var newMonthly  = goal.monthlyContribution;
  if (changeType === 'one-time')         newCurrent += amount;
  if (changeType === 'monthly-increase') newMonthly += amount;
  if (changeType === 'monthly-decrease') newMonthly = Math.max(0, newMonthly - amount);

  var scenario = project(newCurrent, newMonthly, goal.apy, goal.targetAmount, goal.targetDate);
  var atRisk   = !scenario.onTrack && !!goal.targetDate;

  return { ok: true, result: { baseline: baseline, scenario: scenario, atRisk: atRisk } };
}

// Save a what-if scenario for a goal.
function webSaveScenario_(e) {
  var p      = e.parameter || {};
  var ss     = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet  = ss.getSheetByName(TABS.FINANCIAL_SCENARIOS);
  var id     = 'sc_' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('_') : '');
  var tz     = Session.getScriptTimeZone();
  sheet.appendRow([
    id,
    (p.goalId     || ''),
    (p.label      || ''),
    (p.changeType || ''),
    Number(p.amount) || 0,
    (p.notes      || ''),
    Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd')
  ]);
  return { ok: true, id: id };
}

// Seed a few starter goals — useful when the sheet is empty.
function webSeedFinancialGoals_() {
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.FINANCIAL_GOALS);
  var tz    = Session.getScriptTimeZone();
  var now   = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var seeds = [
    ['fg_seed1', 'Emergency Fund',     15000,  0, 500,  '', 4.5, 'Joint',    'HYSA',           'Active', '3-6 months expenses', now],
    ['fg_seed2', 'House Down Payment', 80000,  0, 2000, '', 4.5, 'Joint',    'Joint Savings',   'Active', '20% down payment',    now],
    ['fg_seed3', 'Travel Fund',         5000,  0, 300,  '', 0,   'Joint',    'Joint Checking',  'Active', 'Annual trips budget',  now],
  ];
  // Only seed if sheet is empty
  if (sheet.getLastRow() > 1) return { ok: false, error: 'Goals already exist — seed skipped.' };
  seeds.forEach(function(row) { sheet.appendRow(row); });
  return webGetFinancialGoals_();
}

// ============================================================
// GROWTH — Personal Development + Skill Building (Issue #88)
// ============================================================

function webGetGrowth_() {
  var ss = getSpreadsheet();

  var books = [];
  try {
    var bSheet = ss.getSheetByName(TABS.BOOKS);
    if (bSheet && bSheet.getLastRow() >= 2) {
      bSheet.getRange(2, 1, bSheet.getLastRow() - 1, BOOK_HEADERS.length).getValues()
        .forEach(function(r, i) {
          var id = String(r[0] || '').trim();
          if (!id) return;
          books.push({
            row: i + 2, id: id,
            person:       String(r[1] || '').trim(),
            title:        String(r[2] || '').trim(),
            author:       String(r[3] || '').trim(),
            category:     String(r[4] || '').trim(),
            status:       String(r[5] || '').trim(),
            rating:       r[6] !== '' ? Number(r[6]) : null,
            dateStarted:  formatDateVal_(r[7]),
            dateFinished: formatDateVal_(r[8]),
            notes:        String(r[9] || '').trim(),
          });
        });
    }
  } catch (ex) { Logger.log('webGetGrowth_ books: ' + ex.message); }

  var courses = [];
  try {
    var cSheet = ss.getSheetByName(TABS.COURSES);
    if (cSheet && cSheet.getLastRow() >= 2) {
      cSheet.getRange(2, 1, cSheet.getLastRow() - 1, COURSE_HEADERS.length).getValues()
        .forEach(function(r, i) {
          var id = String(r[0] || '').trim();
          if (!id) return;
          courses.push({
            row: i + 2, id: id,
            person:       String(r[1] || '').trim(),
            title:        String(r[2] || '').trim(),
            source:       String(r[3] || '').trim(),
            category:     String(r[4] || '').trim(),
            status:       String(r[5] || '').trim(),
            rating:       r[6] !== '' ? Number(r[6]) : null,
            notes:        String(r[7] || '').trim(),
            dateFinished: formatDateVal_(r[8]),
          });
        });
    }
  } catch (ex) { Logger.log('webGetGrowth_ courses: ' + ex.message); }

  var skills = [];
  try {
    var sSheet = ss.getSheetByName(TABS.SKILLS);
    if (sSheet && sSheet.getLastRow() >= 2) {
      sSheet.getRange(2, 1, sSheet.getLastRow() - 1, SKILL_HEADERS.length).getValues()
        .forEach(function(r, i) {
          var id = String(r[0] || '').trim();
          if (!id) return;
          skills.push({
            row: i + 2, id: id,
            person:        String(r[1] || '').trim(),
            skill:         String(r[2] || '').trim(),
            category:      String(r[3] || '').trim(),
            level:         String(r[4] || '').trim(),
            goalLink:      String(r[5] || '').trim(),
            lastPracticed: formatDateVal_(r[6]),
            notes:         String(r[7] || '').trim(),
          });
        });
    }
  } catch (ex) { Logger.log('webGetGrowth_ skills: ' + ex.message); }

  return { ok: true, books: books, courses: courses, skills: skills };
}

function findGrowthRow_(tabName, id) {
  if (!id) throw new Error('Missing ID');
  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(tabName);
  if (!sheet || sheet.getLastRow() < 2) throw new Error(tabName + ' sheet is empty');
  var ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === String(id).trim()) return { sheet: sheet, rowNum: i + 2 };
  }
  throw new Error(tabName + ' row not found: ' + id);
}

function webAddBook_(e) {
  var p = e.parameter || {};
  var ss = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.BOOKS);
  if (!sheet) throw new Error('Books tab not found');
  var tz = Session.getScriptTimeZone();
  var id = 'BK-' + Utilities.formatDate(new Date(), tz, 'yyyyMMdd') + '-' + String(sheet.getLastRow()).padStart(3, '0');
  sheet.appendRow([id, (p.person||'Ahmed').trim(), (p.title||'').trim(), (p.author||'').trim(),
    (p.category||'').trim(), (p.status||'Want to Read').trim(), p.rating ? Number(p.rating) : '',
    (p.dateStarted||'').trim(), (p.dateFinished||'').trim(), (p.notes||'').trim()]);
  return { ok: true, id: id, action: 'created' };
}

function webUpdateBook_(e) {
  var p = e.parameter || {};
  var f = findGrowthRow_(TABS.BOOKS, (p.id||'').trim());
  if (p.person       != null) f.sheet.getRange(f.rowNum, 2).setValue(p.person.trim());
  if (p.title        != null) f.sheet.getRange(f.rowNum, 3).setValue(p.title.trim());
  if (p.author       != null) f.sheet.getRange(f.rowNum, 4).setValue(p.author.trim());
  if (p.category     != null) f.sheet.getRange(f.rowNum, 5).setValue(p.category.trim());
  if (p.status       != null) f.sheet.getRange(f.rowNum, 6).setValue(p.status.trim());
  if (p.rating       != null) f.sheet.getRange(f.rowNum, 7).setValue(p.rating ? Number(p.rating) : '');
  if (p.dateStarted  != null) f.sheet.getRange(f.rowNum, 8).setValue(p.dateStarted.trim());
  if (p.dateFinished != null) f.sheet.getRange(f.rowNum, 9).setValue(p.dateFinished.trim());
  if (p.notes        != null) f.sheet.getRange(f.rowNum, 10).setValue(p.notes.trim());
  return { ok: true, id: p.id, action: 'updated' };
}

function webDeleteBook_(e) {
  var id = ((e.parameter && e.parameter.id) || '').trim();
  var f  = findGrowthRow_(TABS.BOOKS, id);
  f.sheet.deleteRow(f.rowNum);
  return { ok: true, id: id, action: 'deleted' };
}

function webAddCourse_(e) {
  var p = e.parameter || {};
  var ss = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.COURSES);
  if (!sheet) throw new Error('Courses tab not found');
  var tz = Session.getScriptTimeZone();
  var id = 'CR-' + Utilities.formatDate(new Date(), tz, 'yyyyMMdd') + '-' + String(sheet.getLastRow()).padStart(3, '0');
  sheet.appendRow([id, (p.person||'Ahmed').trim(), (p.title||'').trim(), (p.source||'').trim(),
    (p.category||'').trim(), (p.status||'Want to Do').trim(), p.rating ? Number(p.rating) : '',
    (p.notes||'').trim(), (p.dateFinished||'').trim()]);
  return { ok: true, id: id, action: 'created' };
}

function webUpdateCourse_(e) {
  var p = e.parameter || {};
  var f = findGrowthRow_(TABS.COURSES, (p.id||'').trim());
  if (p.person       != null) f.sheet.getRange(f.rowNum, 2).setValue(p.person.trim());
  if (p.title        != null) f.sheet.getRange(f.rowNum, 3).setValue(p.title.trim());
  if (p.source       != null) f.sheet.getRange(f.rowNum, 4).setValue(p.source.trim());
  if (p.category     != null) f.sheet.getRange(f.rowNum, 5).setValue(p.category.trim());
  if (p.status       != null) f.sheet.getRange(f.rowNum, 6).setValue(p.status.trim());
  if (p.rating       != null) f.sheet.getRange(f.rowNum, 7).setValue(p.rating ? Number(p.rating) : '');
  if (p.notes        != null) f.sheet.getRange(f.rowNum, 8).setValue(p.notes.trim());
  if (p.dateFinished != null) f.sheet.getRange(f.rowNum, 9).setValue(p.dateFinished.trim());
  return { ok: true, id: p.id, action: 'updated' };
}

function webDeleteCourse_(e) {
  var id = ((e.parameter && e.parameter.id) || '').trim();
  var f  = findGrowthRow_(TABS.COURSES, id);
  f.sheet.deleteRow(f.rowNum);
  return { ok: true, id: id, action: 'deleted' };
}

function webAddSkill_(e) {
  var p = e.parameter || {};
  var ss = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.SKILLS);
  if (!sheet) throw new Error('Skills tab not found');
  var tz = Session.getScriptTimeZone();
  var id = 'SK-' + Utilities.formatDate(new Date(), tz, 'yyyyMMdd') + '-' + String(sheet.getLastRow()).padStart(3, '0');
  sheet.appendRow([id, (p.person||'Ahmed').trim(), (p.skill||'').trim(), (p.category||'').trim(),
    (p.level||'Beginner').trim(), (p.goalLink||'').trim(), (p.lastPracticed||'').trim(), (p.notes||'').trim()]);
  return { ok: true, id: id, action: 'created' };
}

function webUpdateSkill_(e) {
  var p = e.parameter || {};
  var f = findGrowthRow_(TABS.SKILLS, (p.id||'').trim());
  if (p.person        != null) f.sheet.getRange(f.rowNum, 2).setValue(p.person.trim());
  if (p.skill         != null) f.sheet.getRange(f.rowNum, 3).setValue(p.skill.trim());
  if (p.category      != null) f.sheet.getRange(f.rowNum, 4).setValue(p.category.trim());
  if (p.level         != null) f.sheet.getRange(f.rowNum, 5).setValue(p.level.trim());
  if (p.goalLink      != null) f.sheet.getRange(f.rowNum, 6).setValue(p.goalLink.trim());
  if (p.lastPracticed != null) f.sheet.getRange(f.rowNum, 7).setValue(p.lastPracticed.trim());
  if (p.notes         != null) f.sheet.getRange(f.rowNum, 8).setValue(p.notes.trim());
  return { ok: true, id: p.id, action: 'updated' };
}

function webDeleteSkill_(e) {
  var id = ((e.parameter && e.parameter.id) || '').trim();
  var f  = findGrowthRow_(TABS.SKILLS, id);
  f.sheet.deleteRow(f.rowNum);
  return { ok: true, id: id, action: 'deleted' };
}

function webRecordPractice_(e) {
  var p   = e.parameter || {};
  var id  = (p.id || '').trim();
  var tz  = Session.getScriptTimeZone();
  var today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var f   = findGrowthRow_(TABS.SKILLS, id);
  f.sheet.getRange(f.rowNum, 7).setValue(today); // col 7 = Last Practiced
  return { ok: true, id: id, lastPracticed: today };
}

// ============================================================
// EXPERIMENTS — Explore tab (Issue #130)
// ============================================================

function webGetExperiments_() {
  var ss = getSpreadsheet();

  var checkinsMap = {};
  try {
    var ckSheet = ss.getSheetByName(TABS.EXPERIMENT_CHECKINS);
    if (ckSheet && ckSheet.getLastRow() >= 2) {
      ckSheet.getRange(2, 1, ckSheet.getLastRow() - 1, EXPERIMENT_CHECKIN_HEADERS.length).getValues()
        .forEach(function(r) {
          var ckId  = String(r[0] || '').trim();
          var expId = String(r[1] || '').trim();
          if (!ckId || !expId) return;
          if (!checkinsMap[expId]) checkinsMap[expId] = [];
          checkinsMap[expId].push({ id: ckId, date: formatDateVal_(r[2]), note: String(r[3] || '').trim() });
        });
    }
  } catch (ex) { Logger.log('webGetExperiments_ checkins: ' + ex.message); }

  var experiments = [];
  try {
    var eSheet = ss.getSheetByName(TABS.EXPERIMENTS);
    if (eSheet && eSheet.getLastRow() >= 2) {
      eSheet.getRange(2, 1, eSheet.getLastRow() - 1, EXPERIMENT_HEADERS.length).getValues()
        .forEach(function(r, i) {
          var id = String(r[0] || '').trim();
          if (!id) return;
          experiments.push({
            row: i + 2, id: id,
            person:     String(r[1] || '').trim(),
            title:      String(r[2] || '').trim(),
            category:   String(r[3] || '').trim(),
            hypothesis: String(r[4] || '').trim(),
            startDate:  formatDateVal_(r[5]),
            endDate:    formatDateVal_(r[6]),
            status:     String(r[7] || '').trim(),
            outcome:    String(r[8] || '').trim(),
            notes:      String(r[9] || '').trim(),
            checkins:   checkinsMap[id] || [],
          });
        });
    }
  } catch (ex) { Logger.log('webGetExperiments_: ' + ex.message); }

  return { ok: true, experiments: experiments };
}

function webAddExperiment_(e) {
  var p = e.parameter || {};
  var ss = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.EXPERIMENTS);
  if (!sheet) throw new Error('Experiments tab not found');
  var tz = Session.getScriptTimeZone();
  var id = 'EXP-' + Utilities.formatDate(new Date(), tz, 'yyyyMMdd') + '-' + String(sheet.getLastRow()).padStart(3, '0');
  sheet.appendRow([id, (p.person||'Ahmed').trim(), (p.title||'').trim(), (p.category||'').trim(),
    (p.hypothesis||'').trim(), (p.startDate||'').trim(), (p.endDate||'').trim(),
    (p.status||'Active').trim(), (p.outcome||'').trim(), (p.notes||'').trim()]);
  return { ok: true, id: id, action: 'created' };
}

function webUpdateExperiment_(e) {
  var p = e.parameter || {};
  var f = findGrowthRow_(TABS.EXPERIMENTS, (p.id||'').trim());
  if (p.person     != null) f.sheet.getRange(f.rowNum, 2).setValue(p.person.trim());
  if (p.title      != null) f.sheet.getRange(f.rowNum, 3).setValue(p.title.trim());
  if (p.category   != null) f.sheet.getRange(f.rowNum, 4).setValue(p.category.trim());
  if (p.hypothesis != null) f.sheet.getRange(f.rowNum, 5).setValue(p.hypothesis.trim());
  if (p.startDate  != null) f.sheet.getRange(f.rowNum, 6).setValue(p.startDate.trim());
  if (p.endDate    != null) f.sheet.getRange(f.rowNum, 7).setValue(p.endDate.trim());
  if (p.status     != null) f.sheet.getRange(f.rowNum, 8).setValue(p.status.trim());
  if (p.outcome    != null) f.sheet.getRange(f.rowNum, 9).setValue(p.outcome.trim());
  if (p.notes      != null) f.sheet.getRange(f.rowNum, 10).setValue(p.notes.trim());
  return { ok: true, id: p.id, action: 'updated' };
}

function webDeleteExperiment_(e) {
  var id = ((e.parameter && e.parameter.id) || '').trim();
  var f  = findGrowthRow_(TABS.EXPERIMENTS, id);
  f.sheet.deleteRow(f.rowNum);
  try {
    var ckSheet = getSpreadsheet().getSheetByName(TABS.EXPERIMENT_CHECKINS);
    if (ckSheet && ckSheet.getLastRow() >= 2) {
      var rows = ckSheet.getRange(2, 1, ckSheet.getLastRow() - 1, 2).getValues();
      for (var i = rows.length - 1; i >= 0; i--) {
        if (String(rows[i][1]).trim() === id) ckSheet.deleteRow(i + 2);
      }
    }
  } catch (ex) { Logger.log('webDeleteExperiment_ checkins cleanup: ' + ex.message); }
  return { ok: true, id: id, action: 'deleted' };
}

function webAddExperimentCheckin_(e) {
  var p     = e.parameter || {};
  var expId = (p.experimentId || p.id || '').trim();
  if (!expId) throw new Error('experimentId is required');
  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.EXPERIMENT_CHECKINS);
  if (!sheet) throw new Error('Experiment Checkins tab not found');
  var tz    = Session.getScriptTimeZone();
  var id    = 'CK-' + Utilities.formatDate(new Date(), tz, 'yyyyMMdd') + '-' + String(sheet.getLastRow()).padStart(3, '0');
  var today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  sheet.appendRow([id, expId, (p.date || today).trim(), (p.note || '').trim()]);
  return { ok: true, id: id, experimentId: expId, action: 'created' };
}

// ============================================================
// RESOURCES — Explore tab reference links + docs
// ============================================================

function webGetResources_() {
  var ss    = getSpreadsheet();
  var resources = [];
  try {
    var sheet = ss.getSheetByName(TABS.RESOURCES);
    if (sheet && sheet.getLastRow() >= 2) {
      sheet.getRange(2, 1, sheet.getLastRow() - 1, RESOURCE_HEADERS.length).getValues()
        .forEach(function(r, i) {
          var id = String(r[0] || '').trim();
          if (!id) return;
          resources.push({
            row:         i + 2,
            id:          id,
            name:        String(r[1] || '').trim(),
            category:    String(r[2] || '').trim(),
            appliesTo:   String(r[3] || '').trim(),
            description: String(r[4] || '').trim(),
            url:         String(r[5] || '').trim(),
            tags:        String(r[6] || '').trim(),
            driveFileId: String(r[7] || '').trim(),
          });
        });
    }
  } catch (ex) { Logger.log('webGetResources_: ' + ex.message); }
  return { ok: true, resources: resources };
}

function webAddResource_(e) {
  var p     = e.parameter || {};
  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.RESOURCES);
  if (!sheet) throw new Error('Resources tab not found');
  var tz  = Session.getScriptTimeZone();
  var id  = 'RES-' + Utilities.formatDate(new Date(), tz, 'yyyyMMdd') + '-' + String(sheet.getLastRow()).padStart(3, '0');
  var url = (p.url || '').trim();
  // Auto-extract Drive file ID from URL if not explicitly provided
  var driveFileId = (p.driveFileId || '').trim() || extractDriveFileId_(url);
  // RESOURCE_HEADERS: ID | Name | Category | Applies To | Description | URL | Tags | Drive File ID
  var name     = (p.name||'').trim();
  var category = (p.category||'').trim();
  var appliesTo= (p.appliesTo||'Both').trim();
  var desc     = (p.description||'').trim();
  var tags     = (p.tags||'').trim();
  sheet.appendRow([id, name, category, appliesTo, desc, url, tags, driveFileId]);
  return { ok: true, id: id, action: 'created',
           resource: { id: id, name: name, category: category, appliesTo: appliesTo,
                       description: desc, url: url, tags: tags, driveFileId: driveFileId } };
}

function webUpdateResource_(e) {
  var p = e.parameter || {};
  var f = findGrowthRow_(TABS.RESOURCES, (p.id||'').trim());
  if (p.name        != null) f.sheet.getRange(f.rowNum, 2).setValue(p.name.trim());
  if (p.category    != null) f.sheet.getRange(f.rowNum, 3).setValue(p.category.trim());
  if (p.appliesTo   != null) f.sheet.getRange(f.rowNum, 4).setValue(p.appliesTo.trim());
  if (p.description != null) f.sheet.getRange(f.rowNum, 5).setValue(p.description.trim());
  if (p.url         != null) {
    f.sheet.getRange(f.rowNum, 6).setValue(p.url.trim());
    // Auto-extract Drive file ID from new URL (only if driveFileId not explicitly passed)
    if (p.driveFileId == null) {
      var extracted = extractDriveFileId_(p.url.trim());
      if (extracted) f.sheet.getRange(f.rowNum, 8).setValue(extracted);
    }
  }
  if (p.tags        != null) f.sheet.getRange(f.rowNum, 7).setValue(p.tags.trim());
  if (p.driveFileId != null) f.sheet.getRange(f.rowNum, 8).setValue(p.driveFileId.trim());
  return { ok: true, id: p.id, action: 'updated' };
}

function webDeleteResource_(e) {
  var id = ((e.parameter && e.parameter.id) || '').trim();
  var f  = findGrowthRow_(TABS.RESOURCES, id);
  f.sheet.deleteRow(f.rowNum);
  return { ok: true, id: id, action: 'deleted' };
}

// ============================================================
// Wish List (Issue #131)
// ============================================================

function webGetWishList_() {
  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.WISH_LIST);
  if (!sheet || sheet.getLastRow() < 2) return { ok: true, items: [] };
  var numRows = sheet.getLastRow() - 1;
  var data    = sheet.getRange(2, 1, numRows, WISH_LIST_HEADERS.length).getValues();
  var items   = [];
  data.forEach(function(row, idx) {
    var id = String(row[0] || '').trim();
    if (!id) return;
    items.push({
      row: idx + 2, id: id,
      person:        String(row[1] || '').trim(),
      category:      String(row[2] || '').trim(),
      item:          String(row[3] || '').trim(),
      description:   String(row[4] || '').trim(),
      urls:          String(row[5] || '').trim(),
      price:         row[6] !== '' && row[6] !== null ? Number(row[6]) : null,
      priority:      String(row[7] || 'Medium').trim(),
      status:        String(row[8] || 'Dreaming').trim(),
      dateAdded:     formatDateVal_(row[9]),
      notes:         String(row[10] || '').trim(),
      datePurchased: formatDateVal_(row[11]),
    });
  });
  items.sort(function(a, b) { return (a.status === 'Purchased' ? 1 : 0) - (b.status === 'Purchased' ? 1 : 0); });
  return { ok: true, items: items };
}

function webAddWishItem_(e) {
  var p    = e.parameter || {};
  var item = (p.item || '').trim();
  if (!item) throw new Error('item is required');
  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.WISH_LIST);
  if (!sheet) throw new Error('Wish List tab not found');
  var tz       = Session.getScriptTimeZone();
  var today    = new Date();
  var dateStr  = Utilities.formatDate(today, tz, 'yyyyMMdd');
  var addedStr = Utilities.formatDate(today, tz, 'yyyy-MM-dd');
  var seq = 1;
  if (sheet.getLastRow() >= 2) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues()
      .forEach(function(r) { if (String(r[0] || '').indexOf('WISH-' + dateStr) === 0) seq++; });
  }
  var id    = 'WISH-' + dateStr + '-' + String(seq).padStart(2, '0');
  var price = p.price !== '' && p.price != null ? Number(p.price) : '';
  if (isNaN(price)) price = '';
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, WISH_LIST_HEADERS.length).setValues([[
    id, (p.person || 'Ahmed').trim(), (p.category || 'Other').trim(), item,
    (p.description || '').trim(), (p.urls || p.url || '').trim(), price,
    (p.priority || 'Medium').trim(), (p.status || 'Dreaming').trim(),
    addedStr, (p.notes || '').trim(), '',
  ]]);
  Logger.log('webAddWishItem_: ' + id + ' — ' + item);
  return { ok: true, id: id, action: 'created' };
}

function webUpdateWishItem_(e) {
  var p     = e.parameter || {};
  var id    = (p.id || '').trim();
  var field = (p.field || '').trim();
  var value = (p.value != null ? String(p.value) : '').trim();
  if (!id || !field) throw new Error('id and field are required');
  var found  = findWishRow_(id);
  var colMap = { person:2, category:3, item:4, description:5, urls:6, price:7, priority:8, status:9, notes:11 };
  var col    = colMap[field.toLowerCase()];
  if (!col) throw new Error('Unknown field: ' + field);
  var writeVal = field.toLowerCase() === 'price' ? (value !== '' ? Number(value) : '') : value;
  found.sheet.getRange(found.rowNum, col).setValue(writeVal);
  Logger.log('webUpdateWishItem_: ' + id + ' ' + field + '=' + value);
  return { ok: true, id: id, action: 'updated' };
}

function webMarkWishPurchased_(e) {
  var p  = e.parameter || {};
  var id = (p.id || '').trim();
  if (!id) throw new Error('id is required');
  var found = findWishRow_(id);
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  found.sheet.getRange(found.rowNum, 9).setValue('Purchased');
  found.sheet.getRange(found.rowNum, 12).setValue(today);
  Logger.log('webMarkWishPurchased_: ' + id);
  return { ok: true, id: id, action: 'purchased' };
}

function webDeleteWishItem_(e) {
  var id    = ((e.parameter && e.parameter.id) || '').trim();
  var found = findWishRow_(id);
  found.sheet.deleteRow(found.rowNum);
  Logger.log('webDeleteWishItem_: ' + id);
  return { ok: true, id: id, action: 'deleted' };
}

function findWishRow_(id) {
  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.WISH_LIST);
  if (!sheet || sheet.getLastRow() < 2) throw new Error('Wish List is empty');
  var ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === String(id).trim()) return { sheet: sheet, rowNum: i + 2 };
  }
  throw new Error('Wish list item not found: ' + id);
}

// ============================================================
// Bucket List Activities (Issue #113)
// ============================================================

function webAddBucketActivity_(e) {
  var p        = e.parameter || {};
  var bucketId = (p.bucketId || '').trim();
  var activity = (p.activity || '').trim();
  if (!bucketId) throw new Error('bucketId is required.');
  if (!activity) throw new Error('activity is required.');
  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.BUCKET_ACTIVITIES);
  if (!sheet) throw new Error('BucketActivities tab not found. Run setupVERA() first.');
  var id = 'ba_' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('_') : '');
  var dt = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  sheet.appendRow([id, bucketId, activity, '', dt]);
  return { ok: true, activity: { ID: id, 'Bucket ID': bucketId, Activity: activity, Done: '', 'Added Date': dt } };
}

function webToggleBucketActivity_(e) {
  var p    = e.parameter || {};
  var id   = (p.id   || '').trim();
  var done = (p.done || '');
  if (!id) throw new Error('id is required.');
  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.BUCKET_ACTIVITIES);
  if (!sheet || sheet.getLastRow() < 2) return { ok: false, error: 'Activity not found.' };
  var rows = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === id) {
      sheet.getRange(i + 1, 4).setValue(done);
      return { ok: true, id: id, done: done };
    }
  }
  return { ok: false, error: 'Activity not found: ' + id };
}

function webDeleteBucketActivity_(e) {
  var id = ((e.parameter && e.parameter.id) || '').trim();
  if (!id) throw new Error('id is required.');
  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.BUCKET_ACTIVITIES);
  if (!sheet || sheet.getLastRow() < 2) return { ok: false, error: 'Activity not found.' };
  var rows = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === id) {
      sheet.deleteRow(i + 1);
      return { ok: true, id: id };
    }
  }
  return { ok: false, error: 'Activity not found: ' + id };
}

// ============================================================
// Pacing (Issue #139) / Gym Backfill (Issue #114)
// ============================================================

function webGetPacingStatus_() {
  return getPacingStatus_();
}

function webGymBackfill_(e) {
  var days   = parseInt((e.parameter && e.parameter.days) || '30', 10) || 30;
  var result = backfillGymSessions_(days);
  return { ok: true, added: result.added, skipped: result.skipped };
}

// ============================================================
// Visa Requirements (Issue #123)
// ============================================================

function webGetVisaRequirements_(params) {
  var destination = (params.destination || '').trim();
  if (!destination) return { ok: false, error: 'destination required' };
  var profilesResult = webGetProfiles_();
  var profiles = profilesResult.profiles.filter(function(p) { return p.passportCountry; });
  if (profiles.length === 0) return { ok: true, results: [], note: 'No passport countries set in profiles.' };
  var csv;
  try { csv = passportIndexCsv_(); }
  catch (err) { return { ok: false, error: 'Could not fetch visa data: ' + err.message }; }
  return visaResultsFor_(csv, destination, profiles);
}

/**
 * The Passport Index matrix (passport × destination), cached six hours.
 *
 * The matrix is larger than one cache value may be (100 KB), and a single put
 * threw "Argument too large", failing the whole check. It is cached in pieces;
 * if caching fails anyway the fetched copy is still returned.
 */
function passportIndexCsv_() {
  var cache = CacheService.getScriptCache();
  var csv = cacheGetChunked_(cache, 'passport_index_csv');
  if (!csv) {
    var resp = fetchTracked_('passport-index',
      'https://raw.githubusercontent.com/ilyankou/passport-index-dataset/master/passport-index-matrix.csv',
      { muteHttpExceptions: true }
    );
    if (resp.getResponseCode() !== 200) throw new Error('the visa dataset answered HTTP ' + resp.getResponseCode());
    csv = resp.getContentText();
    try { cachePutChunked_(cache, 'passport_index_csv', csv, 21600); }
    catch (e) { Logger.log('passportIndexCsv_: not cached (' + e.message + ')'); }
  }
  return csv;
}

/** Pure-ish: stores a long string as numbered pieces under one key. */
var CACHE_CHUNK_ = 90000;
function cachePutChunked_(cache, key, value, ttl) {
  var parts = {}, n = 0;
  for (var i = 0; i < value.length; i += CACHE_CHUNK_) parts[key + '_' + (n++)] = value.slice(i, i + CACHE_CHUNK_);
  parts[key + '_n'] = String(n);
  cache.putAll(parts, ttl);
}
/** Reads what cachePutChunked_ stored, or null when any piece is missing. */
function cacheGetChunked_(cache, key) {
  var n = parseInt(cache.get(key + '_n'), 10);
  if (!(n > 0)) return null;
  var keys = []; for (var i = 0; i < n; i++) keys.push(key + '_' + i);
  var got = cache.getAll(keys), out = '';
  for (var j = 0; j < n; j++) { if (got[keys[j]] == null) return null; out += got[keys[j]]; }
  return out;
}

var VISA_ALIASES_ = {
    'usa':'united states','us':'united states','unitedstatesofamerica':'united states',
    'uk':'united kingdom','gb':'united kingdom','greatbritain':'united kingdom',
    'uae':'united arab emirates','drc':'democratic republic of the congo',
    'southkorea':'korea, south','northkorea':'korea, north',
    'czechia':'czech republic','turkiye':'turkey',
    'taiwan':'taiwan','russia':'russia','egypt':'egypt',
    'canada':'canada','jordan':'jordan','france':'france','japan':'japan','germany':'germany'
};
function visaNorm_(s) { return String(s).trim().toLowerCase().replace(/[^a-z0-9]/g, ''); }

/** Pure: each profile's visa status for one destination, from the matrix. */
function visaResultsFor_(csv, destination, profiles) {
  var lines   = csv.split('\n');
  var headers = lines[0].split(',');
  var norm = visaNorm_, aliases = VISA_ALIASES_;
  var destNorm   = norm(destination);
  var destLookup = aliases[destNorm] ? norm(aliases[destNorm]) : destNorm;
  var destIdx = -1;
  for (var i = 1; i < headers.length; i++) {
    if (norm(headers[i]) === destLookup) { destIdx = i; break; }
  }
  if (destIdx === -1) return { ok: true, results: [], note: 'Destination "' + destination + '" not found. Try the full English country name.' };
  var destName = headers[destIdx].trim();
  var byName = {}; var nameOrder = [];
  profiles.forEach(function(prof) {
    if (!byName[prof.name]) { byName[prof.name] = []; nameOrder.push(prof.name); }
    byName[prof.name].push(prof);
  });
  var order = { green: 0, yellow: 1, red: 2, grey: 3 };
  var results = [];
  nameOrder.forEach(function(name) {
    var prs = byName[name].map(function(prof) {
      var passNorm   = norm(prof.passportCountry);
      var passLookup = aliases[passNorm] ? norm(aliases[passNorm]) : passNorm;
      var status = null;
      for (var j = 1; j < lines.length; j++) {
        var cols = lines[j].split(',');
        if (cols[0] && norm(cols[0]) === passLookup) { status = (cols[destIdx] || '').trim(); break; }
      }
      return { passportCountry: prof.passportCountry, passportExpiry: prof.passportExpiry || '', status: status, label: visaStatusLabel_(status), color: visaStatusColor_(status) };
    });
    // Best first: the one to travel on. (order[...] || 3 ranked green, which is 0, as grey.)
    var rank = function(p) { return order[p.color] != null ? order[p.color] : 3; };
    prs.sort(function(a, b) { return rank(a) - rank(b); });
    results.push({ name: name, passports: prs });
  });
  return { ok: true, results: results, destination: destName };
}

// The Passport Index matrix writes statuses as words ("visa required", "e-visa",
// "visa on arrival", "eta", "visa free", "no admission"), a number of visa-free
// days, or -1 for your own country. Older copies used codes (VR, VOA, ETA, VF,
// CB); both are read. An unrecognised value is "No Data", never a guess.
function visaStatusKey_(status) {
  var s = String(status == null ? '' : status).trim().toLowerCase();
  if (s === '-1') return 'own';
  if (/^\d+$/.test(s)) return 'days';
  return { 'vr': 'vr', 'visa required': 'vr', 'no admission': 'na', 'voa': 'voa', 'visa on arrival': 'voa',
    'eta': 'eta', 'e-visa': 'evisa', 'evisa': 'evisa', 'vf': 'vf', 'visa free': 'vf', 'cb': 'cb' }[s] || '';
}

function visaStatusLabel_(status) {
  var k = visaStatusKey_(status);
  if (k === 'days') return 'Visa Free (' + String(status).trim() + ' days)';
  return { own: 'Your passport country', vr: 'Visa Required', na: 'No Admission', voa: 'Visa on Arrival',
    eta: 'eTA', evisa: 'e-Visa', vf: 'Visa Free', cb: 'No Passport Control' }[k] || 'No Data';
}

function visaStatusColor_(status) {
  var k = visaStatusKey_(status);
  if (k === 'vr' || k === 'na') return 'red';
  if (k === 'voa' || k === 'eta' || k === 'evisa') return 'yellow';
  if (k === 'vf' || k === 'days' || k === 'cb' || k === 'own') return 'green';
  return 'grey';
}

// ============================================================
// Trip documents (itinerary redesign, stage 3)
// ============================================================
// Every non-home country a trip touches — where you stay, and where a flight
// only connects — each with every traveler's visa status and whether their
// passport lasts long enough. Summary's "Before you go" shows it; a problem
// also lands in Needs attention.

// Schengen states ask for a passport valid 3 months past the day you leave the
// area. Elsewhere 6 months is the common rule, shown as a rule to confirm.
var SCHENGEN_ = ['austria', 'belgium', 'bulgaria', 'croatia', 'czechrepublic', 'czechia', 'denmark', 'estonia', 'finland',
  'france', 'germany', 'greece', 'hungary', 'iceland', 'italy', 'latvia', 'liechtenstein', 'lithuania', 'luxembourg',
  'malta', 'netherlands', 'norway', 'poland', 'portugal', 'romania', 'slovakia', 'slovenia', 'spain', 'sweden', 'switzerland'];

/** Pure: the airport codes a flight passes through, in order. */
function tripFlightRoute_(item) {
  var m = {};
  try { m = JSON.parse(item.metadata || '{}') || {}; } catch (e) {}
  var o = String(m.origin || '').trim().toUpperCase(), d = String(m.dest || '').trim().toUpperCase();
  var route = (String(item.title || '').match(/\b[A-Z]{3}\b/g) || []).slice();
  if (o && route[0] !== o) route.unshift(o);
  if (d && route[route.length - 1] !== d) route.push(d);
  return route.filter(function(c, i) { return c && route.indexOf(c) === i; });
}

/** Pure: the country an address names, matched against the dataset's names. */
function tripAddressCountry_(location, countryNames) {
  var parts = String(location || '').split(',').map(function(x) { return x.trim(); }).filter(Boolean);
  for (var i = parts.length - 1; i >= Math.max(0, parts.length - 2); i--) {
    var n = visaNorm_(parts[i]);
    var hit = countryNames[VISA_ALIASES_[n] ? visaNorm_(VISA_ALIASES_[n]) : n];
    if (hit) return hit;
  }
  return '';
}

/**
 * Pure: the non-home countries a trip touches.
 * items: itinerary rows ({type,title,date,location,metadata}); countryNames:
 * normalized name → display name; airportCountry(code) → country name or '';
 * home: the home country's name. placeCountry(location), optional, names the
 * country of a place an address leaves unsaid ("Cozumel", "Port of Nassau").
 * Returns [{country, role, from, to, via}] where role is 'stay' (you are
 * there) or 'layover' (a flight only connects there).
 */
function tripCountries_(items, countryNames, airportCountry, home, placeCountry) {
  var homeN = visaNorm_(home || 'United States');
  var byN = {};
  function add(country, role, date, via) {
    if (!country) return;
    var n = visaNorm_(country);
    var aliasN = VISA_ALIASES_[n] ? visaNorm_(VISA_ALIASES_[n]) : n;
    if (aliasN === homeN || n === homeN) return;
    var c = byN[aliasN];
    if (!c) c = byN[aliasN] = { country: countryNames[aliasN] || country, role: role, from: date || '', to: date || '', via: [] };
    if (role === 'stay') c.role = 'stay';
    if (date && (!c.from || date < c.from)) c.from = date;
    if (date && (!c.to || date > c.to)) c.to = date;
    if (via && c.via.indexOf(via) === -1) c.via.push(via);
  }
  (items || []).forEach(function(it) {
    if (!it) return;
    if (it.type === 'flight') {
      var route = tripFlightRoute_(it);
      route.forEach(function(code, i) {
        var end = i === 0 || i === route.length - 1;
        add(airportCountry(code), end ? 'stay' : 'layover', it.date, end ? '' : code);
      });
      return;
    }
    var named = tripAddressCountry_(it.location, countryNames);
    if (!named && placeCountry && String(it.location || '').trim()) named = placeCountry(String(it.location).trim()) || '';
    add(named, 'stay', it.date, '');
  });
  return Object.keys(byN).map(function(k) { return byN[k]; })
    .sort(function(a, b) { return (a.from || '').localeCompare(b.from || '') || a.country.localeCompare(b.country); });
}

/**
 * Pure: is a geocoder's answer really the place this location names? Its best
 * match for an unknown word is some town somewhere, so the matched name must
 * appear in the location as a whole word. Ship-board and online locations are
 * never places.
 */
var TRIP_NOT_A_PLACE_ = /\b(at sea|sea day|on ?board|aboard|ship|cabin|deck|zoom|online|virtual|teams|meet)\b|https?:|www\./i;
function tripPlaceMatches_(location, name) {
  var loc = String(location || ''), n = String(name || '').trim();
  if (!loc || n.length < 3 || TRIP_NOT_A_PLACE_.test(loc)) return false;
  var norm = function(x) { return ' ' + String(x).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim() + ' '; };
  return norm(loc).indexOf(norm(n)) !== -1;
}

/** Pure: does a passport last long enough for this country? */
function tripPassportCheck_(expiry, tripEnd, country) {
  var ruleKnown = SCHENGEN_.indexOf(visaNorm_(country)) !== -1;
  var ruleMonths = ruleKnown ? 3 : 6;
  if (!expiry) return { status: 'unknown', label: 'No expiry date in Traveler Profiles', ruleMonths: ruleMonths, ruleKnown: ruleKnown };
  if (!tripEnd || expiry < tripEnd) return { status: 'expires', label: 'Expires ' + expiry + ', before you\'re back', ruleMonths: ruleMonths, ruleKnown: ruleKnown };
  var a = tripEnd.split('-').map(Number), b = expiry.split('-').map(Number);
  var months = (b[0] - a[0]) * 12 + (b[1] - a[1]) - (b[2] < a[2] ? 1 : 0);
  if (months < ruleMonths) return { status: 'short', months: months,
    label: 'Valid until ' + expiry + ': ' + months + ' month' + (months === 1 ? '' : 's') + ' after you\'re back, '
      + (ruleKnown ? country + ' asks for ' + ruleMonths : 'many countries ask for ' + ruleMonths), ruleMonths: ruleMonths, ruleKnown: ruleKnown };
  return { status: 'ok', months: months, label: 'Valid until ' + expiry, ruleMonths: ruleMonths, ruleKnown: ruleKnown };
}

/** Pure: one passport's tone for a country: its visa and its validity, the worse of the two. */
var TRIP_DOC_RANK_ = { red: 3, amber: 2, grey: 1, green: 0 };
function tripPassportTone_(p) {
  var v = p.color === 'red' ? 'red' : p.color === 'yellow' ? 'amber' : p.color === 'grey' ? 'grey' : 'green';
  var pp = p.passport ? (p.passport.status === 'expires' ? 'red' : p.passport.status === 'short' ? 'amber' : p.passport.status === 'unknown' ? 'grey' : 'green') : 'green';
  return TRIP_DOC_RANK_[pp] > TRIP_DOC_RANK_[v] ? pp : v;
}

/**
 * Pure: mark the passport each traveler would use for a country (use: true):
 * the one that gets them in most easily. A traveler with a visa-free passport
 * is fine even when their other passport needs a visa.
 */
function tripPickPassports_(travelers) {
  (travelers || []).forEach(function(t) {
    var best = null;
    (t.passports || []).forEach(function(p) {
      p.use = false;
      if (!best || TRIP_DOC_RANK_[tripPassportTone_(p)] < TRIP_DOC_RANK_[tripPassportTone_(best)]) best = p;
    });
    if (best) best.use = true;
  });
  return travelers;
}

/** Pure: the worst of a country's results, for its chip: red, amber, green or grey. Only the passport each traveler would use counts. */
function tripDocWorst_(travelers) {
  var worst = 'green', any = false;
  (travelers || []).forEach(function(t) {
    var ps = t.passports || [];
    var used = ps.filter(function(p) { return p.use; });
    (used.length ? used : ps).forEach(function(p) {
      any = true;
      var x = tripPassportTone_(p);
      if (TRIP_DOC_RANK_[x] > TRIP_DOC_RANK_[worst]) worst = x;
    });
  });
  return any ? worst : 'grey';
}

/**
 * GET ?action=trip_weather&days={"2026-11-13":"Lisboa",…}
 * A forecast high, low and WMO code for each day, in the city the dashboard
 * places that day. One forecast per city, through tripDailyForecast_ (cached,
 * and honest: nothing beyond its window). Days it cannot forecast are left out.
 */
function webTripWeather_(params) {
  var days = {};
  try { days = JSON.parse(params.days || '{}') || {}; } catch (e) { return { ok: false, error: 'days must be JSON' }; }
  var byCity = {};
  Object.keys(days).forEach(function(d) {
    var c = String(days[d] || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !c || c === 'Home' || c === 'At sea') return;
    (byCity[c] = byCity[c] || []).push(d);
  });
  var tz = Session.getScriptTimeZone();
  var last = Utilities.formatDate(new Date(Date.now() + 15 * 86400000), tz, 'yyyy-MM-dd');
  var out = {};
  Object.keys(byCity).slice(0, 8).forEach(function(city) {
    var ds = byCity[city].sort();
    var to = ds[ds.length - 1] < last ? ds[ds.length - 1] : last;
    if (ds[0] > to) return;
    var fc = tripDailyForecast_(city, ds[0], to) || [];
    fc.forEach(function(f) {
      if (ds.indexOf(f.date) === -1 || f.tMax == null) return;
      out[f.date] = { hi: Math.round(f.tMax), lo: f.tMin == null ? null : Math.round(f.tMin), code: f.code, precipMm: f.precipMm };
    });
  });
  return { ok: true, days: out };
}

/**
 * Pure: how far a trip reaches from home. places: [{name, lat, lon, timezone,
 * date}]; home: {lat, lon} or null; offsetOn(zone, date) → hours from UTC or
 * null; miles(a, b) → great-circle miles. The biggest clock change is measured
 * on each place's own date, so daylight saving is right; a place whose zone is
 * unknown is left out of it, never counted as zero.
 * Returns { shift: {name, hours, label} | null, farthest: {name, miles} | null }.
 */
function tripReach_(places, home, homeTz, offsetOn, miles) {
  var shift = null, far = null;
  (places || []).forEach(function(p) {
    if (!p) return;
    var po = offsetOn(p.timezone, p.date), ho = offsetOn(homeTz, p.date);
    if (typeof po === 'number' && typeof ho === 'number') {
      var h = Math.round((po - ho) * 100) / 100;
      if (!shift || Math.abs(h) > Math.abs(shift.hours)) shift = { name: p.name, hours: h };
    }
    if (home && typeof p.lat === 'number' && typeof p.lon === 'number') {
      var m = miles(home, p);
      if (typeof m === 'number' && (!far || m > far.miles)) far = { name: p.name, miles: m };
    }
  });
  if (shift) shift.label = shift.hours === 0 ? 'Same as home' : tzOffsetLabel_(shift.hours);
  return { shift: shift, farthest: far };
}

/**
 * Pure: the timezone to measure a place by. The calendar event's own zone wins
 * (you set it on the event; a cruise port's is exact). A geocoder's zone comes
 * next, unless it is a bare GMT/UTC/Etc zone: those come back for small islands
 * with no zone on record, and read as "+5h" from New York. Unknown is ''.
 */
function tripPlaceZone_(metadata, geoTz) {
  var m = {};
  try { m = JSON.parse(metadata || '{}') || {}; } catch (e) {}
  var own = String(m.startTz || m.timezone || '').trim();
  if (own) return own;
  var g = String(geoTz || '').trim();
  return /^(gmt|utc|z|etc\/.*)$/i.test(g) ? '' : g;
}

/**
 * GET ?action=trip_reach&tripKey=…&startDate=…&endDate=…
 * The trip as a whole, for Useful to know: its biggest clock change from home
 * and its farthest place. Every airport a flight touches and every located item
 * is looked up (at most 25, cached six hours); a place lookup counts only when
 * the location names the matched place. Home is Config weather_location and the
 * script's own timezone.
 */
function webTripReach_(params) {
  var tripKey = String(params.tripKey || '').trim();
  if (!tripKey) return { ok: false, error: 'tripKey required' };
  // With each calendar event's own timezone: the most reliable zone a port has.
  var items = tripItemsFor_(tripKey, String(params.startDate || ''), String(params.endDate || ''), 'trip_reach', true);
  var places = [], seen = {}, looked = 0;
  var add = function(key, date, lookup, name, metadata) {
    if (!key || seen[key] || looked >= 25) return;
    seen[key] = true; looked++;
    var g = null;
    try { g = lookup(); } catch (e) {}
    if (g && typeof g.lat === 'number') places.push({ name: name || g.name || key, lat: g.lat, lon: g.lon, timezone: tripPlaceZone_(metadata, g.timezone), date: date });
  };
  items.forEach(function(it) {
    if (it.type === 'flight') {
      var fm = {};
      try { fm = JSON.parse(it.metadata || '{}') || {}; } catch (e) {}
      var route = tripFlightRoute_(it);
      route.forEach(function(code, i) {
        // The flight event's own zones: departure for its first airport, arrival for its last.
        var z = i === 0 ? fm.startTz : i === route.length - 1 ? (fm.endTz || fm.startTz) : '';
        add('iata:' + code, it.date, function() { return travelAirportGeo_(code); }, code, JSON.stringify({ startTz: z || '' }));
      });
      return;
    }
    var loc = String(it.location || '').trim();
    if (!loc || TRIP_NOT_A_PLACE_.test(loc)) return;
    add('loc:' + loc.toLowerCase(), it.date, function() {
      var g = geocodePackingDestination_(loc, null);
      return g && tripPlaceMatches_(loc, g.name) ? g : null;
    }, null, it.metadata);
  });
  var homeCity = String(getConfigValues()['weather_location'] || '').trim();
  var home = null;
  try { home = homeCity ? geocodePackingDestination_(homeCity, null) : null; } catch (e) {}
  var reach = tripReach_(places, home, Session.getScriptTimeZone(), tzOffsetHoursOn_, haversineMiles_);
  Logger.log('trip_reach: ' + items.length + ' items, ' + looked + ' lookups, ' + places.length + ' places');
  return { ok: true, shift: reach.shift, farthest: reach.farthest, home: home ? home.name : '' };
}

/** GET ?action=trip_documents&tripKey=…&startDate=…&endDate=… */
/** The items a trip's checks read: what the itinerary shows, or the sheet's rows. */
function tripItemsFor_(tripKey, startDate, endDate, logTag, withEventTz) {
  // The same items the itinerary shows: stored rows plus the calendar events in
  // the trip's dates, where a cruise's ports usually live. The sheet alone is the
  // fallback if that read fails.
  var items = null;
  try {
    var merged = webGetItinerary_({ parameter: { tripKey: tripKey, startDate: startDate, endDate: endDate } }, { skipEventTz: !withEventTz });
    if (merged && merged.items) items = merged.items.map(function(it) {
      var d = it.date instanceof Date ? Utilities.formatDate(it.date, Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(it.date || '').trim();
      return { type: String(it.type || ''), title: String(it.title || ''), date: d, location: String(it.location || ''), metadata: String(it.metadata || '') };
    });
  } catch (err) { Logger.log(logTag + ': itinerary read failed, using sheet rows'); }
  var sheet = items ? null : getSpreadsheet().getSheetByName(TABS.ITINERARY);
  items = items || [];
  if (sheet && sheet.getLastRow() >= 2) {
    var tz = Session.getScriptTimeZone();
    sheet.getRange(2, 1, sheet.getLastRow() - 1, ITINERARY_HEADERS.length).getValues().forEach(function(r) {
      if (!tripRowIs_(r[1], r[ITINERARY_HEADERS.length - 1], tripKey)) return;
      items.push({ type: String(r[2] || ''), title: String(r[3] || ''),
        date: r[4] instanceof Date ? Utilities.formatDate(r[4], tz, 'yyyy-MM-dd') : String(r[4] || '').trim(),
        location: String(r[7] || ''), metadata: String(r[9] || '') });
    });
  }
  return items;
}

function webGetTripDocuments_(params) {
  var tripKey = String(params.tripKey || '').trim();
  var endDate = String(params.endDate || '').trim();
  if (!tripKey) return { ok: false, error: 'tripKey required' };
  var items = tripItemsFor_(tripKey, String(params.startDate || ''), endDate, 'trip_documents');
  var profiles = webGetProfiles_().profiles.filter(function(p) { return p.passportCountry; });
  // #233: only the people travelling on this trip, when its travellers are set.
  var going = [];
  try { going = typeof teTravellersForKey_ === 'function' ? teTravellersForKey_(tripKey) : []; } catch (e) { going = []; }
  if (going.length) profiles = profiles.filter(function(p) { return going.some(function(g) { return String(g).toLowerCase() === String(p.name).toLowerCase(); }); });
  // Visas and travel authorisations already held (Traveler Items) cover a country.
  var held = null;
  try { held = typeof tpHeld_ === 'function' && typeof tpItems_ === 'function' ? tpHeld_(tpItems_()) : null; } catch (e) { held = null; }
  var csv;
  try { csv = passportIndexCsv_(); }
  catch (err) { return { ok: false, error: 'Could not fetch visa data: ' + err.message }; }
  var countryNames = {};
  csv.split('\n')[0].split(',').slice(1).forEach(function(h) { if (h.trim()) countryNames[visaNorm_(h)] = h.trim(); });
  // An airport's country never changes, so it is cached as long as the cache allows.
  var memo = {}, cache = CacheService.getScriptCache();
  var airportCountry = function(code) {
    if (!/^[A-Z]{3}$/.test(code || '')) return '';
    if (memo[code] !== undefined) return memo[code];
    var hit = cache.get('iata_country_' + code);
    if (hit === null) { hit = resolveIataCountry_(code, null) || ''; cache.put('iata_country_' + code, hit, 21600); }
    return (memo[code] = hit);
  };
  // A place an address leaves unnamed is looked up by name, at most 20 per trip,
  // through the packing geocoder (cached six hours, cruise ports understood).
  var looked = 0, placeMemo = {};
  var placeCountry = function(location) {
    if (placeMemo[location] !== undefined) return placeMemo[location];
    if (TRIP_NOT_A_PLACE_.test(location) || looked >= 20) return (placeMemo[location] = '');
    looked++;
    var g = null;
    try { g = geocodePackingDestination_(location, null); } catch (e) {}
    return (placeMemo[location] = g && g.country && tripPlaceMatches_(location, g.name) ? g.country : '');
  };
  var home = String(getConfigValues()['home_country'] || 'United States');
  var countries = tripCountries_(items, countryNames, airportCountry, home, placeCountry).map(function(c) {
    var v = profiles.length ? visaResultsFor_(csv, c.country, profiles) : { results: [] };
    var travelers = (v.results || []).map(function(t) {
      return { name: t.name, passports: (t.passports || []).map(function(p) {
        return Object.assign({}, p, { passport: tripPassportCheck_(p.passportExpiry, endDate, c.country) });
      }) };
    });
    if (held) tpApplyHeld_(travelers, held, c.country, endDate);
    tripPickPassports_(travelers);
    return Object.assign({}, c, { travelers: travelers, worst: tripDocWorst_(travelers), note: v.note || '' });
  });
  Logger.log('trip_documents: ' + items.length + ' items, ' + looked + ' place lookups, ' + countries.length + ' countries');
  return { ok: true, home: home, countries: countries, profiles: profiles.length };
}

// ============================================================
// Victoria PTO Buffer Trigger
// ============================================================

function webTriggerVictoriaBuffer_(e) {
  var cfg     = readVictoriaPTOConfig_();
  var current = readVictoriaPTOBufferRemaining_(cfg);
  if (current <= 0) return { ok: false, error: 'No buffer days remaining.', remaining: 0 };
  var newVal = current - 1;
  setVictoriaPTOBufferRemaining_(newVal);
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  Logger.log('Victoria PTO Buffer Day triggered. Remaining: ' + newVal + '. Date: ' + today);
  return { ok: true, remaining: newVal, triggeredOn: today };
}

// ============================================================
// Skills — record_skill_practice (dashboard action name)
// ============================================================

function findSkillRow_(id) {
  var sheet = getSpreadsheet().getSheetByName(TABS.SKILLS);
  if (!sheet || sheet.getLastRow() < 2) return -1;
  var ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === id) return i + 2;
  }
  return -1;
}

function webRecordSkillPractice_(e) {
  var id = String((e.parameter || {}).id || '').trim();
  if (!id) return { ok: false, error: 'id required' };
  var row = findSkillRow_(id);
  if (row < 0) return { ok: false, error: 'skill not found: ' + id };
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  getSpreadsheet().getSheetByName(TABS.SKILLS).getRange(row, 7).setValue(today);
  Logger.log('webRecordSkillPractice_: ' + id + ' on ' + today);
  return { ok: true, id: id, lastPracticed: today, action: 'practice_recorded' };
}

// ============================================================
// Financial Scenarios + Life Plan Doc Sync
// ============================================================

function webGetSavedScenarios_(params) {
  var scenarios = getFinancialScenarios_((params && params.goalId) || null);
  return { ok: true, scenarios: scenarios };
}

function webSyncLifePlanDoc_() {
  try {
    var data = readLifePlanDoc_();
    if (data && data.configured === false) return { ok: false, error: 'Put the Life Plan doc’s link in Config → life_plan_doc_id.' };
    return { ok: true, parsed: data };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// ============================================================
// Resource Content Fetch (Explore tab — Drive file reader)
// ============================================================

/**
 * Extracts a Google Drive file ID from a URL or returns the raw value
 * if it already looks like a file ID (long alphanumeric string, no dots).
 * Returns '' if nothing useful is found.
 */
function extractDriveFileId_(url) {
  if (!url) return '';
  var u = String(url).trim();
  // Already a raw file ID (no dots, no slashes, 25+ chars)
  if (/^[a-zA-Z0-9_-]{25,}$/.test(u)) return u;
  // /d/{id}/ pattern — Google Docs, Sheets, Slides, Drive preview
  var m = u.match(/\/d\/([a-zA-Z0-9_-]{25,})/);
  if (m) return m[1];
  // ?id={id} or &id={id} pattern — Drive open/export links
  m = u.match(/[?&]id=([a-zA-Z0-9_-]{25,})/);
  if (m) return m[1];
  return '';
}

function webFetchResourceContent_(e) {
  var query = ((e.parameter && (e.parameter.id || e.parameter.name)) || '').trim();
  if (!query) return { ok: false, error: 'id or name required' };
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.RESOURCES);
  if (!sheet) return { ok: false, error: 'Resources sheet not found' };
  var rows = sheet.getDataRange().getValues();
  var hdrs = rows[0];
  var resource = null;
  // Try exact ID match first, then case-insensitive name match
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === query) {
      resource = {};
      hdrs.forEach(function(h, j) { resource[h] = rows[i][j]; });
      break;
    }
  }
  if (!resource) {
    var ql = query.toLowerCase();
    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][1]).trim().toLowerCase().indexOf(ql) >= 0) {
        resource = {};
        hdrs.forEach(function(h, j) { resource[h] = rows[i][j]; });
        break;
      }
    }
  }
  if (!resource) return { ok: false, error: 'Resource not found matching: ' + query };
  // Resolve Drive file ID — from dedicated column, then fall back to extracting from URL
  var driveFileId = extractDriveFileId_(String(resource['Drive File ID'] || '').trim()) ||
                    extractDriveFileId_(String(resource['URL'] || '').trim());
  if (!driveFileId) return { ok: false, error: 'no_drive_file', name: resource['Name'], url: resource['URL'] };
  try {
    var doc  = DocumentApp.openById(driveFileId);
    var text = doc.getBody().getText();
    if (text.length > 12000) text = text.substring(0, 12000) + '\n[...content truncated at 12,000 chars...]';
    return { ok: true, id: String(resource['ID'] || ''), name: resource['Name'], content: text };
  } catch (err) {
    return { ok: false, error: 'cannot_read_file', name: resource['Name'], url: resource['URL'], detail: err.message };
  }
}

// Family / Christmas Wish Lists (Issue #106) — read by structure in WishLists.js.

// ============================================================
// Health Appointments (Issue #85) — Calendar-based
// ============================================================
// Appointments are read from Google Calendar events tagged:
//   DR: Ahmed - Annual Physical
//   DR: Victoria - Dentist Cleaning
// No sheet is used. webLogHealthVisit_ creates a past calendar event.
// ============================================================

function webGetHealthAppointments_() {
  return { ok: true, appointments: apcMerged_() };   // Appts.js: with the typed doctor, phone and booking
}

/**
 * Creates a past Google Calendar event to record a health visit.
 * Victoria's visits go on the first calendar listed in the victoria_calendars
 * config key; all others go on the shared Joint Chaos calendar (never Ahmed's own).
 *
 * Params: person (default Ahmed), type (required), date (YYYY-MM-DD or blank = today)
 */
function webLogHealthVisit_(e) {
  var p         = e.parameter || {};
  var person    = (p.person || 'Ahmed').trim();
  var apptType  = (p.type   || '').trim();
  if (!apptType) throw new Error('type is required');

  var tz        = Session.getScriptTimeZone();
  var visitDate = new Date(p.date ? p.date : Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'));
  visitDate.setHours(12, 0, 0, 0);  // noon avoids timezone edge-cases on all-day events

  // Choose calendar: Victoria → first victoria_calendars entry; otherwise → Joint Chaos
  var cal = null;
  var cfg = getConfigValues();
  if (person.toLowerCase() === 'victoria') {
    var vicList = (cfg['victoria_calendars'] || '')
      .split(',').map(function(s) { return s.trim().toLowerCase(); }).filter(Boolean);
    if (vicList.length > 0) {
      CalendarApp.getAllCalendars().forEach(function(c) {
        if (!cal && vicList.indexOf(c.getName().toLowerCase()) !== -1) cal = c;
      });
    }
  }
  if (!cal) cal = veraSharedCal_();   // Ahmed's (and Victoria's without her calendar) go on Joint Chaos

  // ✦ in front marks it as VERA's; getHealthAppointments_ reads past the mark.
  var title = veraCreateEvent_('appointments', { cal: cal, title: 'DR: ' + person + ' - ' + apptType, day: visitDate }).title;   // #309

  // Compute next due for the response
  var interval = healthApptInterval_(apptType);
  var nd       = new Date(visitDate); nd.setMonth(nd.getMonth() + interval);
  var nextDue  = Utilities.formatDate(nd, tz, 'yyyy-MM-dd');
  var visitStr = Utilities.formatDate(visitDate, tz, 'yyyy-MM-dd');

  Logger.log('webLogHealthVisit_: created "' + title + '" on ' + visitStr + ' (' + cal.getName() + ')');
  return {
    ok: true, person: person, type: apptType,
    visitDate: visitStr, nextDue: nextDue,
    calendarName: cal.getName(), action: 'logged',
    message: 'Added to ' + cal.getName() + ': ' + title + ', ' + visitStr + ' · next due ' + nextDue,
  };
}

/**
 * Creates a calendar event to start tracking a new appointment type.
 * Uses the lastAppointment date if provided; otherwise today.
 * This gives VERA a past event to anchor next-due computation.
 */
function webAddHealthAppointment_(e) {
  var p    = e.parameter || {};
  var type = (p.type || '').trim();
  if (!type) throw new Error('type is required');
  return webLogHealthVisit_({
    parameter: {
      person: (p.person || 'Ahmed').trim(),
      type:   type,
      date:   (p.lastAppointment || '').trim() || '',
    },
  });
}

// These sheet-based operations are no longer applicable — appointments are
// managed directly in Google Calendar.
function webUpdateHealthAppointment_() {
  return { ok: false, error: 'Edit appointments directly in Google Calendar.' };
}
function webDeleteHealthAppointment_() {
  return { ok: false, error: 'Delete appointments directly in Google Calendar.' };
}

// ---- Trip Budget (Issue #96) ------------------------------------------------

/**
 * GET get_trip_budget — params: tripKey
 * Returns { ok, tripKey, items: [...], summary: { budgeted, actual, diff, tripBudget, travellers } }
 */
function webGetTripBudget_(e) {
  var p       = (e && e.parameter) ? e.parameter : {};
  var tripKey = (p.tripKey || '').trim();
  if (!tripKey) return { ok: false, error: 'tripKey required' };

  // Opening a trip's Budget re-totals what it actually cost first (TripActuals.js).
  tripActualsOnView_(tripKey, p.tripId);

  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.TRIP_BUDGET);
  if (!sheet) return { ok: true, tripKey: tripKey, items: [], summary: null };

  var items = [];
  if (sheet.getLastRow() >= 2) {
    var rows = sheet.getDataRange().getValues();
    var hdrs = rows[0];
    rows.slice(1).forEach(function(r) {
      if (!r[0]) return;
      var obj = {};
      hdrs.forEach(function(h, i) { obj[h] = r[i]; });
      if (tripRowIs_(obj['Trip Key'], obj['Trip ID'], tripKey)) items.push(obj);
    });
  }

  // Fetch trip-level settings from TripMeta
  var meta = {};
  try { meta = webGetTripMeta_(e); } catch(err_) { /* graceful */ }
  var tripBudget   = meta.tripBudget   || '';
  var travellers   = meta.tripTravellers || 2;

  var totalBudgeted = 0, totalActual = 0;
  items.forEach(function(it) {
    totalBudgeted += Number(it['Budgeted']) || 0;
    totalActual   += Number(it['Actual'])   || 0;
  });
  if (typeof tmSpendsTotal_ === 'function') totalActual += tmSpendsTotal_(tripKey, p.tripId);   // TripMoney.js (#289): spends count

  // A Business Trip's costs are the employer's: shown as "Employer pays", to claim back (WorkTrips.js).
  var employerPays = tripWorkKind_(meta.context) === 'business';
  var summary = {
    employerPays: employerPays,
    toClaim:     employerPays ? totalActual : 0,
    budgeted:    totalBudgeted,
    actual:      totalActual,
    diff:        totalActual - totalBudgeted,
    tripBudget:  tripBudget,
    travellers:  travellers,
    perPerson:   travellers > 1 ? (totalActual / travellers) : totalActual,
  };

  return { ok: true, tripKey: tripKey, items: items, summary: summary };
}

/**
 * GET save_budget_item — params: tripKey, id (optional for update), category, label, budgeted, actual, notes
 * Add (no id) or update (with id) a line item.
 */
function webSaveBudgetItem_(e) {
  var p        = (e && e.parameter) ? e.parameter : {};
  var tripKey  = tripKeyForWrite_((p.tripKey || '').trim());   // the trip's current key
  var id       = (p.id       || '').trim();
  var category = (p.category || '').trim();
  var label    = (p.label    || '').trim();
  var budgeted = p.budgeted !== undefined ? (Number(p.budgeted) || 0) : '';
  var actual   = p.actual   !== undefined ? (Number(p.actual)   || 0) : '';
  var notes    = (p.notes    || '').trim();

  if (!tripKey)  return { ok: false, error: 'tripKey required' };
  if (!category) return { ok: false, error: 'category required' };
  if (!label)    return { ok: false, error: 'label required' };

  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.TRIP_BUDGET);
  if (!sheet) throw new Error('Trip Budget tab not found. Run setupVERA() first.');

  // Update existing item
  if (id) {
    if (sheet.getLastRow() >= 2) {
      var rows = sheet.getDataRange().getValues();
      var hdrs = rows[0];
      var catIdx   = hdrs.indexOf('Category');
      var labelIdx = hdrs.indexOf('Label');
      var budgIdx  = hdrs.indexOf('Budgeted');
      var actIdx   = hdrs.indexOf('Actual');
      var notesIdx = hdrs.indexOf('Notes');
      for (var i = 1; i < rows.length; i++) {
        if (String(rows[i][0]).trim() === id) {
          if (catIdx   >= 0) sheet.getRange(i + 1, catIdx   + 1).setValue(category);
          if (labelIdx >= 0) sheet.getRange(i + 1, labelIdx + 1).setValue(label);
          if (budgIdx  >= 0 && p.budgeted !== undefined) sheet.getRange(i + 1, budgIdx + 1).setValue(budgeted);
          if (actIdx   >= 0 && p.actual   !== undefined) sheet.getRange(i + 1, actIdx  + 1).setValue(actual);
          if (notesIdx >= 0) sheet.getRange(i + 1, notesIdx + 1).setValue(notes);
          return { ok: true, id: id, action: 'updated' };
        }
      }
    }
    return { ok: false, error: 'Item not found: ' + id };
  }

  // Add new item
  var newId = 'BUDG-' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd') +
              '-' + String(Date.now()).slice(-4);
  sheet.appendRow([newId, tripKey, category, label, budgeted, actual, notes]);
  return { ok: true, id: newId, action: 'added',
           item: { ID: newId, 'Trip Key': tripKey, Category: category, Label: label,
                   Budgeted: budgeted, Actual: actual, Notes: notes } };
}

/**
 * GET delete_budget_item — params: id
 */
function webDeleteBudgetItem_(e) {
  var id = ((e && e.parameter && e.parameter.id) || '').trim();
  if (!id) return { ok: false, error: 'id required' };

  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.TRIP_BUDGET);
  if (!sheet || sheet.getLastRow() < 2) return { ok: false, error: 'not found' };

  var rows = sheet.getDataRange().getValues();
  for (var i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][0]).trim() === id) {
      sheet.deleteRow(i + 1);
      return { ok: true, id: id };
    }
  }
  return { ok: false, error: 'not found: ' + id };
}

/**
 * GET set_trip_budget_settings — params: tripKey, tripBudget (optional), tripTravellers (optional)
 * Stores trip-level budget cap and traveller count in TripMeta.
 */
function webSetTripBudgetSettings_(e) {
  var p            = (e && e.parameter) ? e.parameter : {};
  var tripKey      = tripKeyForWrite_((p.tripKey || '').trim());   // the trip's current key
  if (!tripKey) return { ok: false, error: 'tripKey required' };

  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.TRIP_META);
  if (!sheet) throw new Error('TripMeta tab not found. Run setupVERA() to create it.');

  // By POSITION, the way webGetTripMeta_ reads them back (columns 6 and 7). This
  // used to find the columns by header name, and on a header row whose labels had
  // drifted it wrote the budget over Characteristics and the traveller count into
  // the Trip ID column, where nothing ever read them.
  ensureTripMetaColumns_(sheet);
  var budgetCol = TRIP_META_HEADERS.indexOf('Trip Budget')     + 1;
  var travCol   = TRIP_META_HEADERS.indexOf('Trip Travellers') + 1;

  if (sheet.getLastRow() >= 2) {
    var ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
    var metaIdx = tripKeyRowIndex_(ids.map(function(r) { return r[0]; }), tripKey, tripIdColumn_(sheet, TRIP_META_HEADERS.length));   // #249: ID first
    for (var i = 0; i < ids.length; i++) {
      if (i === metaIdx) {
        var rowNum = i + 2;
        if (String(ids[i][0]).trim() !== tripKey) sheet.getRange(rowNum, 1).setValue(tripKey);
        if (p.tripBudget     !== undefined) sheet.getRange(rowNum, budgetCol).setValue(Number(p.tripBudget)     || '');
        if (p.tripTravellers !== undefined) sheet.getRange(rowNum, travCol).setValue(Number(p.tripTravellers)   || 2);
        return { ok: true };
      }
    }
  }

  // No existing TripMeta row — create one with minimal data
  var tz    = Session.getScriptTimeZone();
  var today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var row = TRIP_META_HEADERS.map(function() { return ''; });
  row[0] = tripKey; row[3] = today;
  row[budgetCol - 1] = p.tripBudget !== undefined ? (Number(p.tripBudget) || '') : '';
  row[travCol - 1]   = p.tripTravellers !== undefined ? (Number(p.tripTravellers) || 2) : 2;
  row[TRIP_META_HEADERS.length - 1] = (typeof tripIdCell_ === 'function' ? tripIdCell_(tripKey) : '');   // Trip ID
  sheet.appendRow(row);
  return { ok: true };
}

/** Itinerary type → Trip Budget category and label. Used by the import below and by TripActuals.js. */
var TRIP_BUDGET_TYPE_MAP_ = {
  'flight':     { category: 'flights',   label: '\u2708\uFE0F Flights' },
  'hotel':      { category: 'lodging',   label: '\uD83C\uDFE8 Lodging' },
  'stay':       { category: 'lodging',   label: '\uD83C\uDFE8 Lodging' },
  'car':        { category: 'transport', label: '\uD83D\uDE97 Transportation' },
  'transport':  { category: 'transport', label: '\uD83D\uDE97 Transportation' },
  'cruise':     { category: 'lodging',   label: '\uD83C\uDFE8 Lodging' },
  'train':      { category: 'transport', label: '\uD83D\uDE97 Transportation' },
  'bus':        { category: 'transport', label: '\uD83D\uDE97 Transportation' },
  'activity':   { category: 'activities', label: '\uD83C\uDFAD Activities' },
  'tour':       { category: 'activities', label: '\uD83C\uDFAD Activities' },
  'restaurant': { category: 'food',      label: '\uD83C\uDF7D Food & Dining' },
  // The email parser's own type names (EmailParser.js callClaudeCreateEnrich_).
  'dining':     { category: 'food',      label: '\uD83C\uDF7D Food & Dining' },
  'car_rental': { category: 'transport', label: '\uD83D\uDE97 Transportation' },
  'rental_car': { category: 'transport', label: '\uD83D\uDE97 Transportation' },
  'show':       { category: 'activities', label: '\uD83C\uDFAD Activities' },
  'spa':        { category: 'activities', label: '\uD83C\uDFAD Activities' },
};

/**
 * GET import_budget_from_itinerary — params: tripKey
 * Reads itinerary items for the trip and creates blank budget line items per detected category.
 * Skips categories already present for this trip.
 */
function webImportBudgetFromItinerary_(e) {
  var p       = (e && e.parameter) ? e.parameter : {};
  var tripKey = tripKeyForWrite_((p.tripKey || '').trim());   // the trip's current key
  if (!tripKey) return { ok: false, error: 'tripKey required' };

  // Map itinerary types to budget categories (shared with TripActuals.js)
  var typeToCategory = TRIP_BUDGET_TYPE_MAP_;

  var ss         = getSpreadsheet();
  var itinSheet  = ss.getSheetByName(TABS.ITINERARY);
  var budgSheet  = ss.getSheetByName(TABS.TRIP_BUDGET);
  if (!budgSheet) throw new Error('Trip Budget tab not found. Run setupVERA() first.');

  // Collect existing categories for this trip
  var existingCategories = {};
  if (budgSheet.getLastRow() >= 2) {
    var bRows  = budgSheet.getDataRange().getValues();
    var bHdrs  = bRows[0];
    var bTkIdx = bHdrs.indexOf('Trip Key');
    var bCatIdx = bHdrs.indexOf('Category');
    bRows.slice(1).forEach(function(r) {
      if (tripRowIs_(r[bTkIdx], r[bHdrs.indexOf('Trip ID')], tripKey)) existingCategories[r[bCatIdx]] = true;
    });
  }

  // Read itinerary
  var seenCategories = {};
  var added = [];
  if (itinSheet && itinSheet.getLastRow() >= 2) {
    var iRows = itinSheet.getRange(2, 1, itinSheet.getLastRow() - 1, ITINERARY_HEADERS.length).getValues();
    iRows.forEach(function(r) {
      var rowTripKey = String(r[1]).trim();
      if (!tripRowIs_(rowTripKey, r[ITINERARY_HEADERS.length - 1], tripKey)) return;
      var type    = String(r[2]).trim().toLowerCase();
      var mapping = typeToCategory[type];
      if (!mapping) return;
      if (seenCategories[mapping.category])     return; // deduplicate per type
      if (existingCategories[mapping.category]) return; // skip already present
      seenCategories[mapping.category] = true;

      var newId = 'BUDG-' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd') +
                  '-' + String(Date.now()).slice(-4) + String(added.length);
      budgSheet.appendRow([newId, tripKey, mapping.category, mapping.label, '', '', '']);
      added.push({ id: newId, category: mapping.category, label: mapping.label });
    });
  }

  return { ok: true, added: added, count: added.length };
}

/**
 * GET copy_trip_budget — params: tripKey (destination), sourceTripKey
 * Copies budgeted amounts from sourceTripKey; does not overwrite existing items.
 */
function webCopyTripBudget_(e) {
  var p             = (e && e.parameter) ? e.parameter : {};
  var tripKey       = tripKeyForWrite_((p.tripKey || '').trim());   // the trip's current key
  var sourceTripKey = (p.sourceTripKey || '').trim();
  if (!tripKey)       return { ok: false, error: 'tripKey required' };
  if (!sourceTripKey) return { ok: false, error: 'sourceTripKey required' };
  if (tripKey === sourceTripKey) return { ok: false, error: 'Source and destination must differ' };

  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.TRIP_BUDGET);
  if (!sheet) throw new Error('Trip Budget tab not found. Run setupVERA() first.');

  var existingCategories = {};
  var sourceItems        = [];

  if (sheet.getLastRow() >= 2) {
    var rows    = sheet.getDataRange().getValues();
    var hdrs    = rows[0];
    var tkIdx   = hdrs.indexOf('Trip Key');
    var catIdx  = hdrs.indexOf('Category');
    var labIdx  = hdrs.indexOf('Label');
    var budgIdx = hdrs.indexOf('Budgeted');
    var notIdx  = hdrs.indexOf('Notes');

    rows.slice(1).forEach(function(r) {
      var rk = String(r[tkIdx]).trim();
      var rid = r[hdrs.indexOf('Trip ID')];
      if (tripRowIs_(rk, rid, tripKey))       existingCategories[r[catIdx]] = true;
      if (tripRowIs_(rk, rid, sourceTripKey)) {
        sourceItems.push({ category: String(r[catIdx]), label: String(r[labIdx]),
                           budgeted: r[budgIdx], notes: String(r[notIdx] || '') });
      }
    });
  }

  var added = [];
  sourceItems.forEach(function(src) {
    if (existingCategories[src.category]) return; // do not overwrite
    var newId = 'BUDG-' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd') +
                '-' + String(Date.now()).slice(-4) + String(added.length);
    sheet.appendRow([newId, tripKey, src.category, src.label, src.budgeted, '', src.notes]);
    added.push({ id: newId, category: src.category, label: src.label });
  });

  return { ok: true, added: added, count: added.length };
}

/**
 * GET list_trips_with_budgets
 * Returns trips that have at least one budget line item (for the Copy dropdown).
 */
function webListTripsWithBudgets_() {
  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.TRIP_BUDGET);
  if (!sheet || sheet.getLastRow() < 2) return { ok: true, trips: [] };

  var rows  = sheet.getDataRange().getValues();
  var hdrs  = rows[0];
  var tkIdx = hdrs.indexOf('Trip Key');

  var seen = {};
  rows.slice(1).forEach(function(r) {
    var tk = String(r[tkIdx]).trim();
    if (tk) seen[tk] = true;
  });

  return { ok: true, trips: Object.keys(seen) };
}

// ─── TAX DOCUMENTS ────────────────────────────────────────────────────────────

function webGetTaxDocuments_(e) {
  // Tax.js: every document with Received On, and per document when it usually arrives
  // (last year's copy) and how late it is; the year filter applies after, so last year counts.
  var all = txAllDocs_();
  var yearFilter = e && e.parameter && e.parameter.year ? String(e.parameter.year) : null;
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'), usual = txUsual_(all, today);
  var docs = all.filter(function(d) { return !yearFilter || String(d.taxYear) === yearFilter; }).map(function(d) {
    var u = usual[d.id];
    return Object.assign({}, d, u ? { usual: txWhen_(u.expected), expected: u.expected, daysLate: u.daysLate } : {});
  });
  return { ok: true, documents: docs };
}

function webAddTaxDocument_(e) {
  var p  = e.parameter;
  var ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sh = ss.getSheetByName(TABS.TAX_DOCUMENTS);
  if (!sh) return errOut_('Tax Documents sheet not found', 500);
  var id = Utilities.getUuid();
  sh.appendRow([
    id, p.taxYear || '', p.formType || '', p.issuer || '', p.account || '',
    p.category || 'Other', p.status || 'not_received', p.docLink || '',
    p.owner || 'Ahmed', p.notes || ''
  ]);
  return { ok: true, id: id };
}

function webUpdateTaxDocument_(e) {
  var p  = e.parameter;
  if (!p.id) return errOut_('Missing id', 400);
  var ss  = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sh  = ss.getSheetByName(TABS.TAX_DOCUMENTS);
  if (!sh || sh.getLastRow() < 2) return errOut_('Not found', 404);
  var ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(function(r) { return r[0]; });
  var idx = ids.indexOf(p.id);
  if (idx === -1) return errOut_('Not found', 404);
  var row = idx + 2;
  if (p.taxYear   !== undefined) sh.getRange(row, 2).setValue(p.taxYear);
  if (p.formType  !== undefined) sh.getRange(row, 3).setValue(p.formType);
  if (p.issuer    !== undefined) sh.getRange(row, 4).setValue(p.issuer);
  if (p.account   !== undefined) sh.getRange(row, 5).setValue(p.account);
  if (p.category  !== undefined) sh.getRange(row, 6).setValue(p.category);
  if (p.status    !== undefined) { txStampReceived_(sh, row, String(sh.getRange(row, 7).getValue() || 'not_received'), p.status); sh.getRange(row, 7).setValue(p.status); }   // Tax.js
  if (p.docLink   !== undefined) sh.getRange(row, 8).setValue(p.docLink);
  if (p.owner     !== undefined) sh.getRange(row, 9).setValue(p.owner);
  if (p.notes     !== undefined) sh.getRange(row, 10).setValue(p.notes);
  return { ok: true };
}

function webDeleteTaxDocument_(e) {
  var p  = e.parameter;
  if (!p.id) return errOut_('Missing id', 400);
  var ss  = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sh  = ss.getSheetByName(TABS.TAX_DOCUMENTS);
  if (!sh || sh.getLastRow() < 2) return errOut_('Not found', 404);
  var ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(function(r) { return r[0]; });
  var idx = ids.indexOf(p.id);
  if (idx === -1) return errOut_('Not found', 404);
  sh.deleteRow(idx + 2);
  return { ok: true };
}

function webCopyTaxYear_(e) {
  var p  = e.parameter;
  if (!p.fromYear || !p.toYear) return errOut_('Missing fromYear or toYear', 400);
  var ss  = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sh  = ss.getSheetByName(TABS.TAX_DOCUMENTS);
  if (!sh || sh.getLastRow() < 2) return { ok: true, copied: 0 };
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, TAX_DOCUMENT_HEADERS.length).getValues();
  var copied = 0;
  rows.forEach(function(r) {
    if (!r[0] || String(r[1]) !== String(p.fromYear)) return;
    sh.appendRow([
      Utilities.getUuid(), p.toYear, r[2], r[3], r[4],
      r[5], 'not_received', r[7], r[8], r[9]
    ]);
    copied++;
  });
  return { ok: true, copied: copied };
}

// ─── TAX PREPARER (Issue #174) ────────────────────────────────────────────────

function webGetTaxPreparer_(e) {
  var year = ((e.parameter || {}).year || '').toString().trim();
  if (!year) return { ok: false, error: 'year required' };
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.TAX_PREPARER);
  if (!sheet || sheet.getLastRow() < 2) return { ok: true, preparer: null };
  var tz   = Session.getScriptTimeZone();
  var rows = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() !== year) continue;
    return { ok: true, preparer: {
      taxYear:      rows[i][0],
      type:         rows[i][1],
      name:         rows[i][2],
      firm:         rows[i][3],
      phone:        rows[i][4],
      email:        rows[i][5],
      software:     rows[i][6],
      filingStatus: rows[i][7] || 'Not Started',
      filedDate:    rows[i][8] instanceof Date
                      ? Utilities.formatDate(rows[i][8], tz, 'yyyy-MM-dd')
                      : (rows[i][8] || ''),
      confirmation: rows[i][9],
      notes:        rows[i][10],
    }};
  }
  return { ok: true, preparer: null };
}

function webSaveTaxPreparer_(e) {
  var p    = e.parameter || {};
  var year = (p.year || '').trim();
  if (!year) return { ok: false, error: 'year required' };
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.TAX_PREPARER);
  if (!sheet) return { ok: false, error: 'Tax Preparer sheet not found' };
  var row = [
    year,
    (p.type         || '').trim(),
    (p.name         || '').trim(),
    (p.firm         || '').trim(),
    (p.phone        || '').trim(),
    (p.email        || '').trim(),
    (p.software     || '').trim(),
    (p.filingStatus || 'Not Started').trim(),
    (p.filedDate    || '').trim(),
    (p.confirmation || '').trim(),
    (p.notes        || '').trim(),
  ];
  if (sheet.getLastRow() >= 2) {
    var ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      if (String(ids[i][0]).trim() === year) {
        sheet.getRange(i + 2, 1, 1, TAX_PREPARER_HEADERS.length).setValues([row]);
        return { ok: true };
      }
    }
  }
  sheet.appendRow(row);
  return { ok: true };
}

function webDeleteTaxPreparer_(e) {
  var year  = ((e.parameter || {}).year || '').trim();
  if (!year) return { ok: false, error: 'year required' };
  var sheet = SpreadsheetApp.openById(CONFIG.SHEET_ID).getSheetByName(TABS.TAX_PREPARER);
  if (!sheet || sheet.getLastRow() < 2) return { ok: true };
  var ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  for (var i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0]).trim() === year) { sheet.deleteRow(i + 2); return { ok: true }; }
  }
  return { ok: true };
}

// ─── NOTES (Google Doc backed) (Issue #167) ───────────────────────────────────

function webGetNoteCategories_() {
  // Categories are a fixed constant — no Doc access needed
  return { ok: true, categories: NOTES_CATEGORIES };
}

function webGetNotes_(e) {
  try {
    var category = e && e.parameter && e.parameter.category ? e.parameter.category : '';
    var notes    = readAllNotes_(getNotesDocId_());
    if (category) {
      notes = notes.filter(function(n) { return n.category === category; });
    }
    // Sort: pinned first, then by date desc
    notes.sort(function(a, b) {
      if (a.pinned && !b.pinned) return -1;
      if (!a.pinned && b.pinned) return 1;
      return b.dateAdded.localeCompare(a.dateAdded);
    });
    return { ok: true, notes: notes };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function webAddNote_(e) {
  try {
    // Newest at the top, with the #252 columns (Notes.js ntAdd_): #tags from the text, ✨, Vault, Back on.
    return { ok: true, id: ntAdd_(e.parameter || {}) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function webUpdateNote_(e) {
  try {
    var p     = e.parameter;
    if (!p.id) return errOut_('Missing id', 400);
    var notes = readAllNotes_(getNotesDocId_());
    var note  = null;
    for (var i = 0; i < notes.length; i++) { if (notes[i].id === p.id) { note = notes[i]; break; } }
    if (!note) return errOut_('Note not found', 404);
    var table  = getNotesTable_(getNotesDocId_());
    ntEnsureHeader_(table);   // Notes.js (#252)
    var row    = table.getRow(note.rowIndex);
    var fields = { 2: p.title, 3: p.content, 4: p.tags, 5: p.relatedTo, 6: p.pinned, 7: p.category };
    if (p.tags !== undefined) {   // stored one way: 'sizes, move', plus any #tags now typed in the text
      var tl = ntTagList_(p.tags);
      ntParseTags_((p.title != null ? p.title : note.title) + '\n' + (p.content != null ? p.content : note.content)).forEach(function(t) { if (tl.indexOf(t) === -1) tl.push(t); });
      fields[4] = tl.join(', ');
    }
    var vault = p.vault !== undefined ? ntBool_(p.vault) : (note.vault ? 'true' : '');
    if (p.vault !== undefined) fields[NT_COL_.VAULT] = vault;
    if (p.share !== undefined || p.vault !== undefined) fields[NT_COL_.SHARE] = vault ? '' : ntBool_(p.share !== undefined ? p.share : note.share);   // a Vault note is never shared
    if (p.hideLabel !== undefined) fields[NT_COL_.HIDE] = vault ? ntBool_(p.hideLabel) : '';
    if (p.backOn !== undefined) fields[NT_COL_.BACK] = /^\d{4}-\d{2}-\d{2}$/.test(String(p.backOn)) ? p.backOn : '';
    if (p.clearPicture === 'true') fields[NT_COL_.PICTURE] = '';
    // Into or out of the Vault: the picture moves to the matching Drive folder (Docs › Files › Vault or Notes).
    // A failed move is logged; the note still saves.
    if (p.vault !== undefined && note.picture && p.clearPicture !== 'true' && !!vault !== !!note.vault) {
      try { veraDriveMove_(note.picture, vault ? 'vault' : 'notes'); } catch (mvErr) { Logger.log('update_note: picture not moved (non-fatal) — ' + mvErr.message); }
    }
    if (p.clearLink === 'true') fields[NT_COL_.LINK] = '';
    for (var col in fields) if (fields[col] === undefined) delete fields[col];
    fields[NT_COL_.UPDATED] = ntNow_();
    ntSetCells_(row, fields);
    // "Bring this back on…" can also make a Task due that day.
    if (p.backTask === 'true' && fields[NT_COL_.BACK]) {
      try { webAddTask_({ parameter: { task: 'Look at note: ' + String(p.title != null ? p.title : note.title).slice(0, 80), dueDate: fields[NT_COL_.BACK], notes: 'From Notes' } }); } catch (tErr) {}
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function webDeleteNote_(e) {
  try {
    var p    = e.parameter;
    if (!p.id) return errOut_('Missing id', 400);
    var docId = getNotesDocId_();
    var notes = readAllNotes_(docId);
    var note  = null;
    for (var i = 0; i < notes.length; i++) { if (notes[i].id === p.id) { note = notes[i]; break; } }
    if (!note) return errOut_('Note not found', 404);
    getNotesTable_(docId).removeRow(note.rowIndex);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function webPinNote_(e) {
  try {
    var p    = e.parameter;
    if (!p.id) return errOut_('Missing id', 400);
    var docId  = getNotesDocId_();
    var notes  = readAllNotes_(docId);
    var note   = null;
    for (var i = 0; i < notes.length; i++) { if (notes[i].id === p.id) { note = notes[i]; break; } }
    if (!note) return errOut_('Note not found', 404);
    var newVal = note.pinned ? '' : 'true';
    getNotesTable_(docId).getRow(note.rowIndex).getCell(6).setText(newVal);
    return { ok: true, pinned: newVal === 'true' };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// ============================================================
// COUPONS — Issue #173
// ============================================================

/**
 * POST extract_coupon — sends the image to Claude vision and returns structured fields.
 * Body: { action, imageBase64, imageMimeType }
 */
function webExtractCoupon_(body) {
  var b = body || {};
  // The same file checks as gift cards: a photo or PDF, under 10 MB.
  var f = gcFileBlock_(b.imageBase64, b.imageMimeType);
  if (f.error) return { ok: false, error: f.error };
  var prompt =
    'Extract coupon/deal details from this image. ' +
    'Return ONLY a valid JSON object (no markdown fences) with these exact keys:\n' +
    'store (brand/store name), offer (full offer text), discount (amount or % only, e.g. "$75 OFF"), ' +
    'minSpend (number only, no $ sign, empty string if none), ' +
    'offerCode (promo/offer code if visible, else ""), ' +
    'customerCode (personalised customer or account number if visible, else ""), ' +
    'expires (YYYY-MM-DD if visible, else ""), ' +
    'channel ("In-Store" | "Online" | "Both" | ""), ' +
    'addressedTo (name printed on coupon if personalised, else "").';
  // #260 phase 2 (PhotoRead.js): OCR, then AI; without AI the coupon is read from the OCR text.
  var pr = prRead_('coupon_read', {
    files: [{ b64: f.block.source.data, mime: f.block.source.media_type }],
    ai: function() {
      return veraAiFetch_('coupon_read', {
        method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { 'x-api-key': getApiKey(), 'anthropic-version': '2023-06-01' },
        payload: JSON.stringify({ model: CLAUDE_MODEL, max_tokens: 512, messages: [{ role: 'user', content: [f.block, { type: 'text', text: prompt }] }] })
      });
    },
    read: function(ocr, rules) { return prCoupon_(ocr, rules, { today: Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd') }); },
    learn: function(ocr, text, rules) {
      var y = prAiJson_(text); if (!y || !String(y.store || '').trim()) return [];
      return prLearnStore_(ocr, String(y.store).trim(), rules).concat(prLearnFields_(ocr, String(y.store).trim(), { offerCode: String(y.offerCode || '') }, { offerCode: PR_CODE_RE_ }));
    }
  });
  if (!pr.ok) return { ok: false, error: pr.code === 503 ? pr.error : 'VERA couldn’t read the coupon (' + pr.code + '). Type it in instead.' };
  if (pr.source !== 'ai') return { ok: true, extracted: pr.obj, source: pr.source, unsure: pr.unsure || [] };
  var extracted = prAiJson_(pr.text);
  if (!extracted || typeof extracted !== 'object' || Array.isArray(extracted)) return { ok: false, error: 'VERA couldn’t make out a coupon in that. Try a sharper photo, or type it in.' };
  return { ok: true, extracted: extracted, source: 'ai' };
}

// ---- Chores For Others (Issue #180) -----------------------------------------

function webGetChoresForOthers_() {
  return { ok: true, chores: getChoresForOthers_() };
}

function webAddChoreForOthers_(e) {
  var p        = e.parameter || {};
  var task     = (p.task     || '').trim();
  var assignee = (p.assignee || '').trim();
  var reward   = (p.reward   || '').trim();
  var notes    = (p.notes    || '').trim();
  if (!task) throw new Error('Task is required');
  return addChoreForOthers_(task, assignee, reward, notes);
}

function webCompleteChoreForOthers_(e) {
  var id = ((e.parameter && e.parameter.id) || '').trim();
  if (!id) throw new Error('id is required');
  return completeChoreForOthers_(id);
}

function webUpdateChoreForOthers_(e) {
  var p  = e.parameter || {};
  var id = (p.id || '').trim();
  if (!id) throw new Error('id is required');
  var fields = {};
  ['Task', 'Assignee', 'Reward', 'Status', 'Notes'].forEach(function(f) {
    if (p[f] !== undefined) fields[f] = p[f];
  });
  return updateChoreForOthers_(id, fields);
}

/** GET chore_for_others_paid — id (one chore) or assignee (all their done, unpaid ones): stamps Paid. */
function webPayChoresForOthers_(e) {
  var p = e.parameter || {};
  return payChoresForOthers_(String(p.id || '').trim(), String(p.assignee || '').trim());
}

function webDeleteChoreForOthers_(e) {
  var id = ((e.parameter && e.parameter.id) || '').trim();
  if (!id) throw new Error('id is required');
  return deleteChoreForOthers_(id);
}

/**
 * GET get_coupons — the Coupons sheet's rows as JSON. Each says whether it has expired
 * (expired, daysLeft, removeOn: couponState_, Code.js); Expires comes back as yyyy-MM-dd
 * when it can be read. A coupon past its grace week is left out, as the nightly purge
 * would have deleted it. Used coupons (Coupons.js) are left out too, unless withUsed=1 (the
 * full Coupons screen): then they come with used, usedOn and saved, and savedThisYear totals them.
 */
function webGetCoupons_(e) {
  var withUsed = String(((e && e.parameter) || {}).withUsed || '') === '1';
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.COUPONS);
  if (!sheet || sheet.getLastRow() < 2) return { ok: true, coupons: [] };
  var rows = sheet.getDataRange().getValues();
  var hdrs = rows[0];
  var tz   = Session.getScriptTimeZone(), today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'), keep = couponKeepDays_();
  var col  = hdrs.indexOf('Expires');
  var coupons = [], savedThisYear = 0;
  rows.slice(1).filter(function(r) { return r[0]; }).forEach(function(r) {
    var used = String(r[10]).trim() === 'Used';
    var usedOn = used ? couponIso_(r[CPN_USED_COL_ - 1], tz) : '';
    var saved = used && r[CPN_SAVED_COL_ - 1] !== '' && r[CPN_SAVED_COL_ - 1] != null && !isNaN(Number(r[CPN_SAVED_COL_ - 1])) ? Number(r[CPN_SAVED_COL_ - 1]) : null;
    if (used && usedOn.slice(0, 4) === today.slice(0, 4) && saved) savedThisYear += saved;
    if (used && !withUsed) return;
    var st = couponState_(couponIso_(col === -1 ? '' : r[col], tz), today, keep);
    if (st.gone && !used) return;
    var obj = {};
    hdrs.forEach(function(h, i) {
      obj[h] = r[i] instanceof Date
        ? Utilities.formatDate(r[i], tz, 'yyyy-MM-dd')
        : r[i];
    });
    if (st.iso) obj.Expires = st.iso;
    obj.expired = st.expired; obj.daysLeft = st.daysLeft; obj.removeOn = st.removeOn;
    if (used) { obj.used = true; obj.usedOn = usedOn; obj.saved = saved; obj.expired = false; }
    obj.percent = cpnIsPercent_(obj.Discount);
    coupons.push(obj);
  });
  return { ok: true, today: today, keepDays: keep, coupons: coupons, savedThisYear: Math.round(savedThisYear * 100) / 100 };
}

/**
 * POST save_coupon — appends a new coupon row or overwrites if body.id matches.
 * Body: { action, id?, store, offer, discount, minSpend, offerCode, customerCode,
 *         expires, channel, addressedTo }
 */
function webSaveCoupon_(body) {
  var b     = body || {};
  var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  var sheet = ss.getSheetByName(TABS.COUPONS);
  if (!sheet) return { ok: false, error: 'Coupons sheet not found' };
  var tz    = Session.getScriptTimeZone();
  var id    = (b.id || '').toString().trim();
  var row   = [
    id || ('coup_' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('_') : '')),
    (b.store       || '').toString().trim(),
    (b.offer       || '').toString().trim(),
    (b.discount    || '').toString().trim(),
    b.minSpend !== undefined && b.minSpend !== '' ? parseFloat(b.minSpend) : '',
    (b.offerCode   || '').toString().trim(),
    (b.customerCode|| '').toString().trim(),
    (b.expires     || '').toString().trim(),
    (b.channel     || '').toString().trim(),
    (b.addressedTo || '').toString().trim(),
    'Active',
    Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd')
  ];
  // If id given, try to overwrite existing row
  if (id && sheet.getLastRow() >= 2) {
    var existing = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
    for (var i = 0; i < existing.length; i++) {
      if (String(existing[i][0]).trim() === id) {
        sheet.getRange(i + 2, 1, 1, COUPON_HEADERS.length).setValues([row]);
        return { ok: true, id: id };
      }
    }
  }
  sheet.appendRow(row);
  return { ok: true, id: row[0] };
}

/**
 * GET delete_coupon?id=… — permanently deletes a coupon row.
 */
function webDeleteCoupon_(e) {
  var id = ((e.parameter || {}).id || '').trim();
  if (!id) return { ok: false, error: 'id required' };
  var sheet = SpreadsheetApp.openById(CONFIG.SHEET_ID).getSheetByName(TABS.COUPONS);
  if (!sheet || sheet.getLastRow() < 2) return { ok: false, error: 'Coupon not found' };
  var data = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  for (var i = data.length - 1; i >= 0; i--) {
    if (String(data[i][0]).trim() === id) {
      sheet.deleteRow(i + 2);
      return { ok: true };
    }
  }
  return { ok: false, error: 'Coupon not found: ' + id };
}

/**
 * GET mark_coupon_used?id=…&saved=… — keeps the coupon as Used, with today and what it saved
 * (Coupons.js). It drops out of every list but the full screen's Used fold and its total.
 */
function webMarkCouponUsed_(e) {
  return webMarkCouponUsedKeep_(e);
}

// ─── MAIL/PACKAGE COUNTER (Issue #175) ────────────────────────────────────────

/**
 * Returns current mail/package counter state from Script Properties.
 */
function webGetMailCounter_() {
  try {
    var c = getMailCounter_();
    return { ok: true, pieces: c.pieces, packages: c.packages,
             lastScan: c.lastScan, lastScanRun: c.lastScanRun, lastReset: c.lastReset };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/**
 * Resets mail and package counters to 0.
 */
function webResetMailCounter_() {
  try {
    resetMailCounter_();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// ─── NEIGHBORHOOD WATCH — FLYERS (Issue #179) ─────────────────────────────────

/**
 * POST extract_flyer — Claude Vision → structured flyer fields.
 * Body: { imageBase64, imageMimeType? }
 * Delegated to NeighborhoodWatcher.js webExtractFlyer_().
 */
// (handler is defined in NeighborhoodWatcher.js as webExtractFlyer_)

/**
 * POST save_flyer — appends a flyer row to NEIGHBORHOOD_FLYERS.
 * Body: { title, type, date, time, location, description, recurring, tags, notes? }
 */
function webSaveFlyer_(body) {
  try {
    var b  = body || {};
    var ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);
    var sh = ss.getSheetByName(TABS.NEIGHBORHOOD_FLYERS);
    if (!sh) return { ok: false, error: 'NEIGHBORHOOD_FLYERS sheet not found' };
    var tz  = Session.getScriptTimeZone();
    var id  = 'fly_' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('_') : '');
    var tags = b.tags;
    if (Array.isArray(tags)) tags = tags.join(', ');
    sh.appendRow([
      id,
      (b.title       || '').toString().trim(),
      (b.type        || 'Event').toString().trim(),
      (b.date        || '').toString().trim(),
      (b.time        || '').toString().trim(),
      (b.location    || '').toString().trim(),
      (b.description || '').toString().trim(),
      String(b.recurring === true || b.recurring === 'true'),
      (tags          || '').toString().trim(),
      '',   // Status — blank initially
      Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'),
      (b.notes       || '').toString().trim()
    ]);
    // Which neighborhood it's from (#273); blank = where you live.
    var ngF = (b.neighborhood || '').toString().trim();
    if (ngF) { nbEnsureCols_(sh); sh.getRange(sh.getLastRow(), NB_NG_COL_).setValue(ngF.slice(0, 40)); }
    // The flyer's thumbnail (Neighborhood.js), kept in its row.
    if (b.photo) {
      if (!nbPhotoOk_(b.photo)) return { ok: true, id: id, warning: 'The photo was too big to keep; the flyer is saved without it.' };
      nbEnsureCols_(sh);
      sh.getRange(sh.getLastRow(), NB_PHOTO_COL_).setValue(String(b.photo));
    }
    return { ok: true, id: id };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/**
 * GET get_flyers — returns all rows from NEIGHBORHOOD_FLYERS sorted by Date desc.
 */
function webGetFlyers_() {
  try {
    var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
    var sheet = ss.getSheetByName(TABS.NEIGHBORHOOD_FLYERS);
    if (!sheet || sheet.getLastRow() < 2) return { ok: true, flyers: [] };
    var rows = sheet.getDataRange().getValues();
    var hdrs = rows[0];
    var tzF  = Session.getScriptTimeZone();
    // Every row keeps its sheet row (a blank ID row in between must not shift the numbers), and a
    // Date cell comes back as yyyy-MM-dd: an ISO timestamp made "2026-11-21T00:00…+T00:00:00" unreadable.
    var flyers = rows.slice(1).map(function(r, idx) { return { r: r, row: idx + 2 }; }).filter(function(x) { return x.r[0]; }).map(function(x) {
      var obj = { _row: x.row };
      hdrs.forEach(function(h, i) { obj[h] = h === 'Date' ? nbYmd_(x.r[i], tzF) : x.r[i] instanceof Date ? x.r[i].toISOString() : x.r[i]; });
      return obj;
    });
    // Sort: upcoming + recurring first, past last
    var today = new Date(); today.setHours(0, 0, 0, 0);
    flyers.sort(function(a, b) {
      var da = a.Date ? new Date(a.Date + 'T00:00:00') : null;
      var db = b.Date ? new Date(b.Date + 'T00:00:00') : null;
      var ra = String(a.Recurring) === 'true';
      var rb = String(b.Recurring) === 'true';
      // Recurring events always float to top
      if (ra && !rb) return -1;
      if (!ra && rb) return 1;
      // No date → bottom
      if (!da && !db) return 0;
      if (!da) return 1;
      if (!db) return -1;
      return da - db;
    });
    return { ok: true, flyers: flyers };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/**
 * GET delete_flyer?row=N — deletes flyer row by sheet row number.
 */
function webDeleteFlyer_(e) {
  try {
    var row = parseInt((e.parameter || {}).row, 10);
    if (!row || row < 2) return { ok: false, error: 'row param required (integer ≥ 2)' };
    var sheet = SpreadsheetApp.openById(CONFIG.SHEET_ID).getSheetByName(TABS.NEIGHBORHOOD_FLYERS);
    if (!sheet) return { ok: false, error: 'Sheet not found' };
    sheet.deleteRow(row);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/**
 * GET update_flyer_status?row=N&status=Going — updates the Status cell.
 * Status values: Going | Interested | Not Going | Done | (blank to clear)
 */
function webUpdateFlyerStatus_(e) {
  try {
    var row    = parseInt((e.parameter || {}).row, 10);
    var status = ((e.parameter || {}).status || '').toString().trim();
    if (!row || row < 2) return { ok: false, error: 'row param required' };
    var sheet = SpreadsheetApp.openById(CONFIG.SHEET_ID).getSheetByName(TABS.NEIGHBORHOOD_FLYERS);
    if (!sheet) return { ok: false, error: 'Sheet not found' };
    // Status is column 10 (index 9, 1-based = 10)
    if (row > sheet.getLastRow()) return { ok: false, error: 'That flyer is gone; reload' };
    var hdrs   = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    var colIdx = hdrs.indexOf('Status');
    if (colIdx < 0) colIdx = 9; // fallback: column J
    sheet.getRange(row, colIdx + 1).setValue(status);
    // Going puts it on Joint Chaos; anything else takes VERA's event off (Neighborhood.js).
    var cal = { calendar: 'none' };
    try { cal = nbSyncRsvp_(sheet, row, status); } catch (calErr) { cal = { calendar: 'none', error: 'The answer is saved, but the calendar couldn’t be changed: ' + calErr.message }; }
    return { ok: true, status: status, calendar: cal.calendar, warning: cal.error || '' };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/**
 * GET flyer_to_calendar?title=...&date=YYYY-MM-DD&time=HH:MM&location=...&description=...
 * Creates a Google Calendar event from flyer details.
 */
function webFlyerToCalendar_(e) {
  try {
    var p    = e.parameter || {};
    var title    = (p.title    || 'Neighborhood Event').toString().trim();
    var dateStr  = (p.date     || '').toString().trim();   // YYYY-MM-DD
    var timeStr  = (p.time     || '').toString().trim();   // HH:MM or ''
    var location = (p.location || '').toString().trim();
    var desc     = (p.description || '').toString().trim();
    if (!dateStr) return { ok: false, error: 'date param required (YYYY-MM-DD)' };
    var cal = veraSharedCal_();   // Joint Chaos, so you both see it; says so when it's missing
    var fo = { cal: cal, title: title, location: location, description: desc };
    if (timeStr) {
      fo.start = new Date(dateStr + 'T' + timeStr + ':00');
      fo.end   = new Date(fo.start.getTime() + 2 * 3600 * 1000); // 2-hour default
    } else fo.day = new Date(dateStr + 'T12:00:00');
    var vTitle = veraCreateEvent_('flyers', fo).title;   // #309
    return { ok: true, calendar: cal.getName(), title: vTitle, message: 'Added to ' + cal.getName() + ': ' + vTitle + ', ' + dateStr + (timeStr ? ' ' + timeStr : '') };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// ─── NEIGHBORHOOD WATCH — HOA MONITOR (Issue #179) ────────────────────────────

/**
 * GET get_hoa_config — returns the configured HOA URL.
 */
function webGetHoaConfig_() {
  try {
    var url = veraSetting_(NEIGHBORHOOD_HOA_URL_KEY);
    return { ok: true, url: url };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/**
 * GET set_hoa_config?url=... — saves the HOA URL to Config (neighborhood_hoa_url).
 */
function webSetHoaConfig_(e) {
  try {
    var url = ((e.parameter || {}).url || '').toString().trim();
    if (url && !/^https?:\/\/[^\s"'<>]+$/i.test(url)) return { ok: false, error: 'That isn’t a web link (it should start with https://).' };
    if (!veraSetSetting_(NEIGHBORHOOD_HOA_URL_KEY, url)) return { ok: false, error: 'Config sheet not found' };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/**
 * GET get_hoa_scans — returns the last 20 HOA scan log rows.
 */
function webGetHoaScans_() {
  try {
    var ss    = SpreadsheetApp.openById(CONFIG.SHEET_ID);
    var sheet = ss.getSheetByName(TABS.NEIGHBORHOOD_HOA_SCANS);
    if (!sheet || sheet.getLastRow() < 2) return { ok: true, scans: [] };
    var rows = sheet.getDataRange().getValues();
    var hdrs = rows[0];
    var scans = rows.slice(1).filter(function(r) { return r[0]; }).map(function(r) {
      var obj = {};
      hdrs.forEach(function(h, i) { obj[h] = r[i] instanceof Date ? r[i].toISOString() : r[i]; });
      return obj;
    }).reverse().slice(0, 20); // newest first, max 20
    return { ok: true, scans: scans };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/**
 * GET run_hoa_scan — manually triggers the HOA website scanner.
 * Returns { ok, itemsFound, flagsWritten } after scan completes.
 */
function webRunHoaScan_(e) {
  try {
    // Run the scanner synchronously (GAS execution limit applies): one neighborhood when ng is given (#273).
    var ng = ((e && e.parameter) || {}).ng;
    var r = scanHoaWebsite_(ng ? String(ng) : undefined) || {};
    return { ok: true, itemsFound: r.items || 0, flagsWritten: r.flags || 0 };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// ============================================================
// Trip Gift List (Issue #187)
// ============================================================

/**
 * GET ?action=past_trips — trips that have ended, most recent first:
 * { trips: [{ key, label, startDate, endDate }] }.
 *
 * The gift picker only listed upcoming trips (issue #219), so gifts bought on a
 * trip could not be recorded once it was over. Three sources, because no one
 * of them has every trip: the Trips registry (only since it existed), the
 * Itinerary sheet's own trips, and any trip that already has gifts. Each is
 * folded onto the trip's current key, so a renamed trip appears once.
 */
function webListPastTrips_() {
  var tz = Session.getScriptTimeZone();
  var today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var iso = function(v) {
    var d = (v instanceof Date && !isNaN(v.getTime())) ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : String(v || '').trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '';
  };
  var byKey = {};
  var add = function(rawKey, start, end) {
    var key = tripKeyForWrite_(rawKey);
    if (!key || key.indexOf('|') === -1) return;
    var t = byKey[key];
    if (!t) t = byKey[key] = { key: key, label: key.split('|').slice(1).join('|'), startDate: start || '', endDate: end || '' };
    if (start && (!t.startDate || start < t.startDate)) t.startDate = start;
    if (end && (!t.endDate || end > t.endDate)) t.endDate = end;
  };

  try {
    (readTripRegistry_().rows || []).forEach(function(r) {
      if (r.status !== 'active' || !r.startDate || !r.label) return;
      add(r.startDate + '|' + r.label, r.startDate, r.endDate || r.startDate);
    });
  } catch (e) { Logger.log('webListPastTrips_: registry — ' + e.message); }

  var ss = getSpreadsheet();
  var itin = ss.getSheetByName(TABS.ITINERARY);
  if (itin && itin.getLastRow() >= 2) {
    itin.getRange(2, 1, itin.getLastRow() - 1, ITINERARY_HEADERS.length).getValues().forEach(function(r) {
      var k = String(r[1] || '').trim(), d = iso(r[4]);
      if (k && d) add(k, d, d);
    });
  }
  var gifts = ss.getSheetByName(TABS.TRIP_GIFTS);
  if (gifts && gifts.getLastRow() >= 2) {
    gifts.getRange(2, 2, gifts.getLastRow() - 1, 1).getValues().forEach(function(r) {
      var k = String(r[0] || '').trim(), d = iso(k.split('|')[0]);
      if (k && d) add(k, d, '');
    });
  }

  var trips = Object.keys(byKey).map(function(k) { return byKey[k]; }).filter(function(t) {
    return t.startDate && (t.endDate || t.startDate) < today;
  }).sort(function(a, b) { return a.startDate < b.startDate ? 1 : a.startDate > b.startDate ? -1 : 0; });
  return { ok: true, today: today, trips: trips.slice(0, 40) };
}

// ---- Notification Map (Issue #188) -----------------------------------------
function webGetNotificationMap_() {
  var config = getConfigValues();
  var notifications = NOTIF_REGISTRY.map(function(n) {
    var enabledVal = config['notif_' + n.key + '_enabled'];
    var enabled = enabledVal === undefined || String(enabledVal).toUpperCase() !== 'FALSE';
    var channelOverride = config['notif_' + n.key + '_channel'];
    return {
      key: n.key, label: n.label, emoji: n.emoji, category: n.category,
      channel: channelOverride || n.channel, description: n.description,
      enabled: enabled, locked: n.locked, fixedChannel: !!n.fixedChannel,
      whileAway: notifWhileAway_(n.key),   // Away mode (#246): send | hold | due
      delivery: notifDeliveryFrom_(n.key, config), kind: notifKind_(n.key),   // Where, and what it is (Notify.js, #250)
      offBy: (function() { try { var fk = typeof featureOffForNotif_ === 'function' ? featureOffForNotif_(n.key, config) : ''; var f = fk && featureByKey_(fk); return f ? f.n : ''; } catch (e) { return ''; } })()   // its feature is off (#254)
    };
  });
  return { ok: true, notifications: notifications };
}

/** GET set_notif_while_away?key=…&value=send|hold|due — what a notification does while you're away (#246). */
function webSetNotifWhileAway_(e) {
  var p = (e && e.parameter) || {};
  var key = String(p.key || '').trim(), value = String(p.value || '').trim().toLowerCase();
  if (!key) return { ok: false, error: 'key required' };
  if (AWAY_POLICIES_.indexOf(value) === -1) return { ok: false, error: 'value must be send, hold or due' };
  var entry = NOTIF_REGISTRY.find(function(r) { return r.key === key; });
  if (!entry) return { ok: false, error: 'unknown key' };
  if (entry.locked) return { ok: false, error: 'locked' };
  setConfigRow_('notif_' + key + '_while_away', value);
  return { ok: true, key: key, whileAway: value };
}

/** GET away_status → Away mode, and what it has held (Home banner, #246). */
function webAwayStatus_() {
  try { return Object.assign({ ok: true }, awaySummary_()); }
  catch (err) { return { ok: false, error: err.message }; }
}

/** POST away_set { on, until, trip } — the manual switch (#246). */
function webAwaySet_(body) {
  var b = body || {};
  var on = b.on === true || b.on === 'true';
  var until = String(b.until || '').trim();
  if (on && until && !/^\d{4}-\d{2}-\d{2}$/.test(until)) return { ok: false, error: 'until must be YYYY-MM-DD' };
  if (on && until && until < awayToday_()) return { ok: false, error: 'that date has already passed' };
  awaySet_(on, until, b.trip);
  return Object.assign({ ok: true }, awaySummary_());
}

/** GET set_notif_delivery?key=…&value=slack|email|off — where a kind goes (#250). Check-ins are Slack or off; reads email or off. */
function webSetNotifDelivery_(e) {
  var p = (e && e.parameter) || {};
  var key = String(p.key || '').trim(), value = String(p.value || '').trim().toLowerCase();
  var entry = NOTIF_REGISTRY.find(function(r) { return r.key === key; });
  if (!entry) return { ok: false, error: 'unknown key' };
  if (entry.locked || entry.fixedChannel) return { ok: false, error: 'locked' };
  var kind = notifKind_(key);
  var allowed = kind === 'checkin' ? ['slack', 'off'] : kind === 'read' ? ['email', 'off'] : ['slack', 'email', 'off'];
  if (allowed.indexOf(value) === -1) return { ok: false, error: 'value must be ' + allowed.join(', ') };
  setConfigRow_('notif_' + key + '_delivery', value);
  // The old on/off switch can't keep a kind off once you've chosen where it goes.
  setConfigRow_('notif_' + key + '_enabled', value === 'off' ? 'FALSE' : 'TRUE');
  return { ok: true, key: key, delivery: value };
}

function webSetNotifEnabled_(e) {
  var p = e.parameter || {};
  var key = (p.key || '').trim();
  var enabled = p.enabled;
  if (!key) return { ok: false, error: 'key required' };
  var entry = NOTIF_REGISTRY.find(function(r) { return r.key === key; });
  if (!entry) return { ok: false, error: 'unknown key' };
  if (entry.locked) return { ok: false, error: 'locked' };
  var sheet = getSpreadsheet().getSheetByName(TABS.CONFIG);
  if (!sheet) return { ok: false, error: 'Config sheet not found' };
  var configKey = 'notif_' + key + '_enabled';
  var value = (enabled === 'true' || enabled === true) ? 'TRUE' : 'FALSE';
  setConfigRow_(configKey, value);   // locked, Settings.js (#242)
  return { ok: true };
}

function webSetNotifChannel_(e) {
  var p = e.parameter || {};
  var key = (p.key || '').trim();
  var channel = (p.channel || '').trim();
  // The four VERA channels, email (the old way), or any other Slack channel by name (#250).
  channel = channel.replace(/^#/, '').toLowerCase();
  if (!key) return { ok: false, error: 'key required' };
  if (channel !== 'email' && !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(channel)) return { ok: false, error: 'invalid channel' };
  var entry = NOTIF_REGISTRY.find(function(r) { return r.key === key; });
  if (!entry) return { ok: false, error: 'unknown key' };
  if (entry.locked) return { ok: false, error: 'locked' };
  // A fixed-channel entry's destination is inherent to what it does — a watchdog
  // flag cannot be delivered to Slack — so only its ON/OFF toggle is settable.
  if (entry.fixedChannel) return { ok: false, error: 'channel is fixed for this notification' };
  var sheet = getSpreadsheet().getSheetByName(TABS.CONFIG);
  if (!sheet) return { ok: false, error: 'Config sheet not found' };
  var configKey = 'notif_' + key + '_channel';
  setConfigRow_(configKey, channel);   // locked, Settings.js (#242)
  return { ok: true };
}

// ---- Config Editor (Issue #189) -------------------------------------------

function webGetConfigRows_() {
  var sheet = getSpreadsheet().getSheetByName(TABS.CONFIG);
  if (!sheet) return { ok: false, error: 'Config sheet not found' };
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return { ok: true, rows: [] };
  var data = sheet.getRange(2, 1, lastRow - 1, 2).getValues();
  var rows = [];
  data.forEach(function(row) {
    var key = String(row[0] || '').trim();
    if (key) rows.push({ key: key, value: String(row[1] !== undefined ? row[1] : '') });
  });
  return { ok: true, rows: rows };
}

function webSetConfigValue_(e) {
  var p = e.parameter || {};
  var key   = (p.key   || '').trim();
  var value = (p.value !== undefined ? p.value : '');
  if (!key) return { ok: false, error: 'key required' };
  var sheet = getSpreadsheet().getSheetByName(TABS.CONFIG);
  if (!sheet) return { ok: false, error: 'Config sheet not found' };
  var lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    var data = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < data.length; i++) {
      if (String(data[i][0]).trim() === key) {
        sheet.getRange(i + 2, 2).setValue(value);
        _configCache_ = null;
        invalidatePTOConfigRows_();
        return { ok: true };
      }
    }
  }
  sheet.appendRow([key, value]);
  _configCache_ = null;
  invalidatePTOConfigRows_();
  return { ok: true };
}

// ============================================================
// ADDRESS BOOK — handlers (see AddressBook.js for the storage model)
// ============================================================
//
// THE WRITES ARE POST, NOT GET, AND THAT IS THE POINT.
//
// makeUrl in all three dashboards drops falsy values instead of sending them, so a
// blank never arrives and reads as "leave this field alone". That is why un-checking
// Autopay silently did nothing, and why update_card_perk needed the lastUsedSet and
// autopaySet presence flags (1a317f3). An address book is nearly all OPTIONAL free
// text — Address Line 2, Notes, an unticked Send Card — so under GET almost every
// field would need a flag of its own.
//
// A JSON body carries "" faithfully. These handlers therefore take `body` straight
// from doPost, the way save_coupon already does, and clearing a field just works.

/** GET action=address_book — everything the tab renders, in one call. */
function webGetAddressBook_() {
  var book = getAddressBookSheet_();
  if (!book.configured) {
    return { ok: true, configured: false, households: [], people: [] };
  }
  if (!book.ok) {
    return { ok: false, configured: true, error: book.error, households: [], people: [] };
  }

  ensureAddressBookTabs_(book.ss);
  var hhSheet = book.ss.getSheetByName(ADDRESS_BOOK_HOUSEHOLDS_);
  var pSheet  = book.ss.getSheetByName(ADDRESS_BOOK_PEOPLE_);

  var households = readAddressBookTab_(hhSheet, HOUSEHOLD_HEADERS).map(function(r) {
    return {
      id:               r['ID'],
      household:        r['Household'],
      address1:         r['Address Line 1'],
      address2:         r['Address Line 2'],
      city:             r['City'],
      state:            r['State'],
      postalCode:       r['Postal Code'],
      country:          r['Country'],
      relationship:     r['Relationship'],
      addressConfirmed: r['Address Confirmed'],
      notes:            r['Notes'],
    };
  });

  var people = readAddressBookTab_(pSheet, CONTACT_HEADERS).map(function(r) {
    return {
      id:          r['ID'],
      householdId: r['Household ID'],
      name:        r['Name'],
      email:       r['Email'],
      phone:       r['Phone'],
      memberType:  r['Member Type'],
      notes:       r['Notes'],
    };
  });

  var mSheet = book.ss.getSheetByName(ADDRESS_BOOK_MAILINGS_);
  var mailings = readAddressBookTab_(mSheet, MAILING_HEADERS).map(function(r) {
    return {
      id:          r['ID'],
      householdId: r['Household ID'],
      event:       r['Event'],
      sent:        r['Sent'],
      notes:       r['Notes'],
      written:     r['Written'],
    };
  });

  // The event vocabulary, most recently used first. There is no list to maintain
  // anywhere: what you have on the list IS the set of events, so naming a new one and
  // adding one household puts it in the dropdown from then on.
  //
  // A PLANNED ROW SORTS FIRST. Sorting on the raw value puts a blank Sent last, which
  // is backwards: an event with nothing sent yet is the one being worked on right now,
  // and it would have arrived at the bottom of the dropdown under everything finished
  // years ago.
  var key = function(m) { return String(m.sent || '').trim() || '9999-12-31'; };
  var seen = {};
  mailings.slice().sort(function(a, b) {
    return key(b).localeCompare(key(a));
  }).forEach(function(m) {
    var e = String(m.event || '').trim();
    if (e && !seen[e.toLowerCase()]) seen[e.toLowerCase()] = e;
  });
  var events = Object.keys(seen).map(function(k) { return seen[k]; });

  // Card runs: receive-by per event, and how far each household's card goes (post-by days).
  var runs = [], cardDays = null;
  try {
    var rSheet = book.ss.getSheetByName(ADDRESS_BOOK_RUNS_);
    runs = readAddressBookTab_(rSheet, CARD_RUN_HEADERS).map(function(r) {
      return { id: r['ID'], event: r['Event'], receiveBy: String(r['Receive By'] || '').slice(0, 10), notes: r['Notes'] };
    });
  } catch (eR) {}
  // A run started with nobody on it yet has no mailings, so name it from Card Runs too
  // (first: it is the one just begun).
  var fresh = runs.map(function(r) { return String(r.event || '').trim(); }).filter(function(e) { return e && !seen[e.toLowerCase()]; });
  if (fresh.length) events = fresh.concat(events);
  try { cardDays = abCardDays_(getConfigValues() || {}, households); } catch (eC) {}
  // Favorites (★ in People) and each person's next dates, so both dashboards can show them
  // without asking for Important Dates separately. Neither can fail the book.
  var favorites = [], dates = [];
  try { favorites = abFavorites_(); } catch (eF) {}
  try {
    dates = (webGetImportantDates_().dates || []).filter(function(d) { return String(d.Person || '').trim() && d.nextDate; })
      .map(function(d) { return { Person: String(d.Person), Label: String(d.Label || ''), nextDate: d.nextDate, daysUntil: d.daysUntil }; });
  } catch (eD) {}
  return { ok: true, configured: true, households: households, people: people,
           mailings: mailings, events: events, favorites: favorites, dates: dates,
           runs: runs, cardDays: cardDays };
}

/**
 * The delivery days a card run counts back from its receive-by date: by distance from your
 * home state (read from Config home_address), with the two longer numbers from Config
 * (card_days_domestic, card_days_international), each household's zone, and the federal
 * holidays (mail isn't delivered on them) for this year and next.
 */
function abCardDays_(cfg, households) {
  var num = function(k, d) { var n = parseInt(String(cfg[k] == null ? '' : cfg[k]).trim(), 10); return isFinite(n) && n > 0 ? n : d; };
  var home = abHomeState_(cfg['home_address']);
  var zones = {};
  (households || []).forEach(function(h) { zones[h.id] = abPostZone_(home, h); });
  var y = Number(Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy')), hol = [];
  if (typeof ptsFederalHolidays_ === 'function') [y - 1, y, y + 1].forEach(function(yy) { hol = hol.concat(Object.keys(ptsFederalHolidays_(yy))); });
  return { homeState: home, same: CARD_DAYS_.same, near: CARD_DAYS_.near, domestic: num('card_days_domestic', CARD_DAYS_.domestic),
           international: num('card_days_international', CARD_DAYS_.international), december: CARD_DAYS_.december, zones: zones, holidays: hol.sort() };
}

/**
 * POST mailing_written { householdId, event, written } — the card is written (date), or not
 * any more (''). Works on the household's not-yet-sent row for the event, adding one if the
 * household wasn't on the run yet.
 */
function webMailingWritten_(body) {
  var b = body || {}, event = String(b.event || '').trim(), householdId = String(b.householdId || '').trim();
  if (!event || !householdId) throw new Error('A household and an event are required');
  var written = String(b.written == null ? '' : b.written).trim();
  if (written && !/^\d{4}-\d{2}-\d{2}$/.test(written)) throw new Error('Written must be a date (yyyy-MM-dd) or blank');
  var ss = addressBookForWrite_(), sheet = ss.getSheetByName(ADDRESS_BOOK_MAILINGS_);
  var id = findMailing_(sheet, householdId, event, '');
  if (!id) id = webSaveMailing_({ householdId: householdId, event: event, planned: true }).id;
  writeAddressBookRow_(sheet, findAddressBookRow_(sheet, id), { 'Written': written });
  return { ok: true, id: id, written: written };
}

/** POST card_run_save { event, receiveBy, notes } — one row per run in Card Runs, by event name. */
function webCardRunSave_(body) {
  var b = body || {}, event = String(b.event || '').trim();
  if (!event) throw new Error('An event is required');
  var rb = String(b.receiveBy == null ? '' : b.receiveBy).trim();
  if (rb && !/^\d{4}-\d{2}-\d{2}$/.test(rb)) throw new Error('Receive by must be a date (yyyy-MM-dd) or blank');
  var ss = addressBookForWrite_(), sheet = ss.getSheetByName(ADDRESS_BOOK_RUNS_);
  var rows = readAddressBookTab_(sheet, CARD_RUN_HEADERS), hit = rows.filter(function(r) { return String(r['Event']).trim().toLowerCase() === event.toLowerCase(); })[0];
  var fields = { 'Receive By': rb };   // the run keeps the name it was first saved under
  if (b.notes != null) fields['Notes'] = String(b.notes).trim();
  if (hit) { writeAddressBookRow_(sheet, findAddressBookRow_(sheet, hit['ID']), fields); return { ok: true, id: hit['ID'], action: 'updated' }; }
  fields['ID'] = newAddressBookId_('R');
  fields['Event'] = event;
  appendAddressBookRow_(sheet, CARD_RUN_HEADERS, fields);
  return { ok: true, id: fields['ID'], action: 'created' };
}

/**
 * POST card_run_start { event, receiveBy, from } — a new run in one go: its Card Runs row,
 * and a planned row for each household it starts with. from: '' (nobody yet),
 * 'favorites' (the ★ households) or 'run:<event>' (everyone on that run).
 */
function webCardRunStart_(body) {
  var b = body || {}, event = String(b.event || '').trim(), from = String(b.from || '').trim();
  if (!event) throw new Error('Name the card run');
  var ss = addressBookForWrite_(), mSheet = ss.getSheetByName(ADDRESS_BOOK_MAILINGS_);
  var mail = readAddressBookTab_(mSheet, MAILING_HEADERS);
  var low = event.toLowerCase(), already = {};
  mail.forEach(function(m) { if (String(m['Event']).trim().toLowerCase() === low) already[m['Household ID']] = true; });
  webCardRunSave_({ event: event, receiveBy: b.receiveBy || '' });
  var ids = [];
  if (from === 'favorites') ids = abFavorites_();
  else if (from.indexOf('run:') === 0) {
    var src = from.slice(4).trim().toLowerCase(), seen = {};
    mail.forEach(function(m) { var h = m['Household ID']; if (String(m['Event']).trim().toLowerCase() === src && h && !seen[h]) { seen[h] = true; ids.push(h); } });
  }
  var hh = {}; readAddressBookTab_(ss.getSheetByName(ADDRESS_BOOK_HOUSEHOLDS_), HOUSEHOLD_HEADERS).forEach(function(h) { hh[h['ID']] = true; });
  var rows = ids.filter(function(id) { return hh[id] && !already[id]; }).map(function(id) {
    return { 'ID': newAddressBookId_('M'), 'Household ID': id, 'Event': event, 'Sent': '', 'Notes': '' };
  });
  appendAddressBookRows_(mSheet, MAILING_HEADERS, rows);
  return { ok: true, event: event, added: rows.length };
}

// The export: the Import tab's layout (one row per person, household repeated), so it can be
// pasted back in, plus the household's confirmed date, ★ and its card history.
var AB_EXPORT_HEADERS_ = ['Household', 'Name', 'Member Type', 'Email', 'Phone', 'Address Line 1', 'Address Line 2',
  'City', 'State', 'Postal Code', 'Country', 'Relationship', 'Household Notes', 'Person Notes', 'Address Confirmed', 'Favorite', 'Cards'];

/** Pure: the book → rows of AB_EXPORT_HEADERS_ (a household with nobody listed gets one row). */
function abExportRows_(households, people, mailings, favorites) {
  var favs = {}; (favorites || []).forEach(function(f) { favs[String(f)] = true; });
  var rows = [];
  (households || []).forEach(function(h) {
    var cards = (mailings || []).filter(function(m) { return m.householdId === h.id; }).map(function(m) {
      return m.event + ': ' + (String(m.sent || '').trim() ? 'sent ' + m.sent : String(m.written || '').trim() ? 'written ' + m.written : 'planned');
    }).join('; ');
    var base = [h.household, '', '', '', '', h.address1, h.address2, h.city, h.state, h.postalCode, h.country, h.relationship, h.notes, '', h.addressConfirmed, favs[String(h.id)] ? 'Yes' : '', cards];
    var mem = (people || []).filter(function(p) { return p.householdId === h.id; });
    if (!mem.length) { rows.push(base); return; }
    mem.forEach(function(p) { var r = base.slice(); r[1] = p.name; r[2] = p.memberType; r[3] = p.email; r[4] = p.phone; r[13] = p.notes; rows.push(r); });
  });
  return rows;
}

/** Pure: rows → CSV text (RFC 4180 quoting; a leading = + - @ is prefixed with ' so a sheet won't run it). */
function abCsv_(headers, rows) {
  var cell = function(v) { var t = String(v == null ? '' : v); if (/^[=+\-@]/.test(t)) t = "'" + t; return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  return [headers].concat(rows).map(function(r) { return r.map(cell).join(','); }).join('\r\n');
}

/** GET address_export → { ok, csv, filename, households, people }. */
function webAddressExport_() {
  var d = webGetAddressBook_();
  if (!d.configured) return { ok: false, error: 'No address book is connected.' };
  var rows = abExportRows_(d.households, d.people, d.mailings, d.favorites);
  var day = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return { ok: true, csv: abCsv_(AB_EXPORT_HEADERS_, rows), filename: 'address-book-' + day + '.csv', households: d.households.length, people: d.people.length, rows: rows.length };
}

/** The household ids marked ★ in People (VERA State, shared by everyone who uses the book). */
function abFavorites_() {
  var raw = veraStateGet_('ADDRESS').AB_FAVS || '[]', out = [];
  try { out = JSON.parse(raw); } catch (e) { out = []; }
  return Array.isArray(out) ? out.map(String) : [];
}

/** Pure: favorites after marking or unmarking one id (no duplicates, order kept). */
function abFavToggle_(list, id, on) {
  var out = (list || []).map(String).filter(function(x) { return x && x !== String(id); });
  if (on) out.unshift(String(id));
  return out.slice(0, 200);
}

/** POST address_fav { id, on } → { ok, favorites }. */
function webAddressFav_(body) {
  var b = body || {}, id = String(b.id || '').trim();
  if (!id) throw new Error('id is required');
  var on = b.on === true || String(b.on) === 'true';
  var next = abFavToggle_(abFavorites_(), id, on);
  veraStateSet_('ADDRESS', { AB_FAVS: JSON.stringify(next) });
  return { ok: true, favorites: next };
}

/** Opens the book for a write, or throws with a message the dashboard can show. */
function addressBookForWrite_() {
  var book = getAddressBookSheet_();
  if (!book.configured) {
    throw new Error('No address book is configured. Set ADDRESS_BOOK_SHEET_ID in ' +
                    'Apps Script → Project Settings → Script Properties to your sheet’s id.');
  }
  if (!book.ok) throw new Error('Cannot open the address book: ' + book.error);
  ensureAddressBookTabs_(book.ss);
  return book.ss;
}

/**
 * POST save_household — inserts when `id` is absent, updates in place when it is.
 *
 * One function for both, so the two paths cannot drift apart. That is the same
 * reasoning behind resolveCardPerkRow_: the bug it fixed was two writers disagreeing
 * about which column they stamped.
 */
function webSaveHousehold_(body) {
  var b     = body || {};
  var name  = String(b.household || '').trim();
  if (!name) throw new Error('A household name is required — it is what goes on the envelope.');

  var ss    = addressBookForWrite_();
  var sheet = ss.getSheetByName(ADDRESS_BOOK_HOUSEHOLDS_);

  // Every field is written on every save, including the empty ones. The body is
  // JSON, so '' arrives as '' and clearing a note really clears it.
  var fields = {
    'Household':        name,
    'Address Line 1':   String(b.address1     || '').trim(),
    'Address Line 2':   String(b.address2     || '').trim(),
    'City':             String(b.city         || '').trim(),
    'State':            String(b.state        || '').trim(),
    'Postal Code':      String(b.postalCode   || '').trim(),
    'Country':          String(b.country      || '').trim(),
    'Relationship':     String(b.relationship || '').trim(),
    'Notes':            String(b.notes        || '').trim(),
  };
  // Set by confirm_address, never clobbered by an ordinary edit — otherwise fixing a
  // typo in a postcode would wipe what you know about when the address was checked.
  //
  // 'Send Card' and 'Last Card Sent' are deliberately absent. A sheet that still has
  // those columns keeps them exactly as they are: writeAddressBookRow_ only touches
  // the headers named here, so retiring them disturbs nothing.
  if (b.addressConfirmed !== undefined) fields['Address Confirmed'] = String(b.addressConfirmed || '').trim();

  var id = String(b.id || '').trim();
  if (id) {
    var rowNum = findAddressBookRow_(sheet, id);
    if (!rowNum) throw new Error('Household not found: ' + id);
    writeAddressBookRow_(sheet, rowNum, fields);
    return { ok: true, id: id, action: 'updated' };
  }

  id = newAddressBookId_('HH');
  fields['ID'] = id;
  appendAddressBookRow_(sheet, HOUSEHOLD_HEADERS, fields);
  return { ok: true, id: id, action: 'created' };
}

/**
 * POST delete_household — removes the household AND its members.
 *
 * Cascades deliberately. A person row pointing at a household id that no longer
 * exists is worse than the deletion: it renders nowhere, so it cannot be found and
 * fixed, and it comes back as a dangling reference the next time anything joins the
 * two tabs. The dashboard names the member count in its confirm prompt.
 */
function webDeleteHousehold_(body) {
  var id = String((body || {}).id || '').trim();
  if (!id) throw new Error('id is required');

  var ss      = addressBookForWrite_();
  var hhSheet = ss.getSheetByName(ADDRESS_BOOK_HOUSEHOLDS_);
  var pSheet  = ss.getSheetByName(ADDRESS_BOOK_PEOPLE_);
  var mSheet  = ss.getSheetByName(ADDRESS_BOOK_MAILINGS_);

  var rowNum = findAddressBookRow_(hhSheet, id);
  if (!rowNum) throw new Error('Household not found: ' + id);

  var removedMembers = deleteAddressBookRowsFor_(pSheet, 'Household ID', id);

  // The orphan rule covers mailings too: a row pointing at a household that no longer
  // exists renders nowhere, so it can never be found and fixed.
  var removedMailings = deleteAddressBookRowsFor_(mSheet, 'Household ID', id);

  hhSheet.deleteRow(rowNum);
  return { ok: true, action: 'deleted', membersRemoved: removedMembers,
           mailingsRemoved: removedMailings };
}

/** POST save_contact — insert without `id`, update in place with one. */
function webSaveContact_(body) {
  var b    = body || {};
  var name = String(b.name || '').trim();
  if (!name) throw new Error('A name is required');
  var householdId = String(b.householdId || '').trim();
  if (!householdId) throw new Error('A contact must belong to a household');

  var ss      = addressBookForWrite_();
  var hhSheet = ss.getSheetByName(ADDRESS_BOOK_HOUSEHOLDS_);
  if (!findAddressBookRow_(hhSheet, householdId)) {
    throw new Error('Household not found: ' + householdId);
  }
  var sheet = ss.getSheetByName(ADDRESS_BOOK_PEOPLE_);

  var fields = {
    'Household ID': householdId,
    'Name':         name,
    'Email':        String(b.email      || '').trim(),
    'Phone':        String(b.phone      || '').trim(),
    'Member Type':  String(b.memberType || '').trim(),
    'Notes':        String(b.notes      || '').trim(),
  };

  var id = String(b.id || '').trim();
  if (id) {
    var rowNum = findAddressBookRow_(sheet, id);
    if (!rowNum) throw new Error('Contact not found: ' + id);
    writeAddressBookRow_(sheet, rowNum, fields);
    return { ok: true, id: id, action: 'updated' };
  }

  id = newAddressBookId_('P');
  fields['ID'] = id;
  appendAddressBookRow_(sheet, CONTACT_HEADERS, fields);
  return { ok: true, id: id, action: 'created' };
}

/** POST delete_contact — one person; the household and its siblings are untouched. */
function webDeleteContact_(body) {
  var id = String((body || {}).id || '').trim();
  if (!id) throw new Error('id is required');
  var ss     = addressBookForWrite_();
  var sheet  = ss.getSheetByName(ADDRESS_BOOK_PEOPLE_);
  var rowNum = findAddressBookRow_(sheet, id);
  if (!rowNum) throw new Error('Contact not found: ' + id);
  sheet.deleteRow(rowNum);
  return { ok: true, action: 'deleted' };
}


/**
 * POST save_mailing — records something that went out.
 *
 * Insert without an id, update in place with one, like the other two writers, so the
 * paths cannot drift apart.
 *
 * IDEMPOTENT ON household + event + date. The dashboard logs a mailing by ticking a
 * box, and a double click or a retried request must not leave two identical rows that
 * would then both have to be deleted by hand. Two mailings of the same event on
 * DIFFERENT dates are two real rows — that is the history this tab exists for.
 */
function webSaveMailing_(body) {
  var b     = body || {};
  var event = String(b.event || '').trim();
  if (!event) throw new Error('An event is required \u2014 for example "Christmas card"');
  var householdId = String(b.householdId || '').trim();
  if (!householdId) throw new Error('A mailing must belong to a household');

  var ss      = addressBookForWrite_();
  var hhSheet = ss.getSheetByName(ADDRESS_BOOK_HOUSEHOLDS_);
  if (!findAddressBookRow_(hhSheet, householdId)) {
    throw new Error('Household not found: ' + householdId);
  }
  var sheet = ss.getSheetByName(ADDRESS_BOOK_MAILINGS_);

  // PLANNED IS A PRESENCE FLAG, not an empty 'sent'. `b.sent || today` turns '' into
  // today's date, so without a separate flag "on the list, not sent yet" could not be
  // expressed at all — the same trap that made un-checking Autopay a silent no-op.
  var planned = String(b.planned || '') === 'true' || b.planned === true;
  var tz      = Session.getScriptTimeZone();
  var sent    = planned
    ? ''
    : String(b.sent || Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd')).trim();

  var fields = {
    'Household ID': householdId,
    'Event':        event,
    'Sent':         sent,
    'Notes':        String(b.notes || '').trim(),
  };

  var id = String(b.id || '').trim();
  if (id) {
    var rowNum = findAddressBookRow_(sheet, id);
    if (!rowNum) throw new Error('Mailing not found: ' + id);
    // Undo: this row goes back to planned. If the household ALREADY has a planned row
    // for this event, reverting would leave two identical ones and the next tick
    // would pick an arbitrary one, so drop this row instead of twinning it.
    if (planned) {
      var twin = findMailing_(sheet, householdId, event, '');
      if (twin && twin !== id) {
        sheet.deleteRow(rowNum);          // rowNum is already in hand
        return { ok: true, id: twin, action: 'merged' };
      }
    }
    writeAddressBookRow_(sheet, rowNum, fields);
    return { ok: true, id: id, action: 'updated' };
  }

  // Marking a household sent takes over its planned row rather than adding a second.
  // Otherwise a planned ghost sits beside the sent row for the same card, carrying
  // the same event name, and nothing downstream can tell them apart.
  if (!planned) {
    var pending = findMailing_(sheet, householdId, event, '');
    if (pending) {
      writeAddressBookRow_(sheet, findAddressBookRow_(sheet, pending), { 'Sent': sent });
      return { ok: true, id: pending, action: 'sent' };
    }
  }

  // Idempotent for free: findMailing_ compares the trimmed cell against the wanted
  // value, so '' matches a blank Sent and adding the same household twice is a no-op.
  var dup = findMailing_(sheet, householdId, event, sent);
  if (dup) return { ok: true, id: dup, action: 'unchanged', alreadyLogged: true };

  id = newAddressBookId_('M');
  fields['ID'] = id;
  appendAddressBookRow_(sheet, MAILING_HEADERS, fields);
  return { ok: true, id: id, action: planned ? 'planned' : 'created' };
}

/** The id of a mailing matching household + event + date, or '' . Event match is
 *  case-insensitive, because the event is free text someone types. */
function findMailing_(sheet, householdId, event, sent) {
  var rows = readAddressBookTab_(sheet, MAILING_HEADERS);
  var want = String(event || '').trim().toLowerCase();
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i]['Household ID'] || '').trim() !== householdId) continue;
    if (String(rows[i]['Event'] || '').trim().toLowerCase() !== want) continue;
    if (String(rows[i]['Sent'] || '').trim() !== String(sent || '').trim()) continue;
    return rows[i]['ID'];
  }
  return '';
}

/** POST delete_mailing — un-ticks one. The household and its other mailings stay. */
function webDeleteMailing_(body) {
  var id = String((body || {}).id || '').trim();
  if (!id) throw new Error('id is required');
  var ss     = addressBookForWrite_();
  var sheet  = ss.getSheetByName(ADDRESS_BOOK_MAILINGS_);
  var rowNum = findAddressBookRow_(sheet, id);
  if (!rowNum) throw new Error('Mailing not found: ' + id);
  sheet.deleteRow(rowNum);
  return { ok: true, action: 'deleted' };
}

/**
 * POST confirm_address — "I checked, this address is still right."
 *
 * The real failure of a card list is not a missing address, it is a confidently
 * wrong one. This is the only thing that can tell those apart later.
 */
function webConfirmAddress_(body) {
  var b  = body || {};
  var id = String(b.id || '').trim();
  if (!id) throw new Error('id is required');

  var ss     = addressBookForWrite_();
  var sheet  = ss.getSheetByName(ADDRESS_BOOK_HOUSEHOLDS_);
  var rowNum = findAddressBookRow_(sheet, id);
  if (!rowNum) throw new Error('Household not found: ' + id);

  var tz   = Session.getScriptTimeZone();
  var when = String(b.date || Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd')).trim();
  writeAddressBookRow_(sheet, rowNum, { 'Address Confirmed': when });
  return { ok: true, id: id, confirmed: when };
}

// ============================================================
// ADDRESS BOOK — bulk import
// ============================================================
//
// The Import tab is a paste target: one row per person, the household repeated. This
// reads it, groups rows into households by the 'Household' column, and creates or
// updates the address book from them.
//
// ONE FUNCTION DRIVES BOTH THE PREVIEW AND THE COMMIT. A preview that is a separate
// implementation is a preview that can be wrong, and being wrong is the only way a
// preview can hurt you — you read it, believe it, and press the button.

/** Trimmed string for a field, '' when absent. */
/**
 * PASS 0 — splits a pasted one-liner into the ordinary columns, IN THE TAB ITSELF.
 *
 * Previously the parse happened invisibly on the way to Households: the Status cell
 * said what it had read, but a misread could only be corrected by editing the
 * one-liner and previewing again, and by then the row was already in. Writing the
 * parts into the Import tab's own columns makes the split reviewable and correctable
 * cell by cell, and then the rest of the import sees an ordinary typed row — the
 * parse stops being a special case anywhere downstream.
 *
 * 'A typed column wins' is no longer a rule that needs writing down: a non-blank cell
 * is simply never overwritten.
 *
 * THE ONE-LINER IS CONSUMED. A non-blank 'Full Address' therefore always means "not
 * split yet", which is the whole mental model — paste again and it splits again. The
 * original text is not lost on the spot: it goes into that row's Status cell, which
 * is where you check the split. It does not survive the NEXT run's Status, so a
 * comparison is something to do when you preview, not next week.
 *
 * Runs on the preview too, because reviewing before importing is the point. The
 * preview's guarantee is unchanged where it matters: nothing reaches Households,
 * People or Mailings.
 *
 * @param {Sheet} sheet    the Import tab
 * @param {Object} cols    name -> 1-based column, from addressBookCols_
 * @param {Array} raw      rows from row 2 down; MUTATED so pass 1 sees the split
 * @returns {Object} { split, failed } — the original one-liner per row index, for
 *                   the Status column; `failed` is the rows it declined to split
 */
function splitImportAddresses_(sheet, cols, raw) {
  var fullCol = cols['Full Address'];
  var splitFrom = [], failed = [];
  // The column was removed by hand, or this is a tab that predates it.
  if (!fullCol) return { split: splitFrom, failed: failed };

  var cell    = function(r, c) { return c ? importCell_({ v: r[c - 1] }, 'v') : ''; };
  var changed = {};

  raw.forEach(function(r, i) {
    var whole = cell(r, fullCol);
    if (!whole) return;
    var parsed = parseFullAddress_(whole);

    // DECLINED. parseFullAddress_ returns nothing when it could not identify a city,
    // state, postcode or country — it no longer drops the whole line into Address
    // Line 1, which produced a row that LOOKED filled in and only showed up as wrong
    // when somebody went to print an envelope. The one-liner is KEPT here, because a
    // row has to show what could not be read, and 'cleared means split' stays true:
    // nothing was split.
    if (!Object.keys(parsed).length) { failed[i] = whole; return; }

    // THE PASTED LINE IS AUTHORITATIVE: it replaces all six parts, including the ones
    // it did not fill. This used to skip any cell that already had something in it —
    // "never overwrite a typed cell" — but the pre-pass WROTE those cells itself on an
    // earlier preview and cannot tell its own stale output from something typed by
    // hand. With the one-liner cleared on success, that left no way at all to correct
    // a bad split: Address Line 2 kept 'Maryland 21087 United States' for good.
    //
    // A corrected cell is still safe, and that is the distinction that makes this
    // sound: a successful split CLEARS the one-liner, so a row being corrected no
    // longer has one. Only a row holding a freshly pasted line is replaced.
    IMPORT_ADDRESS_PARTS_.forEach(function(part) {
      var c = cols[part];
      if (!c) return;
      r[c - 1]   = parsed[part] || '';
      changed[c] = true;
    });
    r[fullCol - 1]  = '';
    changed[fullCol] = true;
    splitFrom[i]    = whole;
  });

  // ONE WRITE PER COLUMN THAT CHANGED, never one per row: an import is hundreds of
  // rows and every setValues is its own round trip. Writing the column back from
  // `raw` means untouched rows are rewritten with the value they already had, which
  // is a no-op for values and would flatten a formula — fair for a staging tab VERA
  // owns, and only ever in the address columns.
  Object.keys(changed).forEach(function(c) {
    var col   = Number(c);
    var block = raw.map(function(r) { return [r[col - 1]]; });
    sheet.getRange(2, col, block.length, 1).setValues(block);
  });
  return { split: splitFrom, failed: failed };
}

function importCell_(row, name) {
  return String(row[name] === undefined || row[name] === null ? '' : row[name]).trim();
}

/**
 * Reads the Import tab and either reports what it would do (dryRun) or does it.
 *
 * @param {boolean} dryRun
 * @returns {Object} { ok, rows, households: {created, updated}, people: {created, skipped}, messages }
 */
function addressBookImport_(dryRun) {
  var ss      = addressBookForWrite_();
  var impSheet = ss.getSheetByName(ADDRESS_BOOK_IMPORT_);
  var hhSheet  = ss.getSheetByName(ADDRESS_BOOK_HOUSEHOLDS_);
  var pSheet   = ss.getSheetByName(ADDRESS_BOOK_PEOPLE_);

  if (!impSheet || impSheet.getLastRow() < 2) {
    return { ok: true, dryRun: !!dryRun, rows: 0, households: { created: 0, updated: 0 },
             people: { created: 0, skipped: 0 }, messages: ['The Import tab is empty.'] };
  }

  var impCols = addressBookCols_(impSheet);
  var width   = Math.max(impSheet.getLastColumn(), 1);
  var raw     = impSheet.getRange(2, 1, impSheet.getLastRow() - 1, width).getValues();

  // Pass 0: any pasted one-liner becomes ordinary columns before anything else looks
  // at the rows, so everything below reads a typed row and the parse is not a special
  // case in the grouping, the precedence or the writes.
  var split     = splitImportAddresses_(impSheet, impCols, raw);
  var splitFrom = split.split, splitFailed = split.failed;

  // Existing state, read ONCE rather than per row.
  var households = readAddressBookTab_(hhSheet, HOUSEHOLD_HEADERS);
  var people     = readAddressBookTab_(pSheet,  CONTACT_HEADERS);
  var hhByName   = {};
  households.forEach(function(h) { hhByName[h['Household'].toLowerCase()] = h; });
  var peopleKey  = {};
  people.forEach(function(p) {
    peopleKey[p['Household ID'] + '|' + p['Name'].toLowerCase()] = true;
  });

  var HOUSEHOLD_FIELDS = {
    'Address Line 1': 'Address Line 1', 'Address Line 2': 'Address Line 2',
    'City': 'City', 'State': 'State', 'Postal Code': 'Postal Code',
    'Country': 'Country', 'Relationship': 'Relationship',
    'Household Notes': 'Notes',
  };
  // ---- pass 1: group the rows into households ----
  var groups = {}, order = [], status = [];
  raw.forEach(function(r, i) {
    var row = {};
    Object.keys(impCols).forEach(function(name) { row[name] = r[impCols[name] - 1]; });

    var name = importCell_(row, 'Name');
    var hh   = importCell_(row, 'Household');
    // A person with no household of their own is a household of one. Entirely blank
    // rows are spacers, not errors — a pasted block usually has a few.
    if (!hh && name) hh = name;

    // A PASTED ADDRESS WITH NOBODY NAMED takes its name from the address, so the row
    // imports and can be renamed, rather than hitting the spacer guard below and
    // disappearing without a word — which is what a column of addresses with a
    // missed name used to do, with an empty Status cell and no trace anywhere.
    var autoNamed = false;
    if (!hh) {
      var label = [importCell_(row, 'Address Line 1'), importCell_(row, 'City')]
        .filter(function(v) { return v; }).join(', ')
        || [importCell_(row, 'Postal Code'), importCell_(row, 'Country')]
             .filter(function(v) { return v; }).join(', ');
      if (label) { hh = label; autoNamed = true; }
    }

    if (!hh && !name) { status[i] = ''; return; }

    var key = hh.toLowerCase();
    if (!groups[key]) {
      groups[key] = { label: hh, fields: {}, members: [], rows: [],
                      autoNamed: autoNamed, addrs: {} };
      order.push(key);
    }
    var g = groups[key];
    g.rows.push(i);
    if (autoNamed) {
      g.autoNamed = true;
      // Households group by NAME, so naming one after its street means two different
      // addresses on the same street and city land in the same group and
      // first-non-blank-wins quietly drops the second one's details. Rare — two flats
      // in one building — but a silently lost address is the thing to avoid, so the
      // distinct addresses are counted and reported rather than designed away.
      g.addrs[IMPORT_ADDRESS_PARTS_.map(function(k) { return importCell_(row, k); })
                .join('|').toLowerCase()] = true;
    }
    // First non-blank wins, so the address can be filled on just the first row of a
    // family rather than repeated down every one of them.
    Object.keys(HOUSEHOLD_FIELDS).forEach(function(src) {
      var v = importCell_(row, src);
      if (v && !g.fields[HOUSEHOLD_FIELDS[src]]) g.fields[HOUSEHOLD_FIELDS[src]] = v;
    });

    // A ROW THAT GIVES A STREET LINE IS STATING THE WHOLE ADDRESS, so its six parts
    // are kept exactly as they stand — the empty ones too. They are what lets an
    // import CLEAR a stale value rather than only ever filling a gap.
    //
    // Keyed on the street line rather than on "this came from a pasted one-liner",
    // which was the obvious reading and is wrong: the preview consumes the one-liner,
    // so by the time Import runs there is no paste to detect and the two disagreed —
    // the preview promised "Address Line 2 (cleared)" and the import quietly did
    // nothing. Preview and Import are the same function over the same row, so the
    // rule has to read the row.
    if (!g.statesAddress && importCell_(row, 'Address Line 1')) {
      g.statesAddress = true;
      g.addr          = {};
      IMPORT_ADDRESS_PARTS_.forEach(function(part) { g.addr[part] = importCell_(row, part); });
    }

    if (name) {
      g.members.push({ rowIndex: i, name: name,
                       memberType: importCell_(row, 'Member Type'),
                       email: importCell_(row, 'Email'),
                       phone: importCell_(row, 'Phone'),
                       notes: importCell_(row, 'Person Notes') });
    }
  });

  // ---- pass 2: decide, and (unless dry) write ----
  var newHouseholds = [], newPeople = [];
  var hhCreated = 0, hhUpdated = 0, pCreated = 0, pSkipped = 0;
  var messages = [];

  order.forEach(function(key) {
    var g        = groups[key];
    var existing = hhByName[key];
    var hhId, verb, changed = [];

    if (existing) {
      hhId = existing['ID'];
      // NON-BLANK WINS, BLANK LEAVES ALONE, for a row typed field by field. "The
      // Import tab is the fresher copy" is what was asked for; "a half-filled row
      // wipes a good address" is not, and the two are the same code if you are not
      // careful.
      var want = {};
      Object.keys(g.fields).forEach(function(target) {
        if (g.fields[target]) want[target] = g.fields[target];
      });
      // EXCEPT where the row gives a street line, and so states the whole address.
      // There an empty part means "there is no second line", not "leave whatever was
      // there" — and without it an address corrected by re-pasting can never shed a
      // wrong Address Line 2. A row that gives no street is only filling in fields,
      // and keeps the protection above.
      if (g.statesAddress) {
        IMPORT_ADDRESS_PARTS_.forEach(function(part) { want[part] = g.addr[part] || ''; });
      }
      Object.keys(want).forEach(function(target) {
        if (want[target] !== String(existing[target] === undefined ? '' : existing[target]).trim()) {
          changed.push(target + (want[target] ? '' : ' (cleared)'));
        }
      });
      if (changed.length) {
        hhUpdated++;
        verb = 'updates ' + changed.join(', ');
        if (!dryRun) {
          var rowNum = findAddressBookRow_(hhSheet, hhId);
          var patch  = {};
          changed.forEach(function(t) { var k = t.replace(' (cleared)', ''); patch[k] = want[k]; });
          writeAddressBookRow_(hhSheet, rowNum, patch);
        }
      } else {
        verb = 'household already matches';
      }
    } else {
      hhId = newAddressBookId_('HH');
      hhCreated++;
      verb = 'new household';
      var fields = { 'ID': hhId, 'Household': g.label };
      Object.keys(g.fields).forEach(function(t) { fields[t] = g.fields[t]; });
      newHouseholds.push(fields);
    }

    var added = 0;
    g.members.forEach(function(m) {
      var pk = hhId + '|' + m.name.toLowerCase();
      if (peopleKey[pk]) {
        pSkipped++;
        status[m.rowIndex] = (dryRun ? 'Already present: ' : 'Already present: ') + m.name;
        return;
      }
      peopleKey[pk] = true;
      pCreated++; added++;
      newPeople.push({ 'ID': newAddressBookId_('P'), 'Household ID': hhId, 'Name': m.name,
                       'Email': m.email, 'Phone': m.phone,
                       'Member Type': m.memberType || 'Adult', 'Notes': m.notes });
      status[m.rowIndex] = (dryRun ? 'Will add: ' : 'Added: ') + m.name + ' — ' + verb;
    });

    // Household-only rows (an address with nobody named) still deserve an answer.
    g.rows.forEach(function(ri) {
      if (status[ri]) return;
      status[ri] = (dryRun ? 'Will ' : '') + verb + (added ? '' : ', no new people');
    });

    // A household named after its own address is the name that would go on an
    // envelope, so every row of it says so until it is renamed.
    if (g.autoNamed) {
      var collided = Object.keys(g.addrs).length > 1;
      g.rows.forEach(function(ri) {
        status[ri] += ' · named after the address, rename it';
        if (collided) {
          status[ri] += ' · ⚠ ' + Object.keys(g.addrs).length + ' DIFFERENT addresses ' +
            'were all named "' + g.label + '", so only the first one’s details were ' +
            'kept — rename them apart and import again';
        }
      });
    }
  });

  if (!dryRun) {
    appendAddressBookRows_(hhSheet, HOUSEHOLD_HEADERS, newHouseholds);
    appendAddressBookRows_(pSheet,  CONTACT_HEADERS,   newPeople);
  }

  // The Status column in ONE write, not one per row.
  var statusCol = impCols['Status'];
  if (statusCol) {
    var block = [];
    for (var i = 0; i < raw.length; i++) {
      // The one-liner that was consumed rides along on whatever the row was going to
      // say anyway. It is the only remaining copy of what was pasted, so it is here
      // to check the split against — which is the reason the split is reviewable at
      // all, and the reason clearing the cell is safe to do.
      var line = status[i] || '';
      if (splitFrom[i]) {
        line += (line ? ' · ' : '') + 'split from "' + splitFrom[i] + '"';
      }
      // A line it could not read is the one thing worth saying even on a row that
      // otherwise had nothing to report, so it is appended last and unconditionally.
      if (splitFailed[i]) {
        line += (line ? ' · ' : '') + '\u26a0 could not read "' + splitFailed[i] +
          '" \u2014 fill the address columns in by hand';
      }
      block.push([line]);
    }
    impSheet.getRange(2, statusCol, block.length, 1).setValues(block);
  } else {
    messages.push('No Status column on the Import tab, so there is nowhere to report per-row.');
  }

  messages.push((dryRun ? 'Preview: ' : 'Imported: ') +
    hhCreated + ' new household' + (hhCreated === 1 ? '' : 's') + ', ' +
    hhUpdated + ' updated, ' +
    pCreated + ' ' + (pCreated === 1 ? 'person' : 'people') + ', ' +
    pSkipped + ' already present.');
  if (dryRun) messages.push('Nothing has been written. Check the Status column, then press Import.');

  return { ok: true, dryRun: !!dryRun, rows: raw.length,
           households: { created: hhCreated, updated: hhUpdated },
           people: { created: pCreated, skipped: pSkipped },
           messages: messages };
}

/** POST preview_address_import — says what it would do, writes nothing but Status. */
function webPreviewAddressImport_() { return addressBookImport_(true); }

/** POST run_address_import — does it. */
function webRunAddressImport_() { return addressBookImport_(false); }

// ---- Repairing duplicate ids ------------------------------------------------
//
// newAddressBookId_ used to be Date.now() plus three random digits, which in the
// import's loop is a thousand possible ids per millisecond: 68 households collide
// 88.7% of the time. The generator is fixed, but rows already written keep their
// duplicates, and a duplicate id is not cosmetic — see newAddressBookId_ for the
// list, of which "deleting one household silently deletes the other's people" is
// the one that loses data.
//
// NOTHING IS DELETED AND NOTHING IS GUESSED. Ids are re-issued, children are
// re-linked from the Import tab BY NAME, and anything that cannot be established
// that way is reported and left exactly as it is.

/** Raw rows plus the header map, keeping row positions so ids can be rewritten. */
function repairRead_(sheet) {
  if (!sheet || sheet.getLastRow() < 2) return { cols: {}, rows: [] };
  return {
    cols: addressBookCols_(sheet),
    rows: sheet.getRange(2, 1, sheet.getLastRow() - 1,
                         Math.max(sheet.getLastColumn(), 1)).getValues(),
  };
}

function repairCell_(row, cols, name) {
  var c = cols[name];
  if (!c) return '';
  return String(row[c - 1] === null || row[c - 1] === undefined ? '' : row[c - 1]).trim();
}

/** One setValues per column touched, never one per row. */
function repairWriteColumn_(sheet, col, rows) {
  if (!col || !rows.length) return;
  sheet.getRange(2, col, rows.length, 1).setValues(rows.map(function(r) { return [r[col - 1]]; }));
}

/**
 * Gives every duplicated id a fresh one and re-links what pointed at it.
 *
 * @param {boolean} dryRun  true to report without writing
 */
function repairAddressBookIds_(dryRun) {
  var ss       = addressBookForWrite_();
  var hhSheet  = ss.getSheetByName(ADDRESS_BOOK_HOUSEHOLDS_);
  var pSheet   = ss.getSheetByName(ADDRESS_BOOK_PEOPLE_);
  var mSheet   = ss.getSheetByName(ADDRESS_BOOK_MAILINGS_);
  var impSheet = ss.getSheetByName(ADDRESS_BOOK_IMPORT_);
  var rSheet   = ss.getSheetByName(ADDRESS_BOOK_RUNS_);

  var hh  = repairRead_(hhSheet);
  var rr  = repairRead_(rSheet);
  var pp  = repairRead_(pSheet);
  var mm  = repairRead_(mSheet);
  var imp = repairRead_(impSheet);

  var messages = [], flagged = [];
  var hhFixed = 0, pFixed = 0, mFixed = 0, pRelinked = 0;

  // ---- 1. households: the first row of a colliding set keeps its id ----
  //
  // Keeping one means half as many children to re-link, and the retained household
  // is where anything unattributable stays — which is also why it has to be the
  // first row, the one a human reading the tab would call the original.
  var groups = {};                      // old id -> [{ rowIdx, name, id }]
  hh.rows.forEach(function(r, i) {
    var id = repairCell_(r, hh.cols, 'ID');
    if (!id) return;
    (groups[id] = groups[id] || []).push({ rowIdx: i, name: repairCell_(r, hh.cols, 'Household'), id: id });
  });

  var damaged = {};                     // old id -> [{ name, id }] AFTER re-issue
  Object.keys(groups).forEach(function(oldId) {
    var set = groups[oldId];
    if (set.length < 2) return;
    set.forEach(function(entry, n) {
      if (n === 0) return;              // the first keeps it
      entry.id = newAddressBookId_('HH');
      hh.rows[entry.rowIdx][hh.cols['ID'] - 1] = entry.id;
      hhFixed++;
    });
    damaged[oldId] = set;
  });

  // ---- 2. the Import tab says who lives where ----
  var livesAt = {};                     // person name (lower) -> { household name: true }
  imp.rows.forEach(function(r) {
    var name = repairCell_(r, imp.cols, 'Name');
    var home = repairCell_(r, imp.cols, 'Household') || name;
    if (!name || !home) return;
    (livesAt[name.toLowerCase()] = livesAt[name.toLowerCase()] || {})[home.toLowerCase()] = true;
  });

  // ---- 3. people: re-link the ones whose household id was duplicated ----
  pp.rows.forEach(function(r) {
    var oldId = repairCell_(r, pp.cols, 'Household ID');
    var set   = damaged[oldId];
    if (!set) return;
    var name  = repairCell_(r, pp.cols, 'Name');
    var homes = livesAt[name.toLowerCase()] || {};
    var hits  = set.filter(function(e) { return homes[e.name.toLowerCase()]; });
    if (hits.length !== 1) {
      flagged.push(name
        ? (hits.length ? '"' + name + '" is in the Import tab under more than one of the '
                       : '"' + name + '" is not in the Import tab, so which of the ')
          + set.length + ' households sharing that id they belong to cannot be established'
        : 'a person row with no name could not be re-linked');
      return;                           // left exactly as it was, on the retained household
    }
    if (hits[0].id === oldId) return;   // already on the right one
    r[pp.cols['Household ID'] - 1] = hits[0].id;
    pRelinked++;
  });

  // ---- 4. duplicate person and mailing ids: no children, so always safe ----
  var rFixed = 0;
  [[pp, pSheet, 'people'], [mm, mSheet, 'mailings'], [rr, rSheet, 'runs']].forEach(function(pair) {
    var tab = pair[0];
    var seen = {};
    tab.rows.forEach(function(r) {
      var id = repairCell_(r, tab.cols, 'ID');
      if (!id) return;
      if (!seen[id]) { seen[id] = true; return; }
      r[tab.cols['ID'] - 1] = newAddressBookId_(pair[2] === 'people' ? 'P' : pair[2] === 'runs' ? 'R' : 'M');
      if (pair[2] === 'people') pFixed++; else if (pair[2] === 'runs') rFixed++; else mFixed++;
    });
  });

  // ---- 5. mailings pointing at a duplicated household ----
  //
  // A mailing carries no name, so there is nothing to match on. It stays with the
  // retained household and is reported, rather than attached to a guess.
  var mStranded = 0;
  mm.rows.forEach(function(r) {
    if (damaged[repairCell_(r, mm.cols, 'Household ID')]) mStranded++;
  });
  if (mStranded) {
    flagged.push(mStranded + ' mailing' + (mStranded === 1 ? '' : 's') +
      ' pointed at a shared id and stayed with the first household of its set — ' +
      're-tick them if they belonged to the other one');
  }

  if (!dryRun) {
    repairWriteColumn_(hhSheet, hh.cols['ID'], hh.rows);
    repairWriteColumn_(pSheet,  pp.cols['ID'], pp.rows);
    repairWriteColumn_(pSheet,  pp.cols['Household ID'], pp.rows);
    repairWriteColumn_(mSheet,  mm.cols['ID'], mm.rows);
    if (rFixed) repairWriteColumn_(rSheet, rr.cols['ID'], rr.rows);
  }

  var clean = !hhFixed && !pFixed && !mFixed && !rFixed && !pRelinked && !flagged.length;
  messages.push(clean
    ? 'Nothing to repair — every id in the address book is unique.'
    : (dryRun ? 'Would repair: ' : 'Repaired: ') +
      hhFixed + ' household id' + (hhFixed === 1 ? '' : 's') + ' re-issued, ' +
      pRelinked + ' ' + (pRelinked === 1 ? 'person' : 'people') + ' re-linked, ' +
      pFixed + ' person and ' + mFixed + ' mailing id' + (mFixed === 1 ? '' : 's') +
      ' re-issued' + (rFixed ? ', ' + rFixed + ' card run id' + (rFixed === 1 ? '' : 's') + ' re-issued' : '') + '.');
  flagged.forEach(function(f) { messages.push('⚠ ' + f); });
  if (dryRun && !clean) messages.push('Nothing has been written. Press Repair to apply it.');

  return { ok: true, dryRun: !!dryRun, clean: clean,
           households: hhFixed, peopleRelinked: pRelinked,
           peopleIds: pFixed, mailingIds: mFixed, runIds: rFixed,
           flagged: flagged, messages: messages };
}

/** POST preview_address_repair — says what it would do, writes nothing. */
function webPreviewAddressRepair_() { return repairAddressBookIds_(true); }

/** POST run_address_repair — the same function, for real. */
function webRunAddressRepair_() { return repairAddressBookIds_(false); }

/**
 * The one-off backlog sweep for perk reminder events, previewed first.
 *
 * The nightly pass only looks back PERK_EVENT_PURGE_LOOKBACK_DAYS_, so anything older
 * than that — September and before, which accumulated while nothing could delete them
 * at all — needs one deeper pass. A wider window, run by hand.
 *
 * Preview and run are the same function with a flag, deliberately, exactly as the
 * address book repair is: a preview that can disagree with the thing it previews is
 * worse than no preview. And this deletes from a calendar Victoria also reads, so
 * seeing the list first is the point.
 */
function webPreviewPerkEventPurge_() {
  return purgePastPerkReminderEvents_(PERK_EVENT_PURGE_BACKLOG_DAYS_, true);
}

/** POST run_perk_event_purge — the same call, for real. */
function webRunPerkEventPurge_() {
  return purgePastPerkReminderEvents_(PERK_EVENT_PURGE_BACKLOG_DAYS_, false);
}

/**
 * GET home_nightly — when the nightly run last finished (all its parts), and the step it
 * stopped in if it didn't (the full Home's System health tile). Read only; never a value
 * but these two. → { ok, at: ISO or '', stoppedAt: step name or '' }
 * stoppedAt is also set while a run is still going (the breadcrumb is cleared on success),
 * so the tile can read "stopped during …" for the few minutes the nightly run takes.
 */
function webHomeNightly_() {
  try {
    var props = PropertiesService.getScriptProperties();
    var crumb = String(props.getProperty(NIGHTLY_STEP_PROP_) || '');
    return { ok: true, at: String(props.getProperty('LAST_NIGHTLY_RUN') || ''), stoppedAt: crumb ? crumb.split('|')[0] : '' };
  } catch (e) {
    return { ok: false, error: 'Couldn’t read the nightly run: ' + e.message };
  }
}
