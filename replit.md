# Check-In Wellbeing Check-In System

## Overview

Check-In is a private wellbeing check-in web application designed for mobile-first usage. Users can signal how they're doing using a simple Green/Amber/Red check-in system and share that status only with trusted connections (family, friends, teams). The app prioritizes simplicity, accessibility (especially for elderly users), and explicit consent over features.

Key capabilities:
- Daily wellbeing check-ins with optional notes
- Personal connections feed showing how trusted people are doing
- Alert subscriptions for when connections check in as "struggling"
- Helplines directory with quick-call functionality (data-driven from API)
- System/Light/Dark theme support with automatic OS preference detection
- SOS button on check-in page for quick access to helplines
- User notification preferences (red SMS alerts toggle, default OFF)

This is explicitly NOT a public social network, crisis response service, or medical tool.

## User Preferences

Preferred communication style: Simple, everyday language.

## System Architecture

### Frontend Architecture
- **Framework**: React with TypeScript, built using Vite
- **Routing**: Wouter for lightweight client-side routing
- **State Management**: TanStack React Query for server state, React Context for auth and theme
- **UI Components**: shadcn/ui component library with Radix UI primitives
- **Styling**: Tailwind CSS with custom CSS variables for theming
- **Design System**: Material Design principles adapted for accessibility, Inter font family, mobile-first responsive design

The frontend follows a pages-based structure where each route has its own page component. Shared components live in `/client/src/components/` with UI primitives in the `/ui/` subdirectory. Authentication state persists to localStorage for session continuity.

### Backend Architecture
- **Runtime**: Node.js with Express
- **API Design**: RESTful JSON API with `/api/` prefix
- **Build System**: esbuild for server bundling, Vite for client
- **Development**: Hot module replacement via Vite middleware in development mode

Routes are registered in `/server/routes.ts`. The server supports both development (Vite middleware) and production (static file serving) modes automatically based on `NODE_ENV`.

### Data Storage
- **ORM**: Drizzle ORM with PostgreSQL dialect
- **Schema Location**: `/shared/schema.ts` - shared between client and server
- **Development Storage**: In-memory storage implementation for rapid prototyping (see `/server/storage.ts`)
- **Migrations**: Drizzle Kit with migrations output to `/migrations/`

Core entities: Users, CheckIns, Communities, PersonalConnections, CommunityMemberships, AlertSubscriptions, NotificationRules, NotificationEvents, NotificationDeliveries, InAppNotifications, Helplines, UserNotificationPreferences

### V1 UX Changes
- **Navigation**: /home redirects to /check-in, bottom nav shows Check-In/Connections/Community/Settings
- **Check-in labels**: "Great" (green), "I'm OK" (amber), "Need support" (red)
- **SOS button**: Red button on check-in page linking to /helplines
- **Theme selector**: System/Light/Dark with automatic OS preference detection (default: System)
- **Notification preferences**: "Need support" SMS alerts toggle (default: OFF) in Settings
- **Helplines**: Data-driven from `/api/helplines` with website links and call buttons
- **Duplicate check-in prevention**: Server-side detection prevents double-tap submissions; returns existing check-in if already done today

### V1 Account States
The app uses account states to gate features based on subscription status:
- **LIMITED**: No subscription - can only view feed, cannot check in or connect
- **TRIALING**: 14-day trial period - full access to all features
- **ACTIVE**: Paid subscription - full access to all features
- **INACTIVE**: Trial expired or subscription cancelled - limited access

**Feature Gates** (from `GET /api/account-state`):
- `canCheckIn`: All except LIMITED
- `canConnect`: ACTIVE and TRIALING only
- `canSendInvites`: ACTIVE and TRIALING only
- `canViewFeed`: Everyone
- `showUpgradeBanner`: LIMITED and INACTIVE

**Client Hook**: `useAccountState()` from `client/src/hooks/use-account-state.ts`

### V1 Invite System
- **14-day expiry**: Invites expire after 14 days (set at creation time)
- **Expiry validation**: GET /api/invites/:id checks expiry and returns 410 if expired
- **Family plan support**: isFamilyInvite flag for family plan invites
- **Auto-connect**: New users are automatically connected with their inviter
- **Duplicate prevention**: Checks for existing connection before creating new one

### V1 Family Plan Management
Family plan subscribers (£49.99/year) can invite up to 4 additional family members.

**Family Invite Flow**:
1. Subscriber opens Settings > Family Members section
2. Clicks "Add member" and enters name + mobile number
3. System sends SMS with registration link
4. Invitee registers via link → auto-connected + subscription created
5. Family member's subscription is linked to sponsor via payerId

**Invite Status Tracking**:
- `PENDING`: Invite sent, waiting for user to register
- `JOINED`: User has registered via the invite
- `EXPIRED`: 14 days passed without registration (can resend)

**Sponsor Linkage**:
- Family member subscriptions have `payerType: "SPONSOR"` and `payerId` set to sponsor's userId
- Status is mirrored from sponsor at registration time (ACTIVE or TRIALING)
- If sponsor's subscription is invalid at registration time, dependent gets INACTIVE status

**API Endpoints**:
- `GET /api/family/invites`: List family invites with slot usage
- `POST /api/family/invites`: Create new family invite (sends SMS)
- `POST /api/family/invites/:id/resend`: Resend expired invite

**Slot Limits**: Maximum 4 linked users per family plan (constant: FAMILY_PLAN_MAX_LINKED_USERS)

### Notification System
The app includes a comprehensive notification system with multi-channel delivery:

**Alert Types**:
- `DAILY_REMINDER`: Daily check-in reminder sent at configurable time (default 12:00 GMT)
- `MISSED_CHECKIN`: Alert sent to connections when a user hasn't checked in for 48+ hours
- `RED_ALERT`: Immediate alert when a user checks in as "not doing well" (Red status)

**Delivery Channels**:
- `IN_APP`: In-app notification inbox (fully implemented)
- `SMS`: SMS via SMS Works API (requires valid phone numbers)
- `EMAIL`: Placeholder for future email integration

**Key Components**:
- `server/notifications.ts`: Notification service with template rendering, deduplication, and multi-channel delivery
- `server/scheduler.ts`: Background job scheduler running every 60 seconds for daily reminders and missed check-in alerts
- `client/src/components/notification-inbox.tsx`: UI component for in-app notifications

**Admin Configuration**: Notification rules can be configured via the Admin dashboard "Alerts" tab, including enabling/disabling rules, setting daily reminder time, and adjusting missed check-in threshold

### Billing System
The app includes a comprehensive billing system with Stripe integration supporting subscriptions and sponsored invites:

**Plans**:
- `MONTHLY_2`: £2/month subscription
- `ANNUAL_20`: £20/year subscription (default, saves £4/year)

**Payer Types**:
- `SELF`: User pays for their own subscription
- `SPONSOR`: Another user (sponsor) pays for the subscription

**Key Features**:
- 7-day free trial for all new subscriptions
- Sponsors can pay for invitees via sponsorship commitments
- Stripe Checkout for payment collection
- Webhook handling for subscription lifecycle events
- Idempotent event processing via billing_events table

**Key Components**:
- `server/stripe.ts`: Stripe service with customer management, subscription creation, and webhook handling
- `shared/schema.ts`: Subscription, sponsorship, and billing event schemas
- `client/src/pages/invite.tsx`: Updated invite form with sponsor consent and plan selection

**Database Tables**:
- `subscriptions`: User subscription records with Stripe integration
- `sponsorship_commitments`: Pre-signup commitments by sponsors to pay for invitees
- `sponsorships`: Active sponsor-dependent relationships
- `billing_events`: Stripe webhook events for idempotency

**API Endpoints**:
- `POST /api/billing/sponsor/setup-session`: Create Stripe setup session for payment method
- `GET /api/billing/sponsor/has-payment-method`: Check if sponsor has payment method
- `POST /api/billing/self/checkout-session`: Create checkout session for self-paid subscription
- `GET /api/invites/:id/billing`: Get invite billing details for signup flow
- `POST /api/signup/complete`: Complete signup with billing (self-paid or sponsored)
- `GET /api/billing/subscription`: Get current user's subscription status
- `POST /api/stripe/webhook`: Stripe webhook handler

**Environment Variables**:
- `STRIPE_SECRET_KEY`: Stripe API secret key (required)
- `STRIPE_PUBLISHABLE_KEY`: Stripe publishable key for frontend
- `STRIPE_PRICE_MONTHLY`: Stripe price ID for monthly plan
- `STRIPE_PRICE_ANNUAL`: Stripe price ID for annual plan
- `STRIPE_WEBHOOK_SECRET`: Stripe webhook signing secret
- `APP_URL`: Base URL for redirect URLs (default: https://app.check-inapp.com)

### Authentication
- Simple username/password authentication with mobile number as identifier
- Client-side session via localStorage (user object stored as JSON)
- User ID passed via `x-user-id` header on authenticated requests
- Protected routes redirect to login when unauthenticated

**OTP-First Registration Flow** (4 steps):
1. **Step 1 - Mobile Verification**: User enters first name, last name, and mobile number
   - On submit, `POST /api/auth/register/start` stores partial pending registration and sends SMS OTP
2. **Step 2 - OTP Entry**: User enters 6-digit OTP code
   - On submit, `POST /api/auth/register/verify-otp` validates OTP and marks mobile as verified
3. **Step 3 - Profile Completion**: User enters username, email (optional), country, photo (optional), org code (optional), confirms 18+
4. **Step 4 - Password**: User creates password
   - On submit, `POST /api/auth/register/complete` creates the user account with all data

**Design Rationale**: Mobile verification happens FIRST (step 2) before collecting username/password, preventing users from wasting time filling out the full form only to discover their mobile can't receive SMS.

**Security Features**:
- Passwords are hashed using Node.js crypto scrypt before storage (format: `salt:hash`)
- OTP expires in 10 minutes, max 5 verification attempts
- Pending registrations expire in 30 minutes
- Mobile must be verified (mobileVerified flag) before account creation
- Legacy `/api/auth/register` endpoint is deprecated and rejects direct registrations

**API Endpoints**:
- `POST /api/auth/register/start`: Accept mobile + names, store partial pending registration, send OTP
- `POST /api/auth/register/verify-otp`: Verify OTP code and mark mobile as verified (NEW)
- `POST /api/auth/register/complete`: Create user account with full data (NEW)
- `POST /api/auth/register/verify`: Legacy endpoint - rejects if username/country/password are missing
- `POST /api/auth/register/resend`: Resend OTP for pending registration

### Key Design Decisions

**Mobile-First PWA**: The app includes a web manifest, meta tags for iOS, and viewport settings optimized for mobile. Every action should take 2 taps or fewer.

**Accessibility Focus**: Large touch targets (min-h-24 for check-in buttons), high contrast colors, Inter font for readability, clear visual hierarchy.

**Shared Schema**: Zod schemas in `/shared/schema.ts` provide runtime validation on both client and server, ensuring type safety across the stack.

**Component Architecture**: shadcn/ui components are installed locally (not as dependencies) allowing full customization. Components use class-variance-authority for variant management.

## External Dependencies

### Database
- **PostgreSQL**: Primary database, connection via `DATABASE_URL` environment variable
- **Drizzle ORM**: Type-safe database access with automatic schema inference

### UI Framework
- **Radix UI**: Accessible primitive components (dialogs, popovers, menus, etc.)
- **shadcn/ui**: Pre-built component library using Radix primitives
- **Tailwind CSS**: Utility-first styling with custom design tokens

### Client Libraries
- **TanStack React Query**: Server state management and caching
- **React Hook Form**: Form handling with Zod resolver for validation
- **date-fns**: Date formatting and manipulation
- **Lucide React**: Icon library

### Server Libraries
- **Express**: HTTP server framework
- **connect-pg-simple**: PostgreSQL session store (available but sessions currently use localStorage)
- **Zod**: Runtime schema validation

### Build Tools
- **Vite**: Frontend bundler with HMR
- **esbuild**: Server bundling for production
- **TypeScript**: Type checking across the entire codebase
- **Capacitor**: Native iOS/Android app wrapper

### Mobile Build (Capacitor)
- **Config**: `capacitor.config.ts` - app ID, name, webDir (dist/public)
- **API URL**: Set `VITE_API_BASE_URL` to the published app URL before building for mobile
- **Build command**: `npm run build && npx cap sync`
- **Open native projects**: `npx cap open ios` or `npx cap open android`
- **Documentation**: See `MOBILE_BUILD.md` for full instructions

### App Store Compliance
- **Account Deletion**: Required for App Store - implemented in Settings > Danger Zone
- **Privacy Policy**: Link in Settings opens external browser
- **Documentation**: See `STORE_CHECKLIST.md` for submission requirements