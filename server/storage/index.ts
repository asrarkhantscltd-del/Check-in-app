import type { IStorage } from "./types";
import { alertSubscriptionsStore } from "./alertSubscriptions";
import { remindersStore } from "./reminders";
import { privacyStore } from "./privacy";
import { notificationPreferencesStore } from "./notificationPreferences";
import { helplinesStore } from "./helplines";
import { connectionsStore } from "./connections";
import { checkinsStore } from "./checkins";
import { caresStore } from "./cares";
import { pendingInvitesStore } from "./pendingInvites";
import { organisationsStore } from "./organisations";
import { usersStore } from "./users";
import { feedStore } from "./feed";
import { communitiesStore } from "./communities";
import { legacySubscriptionsStore } from "./legacySubscriptions";
import { billingSubscriptionsV2Store } from "./billingSubscriptionsV2";
import { smsUsageStore } from "./smsUsage";
import { pendingRegistrationsStore } from "./pendingRegistrations";
import { smsLoggingStore } from "./smsLogging";
import { activityEventsStore } from "./activityEvents";
import { notificationRulesStore } from "./notificationRules";
import { notificationEventsStore } from "./notificationEvents";
import { notificationDeliveriesStore } from "./notificationDeliveries";
import { scheduledJobsStore } from "./scheduledJobs";
import { inAppNotificationsStore } from "./inAppNotifications";
import { revenuecatEventsStore } from "./revenuecatEvents";
import { familyActionsStore } from "./familyActions";
import { sponsorshipStore } from "./sponsorship";
import { billingEventsStore } from "./billingEvents";
import { discountCodesStore } from "./discountCodes";
import { systemSettingsStore } from "./systemSettings";
import { messageTemplatesStore } from "./messageTemplates";
import { adminDataClearingStore } from "./adminDataClearing";
import { runStartupBootstrap } from "./bootstrap";

export type { IStorage };
export { normalizeMobile, toE164 } from "../lib/phone";

// Composes the single `storage` singleton every other server file imports, from
// every feature area's group store. Each group is an object-literal of methods
// (not a class) so a cross-group call like `this.getUser(...)` inside
// communitiesStore resolves correctly: every method here is reached by calling
// `storage.someMethod()`, and in plain JS a method call's `this` is whatever
// object it was called on — which is always this fully composed `storage`
// object, never a partial one. (This codebase used to route everything through
// a `DatabaseStorage` class + a legacy-instance wrapper to get the same
// guarantee; once every group had its own file that machinery was no longer
// doing anything a plain spread doesn't already do, so it was removed.)
export const storage: IStorage = {
  ...usersStore,
  ...feedStore,
  ...communitiesStore,
  ...alertSubscriptionsStore,
  ...legacySubscriptionsStore,
  ...remindersStore,
  ...pendingInvitesStore,
  ...privacyStore,
  ...smsUsageStore,
  ...notificationPreferencesStore,
  ...helplinesStore,
  ...connectionsStore,
  ...checkinsStore,
  ...caresStore,
  ...organisationsStore,
  ...smsLoggingStore,
  ...activityEventsStore,
  ...notificationRulesStore,
  ...notificationEventsStore,
  ...notificationDeliveriesStore,
  ...scheduledJobsStore,
  ...inAppNotificationsStore,
  ...pendingRegistrationsStore,
  ...billingSubscriptionsV2Store,
  ...revenuecatEventsStore,
  ...familyActionsStore,
  ...sponsorshipStore,
  ...billingEventsStore,
  ...discountCodesStore,
  ...systemSettingsStore,
  ...messageTemplatesStore,
  ...adminDataClearingStore,
} as IStorage;

// One-time boot-time seed/migration steps (ensure the admin account, default
// notification rules, default message templates). Must run after `storage`
// above is assigned — see server/storage/bootstrap.ts.
runStartupBootstrap();
