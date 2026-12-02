# RevenueCat + Store Setup and Deploy Runbook

This app now sells subscriptions through in-app purchase (RevenueCat), not Stripe.
Existing Stripe subscribers are grandfathered until their term ends. Work landed on
branch `revenuecat`.

Do the steps in order. A, B and C can be done in parallel; D onwards need them finished.

---

## A. RevenueCat dashboard

1. Create a RevenueCat project (or use the existing one).
2. Add two apps to the project: the iOS app (bundle id from `capacitor.config.ts`)
   and the Android app (package name).
3. **Entitlement**: create one entitlement with identifier **`premium`**. Everything
   premium in the app is gated on this single entitlement.
4. **Products**: register two products (these ids must match the stores exactly):
   - `checkin_individual_annual`
   - `checkin_family_annual`
   Attach both products to the `premium` entitlement.
5. **Offering**: create the default offering (identifier `default`) with two packages,
   one per product. Order Individual first. (The app maps packages to plans by product
   id, so package identifiers themselves are not critical.)
6. **Store credentials** (so RevenueCat can read purchases):
   - Apple: add the App Store Connect **In-App Purchase Key** and the app-specific
     shared secret.
   - Google: upload a **Play service account** JSON with the right permissions.
7. **Webhook**: Integrations → Webhooks.
   - URL: `https://<your-railway-domain>/api/revenuecat/webhook`
   - Authorization header value: a long random secret. This is `REVENUECAT_WEBHOOK_AUTH`
     below. The server rejects any webhook whose header does not match.
8. Copy the **public SDK keys** (one for Apple, one for Google) and the **secret key**.

---

## B. Store products (App Store Connect + Google Play)

Create the same two products in **both** stores as **auto-renewing annual subscriptions**:

| Product id | Plan | Price | Trial |
|---|---|---|---|
| `checkin_individual_annual` | Individual | £24.99 / year | 7-day free trial (intro offer) |
| `checkin_family_annual` | Family | £49.99 / year | 7-day free trial (intro offer) |

- Set the UK price; leave international to the stores' automatic currency conversion.
- Add a **7-day free trial** introductory offer to each product.
- Enrol the app in the **Small Business Programme** on both stores (Apple Small Business
  Program, Google's reduced service fee) so commission is 15%.
- Apple: fill in the subscription group, localisations, and review screenshot.
- Put both products in the **same subscription group** so a user holds one plan at a
  time and can switch Individual <-> Family cleanly.
- **Turn Family Sharing OFF** on both products. The app runs its own family invite
  system (payer invites up to 4 members, tracked in our backend). Apple/Google Family
  Sharing is a separate mechanism and would let purchases be shared outside our
  invite cap and tracking, so leave it off.

---

## C. Railway environment variables

Set these on the Railway service, then redeploy:

```
REVENUECAT_SECRET_KEY=<RevenueCat secret key>
REVENUECAT_WEBHOOK_AUTH=<the same random secret set on the dashboard webhook>
REVENUECAT_ENTITLEMENT=premium
RC_PRODUCT_INDIVIDUAL=checkin_individual_annual
RC_PRODUCT_FAMILY=checkin_family_annual
```

Keep the existing `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` set: the Stripe
webhook stays live only so grandfathered subscribers keep working. No new Stripe
checkouts happen.

---

## D. Database migration

Run the idempotent migration against the production database once:

```
psql "$DATABASE_URL" -f migrations/manual_add_revenuecat.sql
```

(or `npm run db:push` to sync from the schema). It adds the IAP columns, the
`revenuecat_events` and `family_member_actions` tables, and tags existing Stripe
rows as grandfathered. Safe to run more than once.

---

## E. Build the apps

Use Node 20 (`nvm use 20`). Set the RevenueCat client keys so Vite bakes them in.
Easiest is a local `.env` (see `.env.example`) with the `VITE_*` values, then:

```
# iOS
npm run build:ios          # builds web with the keys, then cap sync ios
npx cap open ios           # archive + upload in Xcode

# Android
VITE_API_BASE_URL=https://app.check-inapp.com npm run build
npx cap sync android
cd android && JAVA_HOME=/opt/homebrew/opt/openjdk@21 ./gradlew bundleRelease
# .aab -> android/app/build/outputs/bundle/release/
```

The `VITE_REVENUECAT_IOS_KEY` / `VITE_REVENUECAT_ANDROID_KEY` (and the product/
entitlement `VITE_*` vars) must be present in the shell or `.env` at build time.

---

## F. Verify before submitting

- Use a **sandbox / internal test** account. New users should be locked (no app-side
  trial) and land on Choose plan.
- Buy Individual: the store sheet shows "7 days free, then £24.99/year"; after purchase the
  app unlocks. Confirm `/api/revenuecat/webhook` logged `INITIAL_PURCHASE` and the
  `subscriptions` row shows `store` = APP_STORE/PLAY_STORE, `plan` = INDIVIDUAL, status
  TRIALING.
- Buy Family on a second account, invite a member, confirm they get access. Remove the
  member and confirm they lose it immediately and the slot frees. Confirm the cooldown
  after several changes.
- Restore purchases on a reinstall.
- A grandfathered Stripe user still has access.

---

## G. Submit

Submit the iOS build in App Store Connect and the Android bundle in Play Console.
This step is done by Cat (signing + submission).

---

## What changed in code (for reference)

- `server/revenuecat.ts`, `POST /api/revenuecat/webhook`, `POST /api/revenuecat/sync`
- `DELETE /api/family/members/:id` (remove with ~1 change/slot/month cooldown)
- Web Stripe selling endpoints return 410; Stripe webhook kept for grandfathering
- Registration no longer grants a 14-day app-side trial
- `client/src/lib/revenuecat.ts`, native purchase UI on Choose plan, Manage/Restore in
  Settings, family remove UI
- Schema + `migrations/manual_add_revenuecat.sql`
