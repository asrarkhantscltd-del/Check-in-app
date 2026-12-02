import { legacyStorage, type IStorage } from "../storage-legacy";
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

export type { IStorage };
export { normalizeMobile, toE164 } from "../lib/phone";

// `legacyStorage`'s methods live on DatabaseStorage.prototype, not as the instance's own
// enumerable properties — a plain `{...legacyStorage}` spread would silently drop every
// one of them. Wrap each prototype method instead of binding it to `legacyStorage`:
// `.bind(legacyStorage)` would permanently freeze `this` to the old PARTIAL instance, so
// a legacy method calling `this.someMethodThatWasAlreadyMoved(...)` (e.g. getFeedForUser
// calling this.getConnectionsByUser, now in connections.ts) would throw "not a function"
// at runtime — confirmed by hitting exactly that error live before this fix. Each wrapper
// below instead calls the original with `this` = the fully composed `storage` object
// declared further down, resolved lazily at call time (every request happens long after
// this module finishes loading, so `storage` is always assigned by then).
function wrappedLegacyMethods(): Record<string, unknown> {
  const wrapped: Record<string, unknown> = {};
  const proto = Object.getPrototypeOf(legacyStorage);
  for (const key of Object.getOwnPropertyNames(proto)) {
    if (key === "constructor") continue;
    const original = (proto as any)[key];
    if (typeof original === "function") {
      wrapped[key] = (...args: unknown[]) => original.apply(storage, args);
    }
  }
  return wrapped;
}

// Composes the single `storage` singleton every other server file imports. As each
// feature area's storage methods move out of storage-legacy.ts into their own file here,
// add that group's store to this spread — group stores always take precedence over
// whatever's still left in legacyStorage, since they're spread after it.
export const storage: IStorage = {
  ...wrappedLegacyMethods(),
  ...alertSubscriptionsStore,
  ...remindersStore,
  ...privacyStore,
  ...notificationPreferencesStore,
  ...helplinesStore,
  ...connectionsStore,
  ...checkinsStore,
  ...caresStore,
  ...pendingInvitesStore,
  ...organisationsStore,
} as IStorage;
