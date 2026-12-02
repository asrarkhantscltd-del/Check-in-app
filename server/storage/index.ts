import { legacyStorage, type IStorage } from "../storage-legacy";
import { alertSubscriptionsStore } from "./alertSubscriptions";
import { remindersStore } from "./reminders";
import { privacyStore } from "./privacy";
import { notificationPreferencesStore } from "./notificationPreferences";
import { helplinesStore } from "./helplines";

export type { IStorage };
export { normalizeMobile, toE164 } from "../lib/phone";

// `legacyStorage`'s methods live on DatabaseStorage.prototype, not as the instance's own
// enumerable properties — a plain `{...legacyStorage}` spread would silently drop every
// one of them. Bind each prototype method to the instance explicitly instead, so the
// final `storage` object below actually has all of them as own properties, spreadable
// and overridable by each migrated group in turn.
function boundLegacyMethods(): Record<string, unknown> {
  const bound: Record<string, unknown> = {};
  const proto = Object.getPrototypeOf(legacyStorage);
  for (const key of Object.getOwnPropertyNames(proto)) {
    if (key === "constructor") continue;
    const value = (legacyStorage as any)[key];
    if (typeof value === "function") {
      bound[key] = value.bind(legacyStorage);
    }
  }
  return bound;
}

// Composes the single `storage` singleton every other server file imports. As each
// feature area's storage methods move out of storage-legacy.ts into their own file here,
// add that group's store to this spread — group stores always take precedence over
// whatever's still left in legacyStorage, since they're spread after it.
export const storage: IStorage = {
  ...boundLegacyMethods(),
  ...alertSubscriptionsStore,
  ...remindersStore,
  ...privacyStore,
  ...notificationPreferencesStore,
  ...helplinesStore,
} as IStorage;
