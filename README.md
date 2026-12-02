# Check-In App

A private, mobile-first wellbeing check-in service. Users signal how they are doing with a three-state check-in — **Great** (green), **I'm OK** (amber), **Need support** (red) — shared only with people they have explicitly connected to.

It is deliberately **not** a public social network, a crisis-response service, or a medical tool.

Runs as a web app and, via Capacitor, as native iOS and Android apps from the same codebase.

---

## Quick start

Requires **Node 20** (see `.nvmrc`) and a **PostgreSQL** database.

```bash
npm ci                  # install exact pinned dependencies
cp .env.example .env    # then fill in your values — see note below
npm run db:push         # create the schema
npm run dev             # http://localhost:5000, with hot reload
```

> **Read `.env.example` properly before starting.** It is the authoritative list of every variable the code reads, with notes on which are required and what breaks silently when they are missing. `JWT_SECRET` and both `SMSWORKS_*` keys are the ones most likely to catch you out.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server with hot reload (Vite as Express middleware) |
| `npm run build` | Vite builds the client, esbuild bundles the server to `dist/` |
| `npm run start` | Runs the production build (`dist/index.cjs`) |
| `npm run check` | TypeScript type check across client, server and shared |
| `npm test` | Unit tests — no database or server needed |
| `npm run test:integration` | Authorisation-boundary tests. **Needs a server running** on `localhost:5000` (or set `TEST_BASE_URL`) |
| `npm run db:push` | Push the Drizzle schema to the database |
| `npm run build:ios` | Web build + `cap sync ios`, with the production API base URL set |

## Layout

```
client/src/
  pages/         29 route-level screens
  components/    app components + vendored shadcn/ui primitives in ui/
  lib/           auth + theme context, API client, RevenueCat, Capacitor
  hooks/         account-state gating, toast, mobile detection

server/
  index.ts       bootstrap, CORS, cache headers, scheduler start
  routes.ts      all API endpoints
  storage.ts     data-access layer — every DB query lives here
  auth.ts        auth middleware        password.ts    scrypt hashing
  notifications.ts  alert rules, templating, dedup, delivery
  scheduler.ts   60s background loop: reminders, missed check-ins
  time.ts        Europe/London wall-clock handling
  sms.ts         The SMS Works           revenuecat.ts  in-app purchases
  stripe.ts      legacy web billing      pricing.ts     plans and revenue
  export.ts/csv.ts  admin CSV exports    reconcile.ts   subscription sync

shared/schema.ts  Drizzle tables + Zod validators, shared by both sides
migrations/       SQL migrations
tests/            unit tests + UAT runner
```

## Architecture in brief

- **Front end** — React 18 + TypeScript, Vite. Wouter for routing, TanStack Query for server state, Context for auth and theme. shadcn/ui over Radix, styled with Tailwind. UI primitives are vendored, not a dependency, so they are fully editable.
- **Back end** — Express on Node 20, REST JSON under `/api/`. In production the same process serves the built client.
- **Database** — PostgreSQL via Drizzle ORM. `shared/schema.ts` is the single source of truth and generates the Zod validators used on both client and server.
- **Mobile** — Capacitor 8 wraps the identical web bundle (bundle ID `com.ccwellbeing.app`). No separate mobile codebase.
- **Hosting** — currently Railway (`railway.json`), but it is a standard Node process and runs anywhere.

## External services

| Service | Purpose |
|---|---|
| PostgreSQL | Primary datastore |
| The SMS Works | All outbound SMS — OTPs, invites, alerts, reminders |
| RevenueCat | In-app purchases; how subscriptions are sold today |
| Stripe | Legacy web checkout, retained only for grandfathered subscribers |

Current plans: **Individual £24.99/year**, **Family £49.99/year** (up to 5 users). See `server/pricing.ts` — that file, not the prose docs, is authoritative on pricing.

## Documentation

| File | Contents |
|---|---|
| [`ADMIN_GUIDE.md`](ADMIN_GUIDE.md) | Admin console handbook — every screen and control. Start here for operations. |
| [`replit.md`](replit.md) | Fullest architecture and feature reference. **Caveat:** its billing section predates the move to RevenueCat and still describes the retired £2/month and £20/year plans. |
| [`MOBILE_BUILD.md`](MOBILE_BUILD.md) | iOS/Android build and release process |
| [`STORE_CHECKLIST.md`](STORE_CHECKLIST.md) | App Store / Play Store submission requirements |
| [`REVENUECAT_SETUP.md`](REVENUECAT_SETUP.md) | In-app purchase configuration |
| [`UAT_CHECKLIST.md`](UAT_CHECKLIST.md) | Manual acceptance test script |
| [`design_guidelines.md`](design_guidelines.md) | Visual and interaction design system |
| [`tests/README.md`](tests/README.md) | Test coverage and how to run it |

## Things to know before changing anything

1. **Shipped mobile binaries call this same API.** Users have iOS and Android apps installed that hit these endpoints. Existing response shapes cannot change without breaking them — add new endpoints rather than reshaping existing ones.
2. **Scheduled times resolve against `Europe/London`, not UTC.** Route anything time-related through `server/time.ts`. A previous UTC comparison made every reminder fire an hour late for seven months of the year.
3. **The scheduler runs in-process.** `server/scheduler.ts` polls every 60 seconds inside the API process. Fine for one instance; scaling out needs a guard so jobs don't double-fire.
4. **`routes.ts` and `storage.ts` are large** (6,400 and 3,200 lines). They work and are consistent, but they are the first candidates for splitting by domain.
5. **Mobile builds bake in `VITE_*` variables at build time.** Set them in the shell before building, or the resulting binary has no working API base and no in-app purchases.
