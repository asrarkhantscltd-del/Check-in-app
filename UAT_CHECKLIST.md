# Check-In App - UAT Checklist

**Version:** 1.0  
**Date:** January 2026  
**Purpose:** Comprehensive User Acceptance Testing for Check-In Wellbeing Application

---

## How to Use This Checklist

- **Pass (✓):** Feature works as expected
- **Fail (✗):** Feature does not work correctly - note the issue
- **N/A:** Not applicable to current test environment
- **Blocked:** Cannot test due to dependency

---

## 0. POST-FIX REGRESSION PASS (July 2026)

Targeted run covering the changes made in July 2026. **Do this one before the full
regression below.** Everything here was verified by typecheck and build only, never
run against a database, so these are the checks that actually prove it works.

Ordered by risk. If time is short, do 0.1 and 0.2.

### 0.1 Session and authentication (highest risk)

Nine routes gained authentication that previously answered with empty data. A dead
session used to show an empty app; it should now return you to the login screen.

| # | Test | Expected | Pass/Fail | Notes |
|---|------|----------|-----------|-------|
| 0.1.1 | Log in, use the app normally | Feed, connections, check-ins all load | | |
| 0.1.2 | Log in, leave it overnight, reopen | Either still signed in, or sent cleanly to login. Never an empty feed or a blank connections list | | |
| 0.1.3 | Sign out, then sign back in | Feed and connections populate immediately, no crash on first render | | |
| 0.1.4 | Redeploy the server while logged in | Still signed in afterwards. If not, `JWT_SECRET` is missing from Railway | | |

### 0.2 Invites (most-changed flow)

| # | Test | Expected | Pass/Fail | Notes |
|---|------|----------|-----------|-------|
| 0.2.1 | Invite someone who already has an account, open the SMS link | Offers to connect or to log in. Never sends you to registration | | |
| 0.2.2 | From that link, tap sign in, log in | Lands back on the invite, not the home screen | | |
| 0.2.3 | Accept it | Both people appear in each other's connections | | |
| 0.2.4 | Invite a brand-new number, register from the link | Account created and connected as before | | |
| 0.2.5 | Two people invite the same new number, that person registers from one link | Both inviters end up connected | | |
| 0.2.6 | Tap Resend on the Connections tab | Succeeds and sends a text. Previously always failed | | |
| 0.2.7 | Invite someone, let it expire, invite them again | Allowed. Previously blocked forever | | |

### 0.3 Family plan

| # | Test | Expected | Pass/Fail | Notes |
|---|------|----------|-----------|-------|
| 0.3.1 | Send four family invites without any being accepted | Slots show 4 of 4 used, a fifth is refused | | |
| 0.3.2 | Cancel a pending invite | Slot frees immediately, invite disappears | | |
| 0.3.3 | Accept a family invite as an existing account holder | Covered by the payer, connected to them, shown as Joined | | |
| 0.3.4 | Accept as someone who already pays for themselves | Warned that their own subscription continues, and told when it renews | | |
| 0.3.5 | As a family member, open Settings | "Leave family plan" is offered | | |
| 0.3.6 | Leave the plan | Account intact, subscription ends, sent to choose a plan, payer's slot frees | | |
| 0.3.7 | As a family member, open the invite screen | No option to add family members of your own | | |
| 0.3.8 | Remove a member as the payer | Their access ends and the slot frees | | |

### 0.4 Privacy and data

| # | Test | Expected | Pass/Fail | Notes |
|---|------|----------|-----------|-------|
| 0.4.1 | Remove a connection, then check in as RED | They receive nothing. Previously they kept getting alerts | | |
| 0.4.2 | View a connection's check-in history | Only entries from after you connected | | |
| 0.4.3 | As an org manager, view the dashboard | Member statuses and times visible, notes and photos are not | | |
| 0.4.4 | Check in as RED with a connection watching | They are alerted, by whichever channel the rule uses | | |
| 0.4.5 | Check in as RED from inside a community | Same alert fires. Previously alerted nobody | | |

### 0.5 Billing

| # | Test | Expected | Pass/Fail | Notes |
|---|------|----------|-----------|-------|
| 0.5.1 | Buy a subscription in sandbox | Unlocks as before | | |
| 0.5.2 | Open Settings while a payment is failing | Badge reads "Payment problem", not "Unknown" | | |
| 0.5.3 | Family payer's card fails | Members keep access for the grace window, same as the payer | | |
| 0.5.4 | Watch the server log for an hour | An entitlement check line appears, and nobody active is wrongly expired | | |
| 0.5.5 | Open the delete-account dialog with a store subscription | Warns that deletion will not cancel it | | |

### 0.6 Admin and communities

| # | Test | Expected | Pass/Fail | Notes |
|---|------|----------|-----------|-------|
| 0.6.1 | Admin panel, notification rules | Channels are editable. **Confirm RED_ALERT and MISSED_CHECKIN are set to text message, not just DAILY_REMINDER** | | |
| 0.6.2 | Admin panel, change a subscriber's status | Saves. Previously rejected for anyone on a current plan | | |
| 0.6.3 | Send a manager invite and open the link | Claim screen appears and works. Previously a 404 | | |
| 0.6.4 | Remove someone from a community, they re-enter the code | Refused, told to ask a manager | | |
| 0.6.5 | As an org member, tap Leave on your organisation | Works. Previously always errored | | |
| 0.6.6 | Open the app as a brand-new user | Welcome popup has no "coming soon" placeholder | | |

---

## 1. PAGES & NAVIGATION

### 1.1 Public Pages (No Login Required)

| # | Page | Route | Test Items | Pass/Fail | Notes |
|---|------|-------|------------|-----------|-------|
| 1.1.1 | Landing | `/landing` | Page loads, hero section visible, CTA buttons work | | |
| 1.1.2 | Login | `/login` | Mobile input accepts text, password field masked, sign in button clickable | | |
| 1.1.3 | Login | `/login` | "Forgot password" link navigates correctly | | |
| 1.1.4 | Login | `/login` | "Register" link navigates correctly | | |
| 1.1.5 | Register | `/register` | Multi-step form progresses correctly | | |
| 1.1.6 | Register | `/register` | Mobile verification step works | | |
| 1.1.7 | Register | `/register` | Avatar upload/preview works | | |
| 1.1.8 | Forgot Password | `/forgot-password` | Mobile input, send button works | | |
| 1.1.9 | Reset Password | `/reset-password` | New password fields, validation works | | |
| 1.1.10 | Welcome Invite | `/welcome-invite/:id` | Valid invite shows inviter info | | |
| 1.1.11 | Welcome Invite | `/welcome-invite/:id` | Invalid invite shows error page | | |
| 1.1.12 | Welcome Invite | `/welcome-invite/:id` | Sponsor badge shows when sponsored | | |
| 1.1.13 | Welcome Invite | `/welcome-invite/:id` | "Accept Invitation" button works | | |
| 1.1.14 | Verify | `/verify` | 6-digit code input works | | |
| 1.1.15 | Verify | `/verify` | Resend code button works | | |

### 1.2 Protected Pages (Login Required)

| # | Page | Route | Test Items | Pass/Fail | Notes |
|---|------|-------|------------|-----------|-------|
| 1.2.1 | Home | `/home` | Check-in button visible and clickable | | |
| 1.2.2 | Home | `/home` | Current status displays correctly | | |
| 1.2.3 | Home | `/home` | Welcome popup shows for new users | | |
| 1.2.4 | Home | `/home` | Welcome popup dismisses and stays dismissed | | |
| 1.2.5 | Home | `/home` | Subscription status visible | | |
| 1.2.6 | Check-In | `/check-in` | Three status buttons visible (OK/Not Great/Struggling) | | |
| 1.2.7 | Check-In | `/check-in` | Notes input field works | | |
| 1.2.8 | Check-In | `/check-in` | Photo upload works | | |
| 1.2.9 | Check-In | `/check-in` | Submit button saves check-in | | |
| 1.2.10 | Feed | `/feed` | Connection feed loads | | |
| 1.2.11 | Feed | `/feed` | Status colors display correctly | | |
| 1.2.12 | Feed | `/feed` | "Care" reaction button works | | |
| 1.2.13 | Feed | `/feed` | Tap card opens details | | |
| 1.2.14 | Communities | `/communities` | Personal tab loads | | |
| 1.2.15 | Communities | `/communities` | Organisation tab loads | | |
| 1.2.16 | Communities | `/communities` | Search filters connections | | |
| 1.2.17 | Communities | `/communities` | Search hides pending/awaiting sections | | |
| 1.2.18 | Communities | `/communities` | Pending requests badge shows count | | |
| 1.2.19 | Communities | `/communities` | Pending requests card opens requests | | |
| 1.2.20 | Communities | `/communities` | Accept pending request works | | |
| 1.2.21 | Communities | `/communities` | Decline pending request works | | |
| 1.2.22 | Connections | `/connections` | All connections listed | | |
| 1.2.23 | Connections | `/connections` | Connection cards show status | | |
| 1.2.24 | Connections | `/connections` | Connection cards show last check-in time | | |
| 1.2.25 | Connections | `/connections` | Bell icon shows for alert subscriptions | | |
| 1.2.26 | Connections | `/connections` | Connection menu (3-dot) opens | | |
| 1.2.27 | Connections | `/connections` | Remove connection from menu works | | |
| 1.2.28 | Connections | `/connections` | Empty state when no connections | | |
| 1.2.29 | Invite | `/invite` | Name input works | | |
| 1.2.30 | Invite | `/invite` | Mobile input works with validation | | |
| 1.2.31 | Invite | `/invite` | "I'll pay" checkbox shows consent | | |
| 1.2.32 | Invite | `/invite` | Plan selector works | | |
| 1.2.33 | Invite | `/invite` | Send button creates invite | | |
| 1.2.34 | Settings | `/settings` | Profile section visible | | |
| 1.2.35 | Settings | `/settings` | Theme toggle works | | |
| 1.2.36 | Settings | `/settings` | Logout button works | | |
| 1.2.37 | Settings | `/settings` | Delete account in Danger Zone | | |
| 1.2.38 | Edit Profile | `/edit-profile` | Name fields editable | | |
| 1.2.39 | Edit Profile | `/edit-profile` | Avatar change works | | |
| 1.2.40 | Edit Profile | `/edit-profile` | Save button persists changes | | |
| 1.2.41 | Privacy Settings | `/privacy-settings` | Alert toggles per connection | | |
| 1.2.42 | Helplines | `/helplines` | Helplines list loads | | |
| 1.2.43 | Helplines | `/helplines` | Country filter works | | |
| 1.2.44 | Helplines | `/helplines` | Quick-call button opens dialer | | |
| 1.2.45 | Help | `/help` | FAQ items expand/collapse | | |
| 1.2.46 | Onboarding | `/onboarding` | Intro steps display | | |
| 1.2.47 | Onboarding | `/onboarding` | Can skip onboarding | | |
| 1.2.48 | Org Dashboard | `/org-dashboard` | Organisation members listed | | |
| 1.2.49 | Org Dashboard | `/org-dashboard` | Invite codes work | | |
| 1.2.50 | Not Found | `/not-found` | 404 page displays for invalid routes | | |

### 1.3 Admin Pages

| # | Page | Route | Test Items | Pass/Fail | Notes |
|---|------|-------|------------|-----------|-------|
| 1.3.1 | Admin Dashboard | `/admin` | Only accessible to admin users | | |
| 1.3.2 | Admin Dashboard | `/admin` | Stats cards load with data | | |
| 1.3.3 | Admin Dashboard | `/admin` | Users tab works | | |
| 1.3.4 | Admin Dashboard | `/admin` | Alerts tab works | | |
| 1.3.5 | Admin Dashboard | `/admin` | System tab works | | |

### 1.4 Navigation Elements

| # | Element | Test Items | Pass/Fail | Notes |
|---|---------|------------|-----------|-------|
| 1.4.1 | Bottom Navigation | All 5 tabs navigate correctly | | |
| 1.4.2 | Bottom Navigation | Active tab highlighted | | |
| 1.4.3 | Header | Notification bell visible | | |
| 1.4.4 | Header | Theme toggle works | | |
| 1.4.5 | Back Buttons | Navigate to previous page | | |

---

## 2. CHECK-IN FEATURE

### 2.1 Status Submissions

| # | Status | Display Text | Color | Test Items | Pass/Fail | Notes |
|---|--------|--------------|-------|------------|-----------|-------|
| 2.1.1 | GREEN | "OK" | Green | Button selectable, submits correctly | | |
| 2.1.2 | AMBER | "Not Great" | Amber | Button selectable, submits correctly | | |
| 2.1.3 | RED | "Struggling" | Red | Button selectable, triggers alerts | | |

### 2.2 Check-In Actions

| # | Action | Test Items | Pass/Fail | Notes |
|---|--------|------------|-----------|-------|
| 2.2.1 | Submit check-in | Status saved to database | | |
| 2.2.2 | Submit check-in | Timestamp updated | | |
| 2.2.3 | Submit check-in | Redirects to home after submit | | |
| 2.2.4 | Add optional note | Text input works | | |
| 2.2.5 | Add optional note | Note saved and displayed | | |
| 2.2.6 | Add photo | File picker opens | | |
| 2.2.7 | Add photo | Preview shows selected image | | |
| 2.2.8 | Add photo | HEIC format converts automatically | | |
| 2.2.9 | Add photo | Photo saved with check-in | | |
| 2.2.10 | View history | Timeline shows past check-ins | | |
| 2.2.11 | View history | Correct statuses and timestamps | | |
| 2.2.12 | Support panel | Shows after RED check-in | | |
| 2.2.13 | Support panel | Helpline links work | | |

---

## 3. FEED & CONNECTIONS

### 3.1 Feed Features

| # | Feature | Test Items | Pass/Fail | Notes |
|---|---------|------------|-----------|-------|
| 3.1.1 | View feed | All connections' check-ins visible | | |
| 3.1.2 | Status colors | Green/Amber/Red display correctly | | |
| 3.1.3 | Timestamps | Relative time format ("2 hours ago") | | |
| 3.1.4 | "Care" reaction | Heart button clickable | | |
| 3.1.5 | "Care" reaction | Sends notification to user | | |
| 3.1.6 | Check-in details | Tap card opens modal | | |
| 3.1.7 | Check-in details | Notes visible in modal | | |
| 3.1.8 | Check-in details | Photo visible in modal | | |
| 3.1.9 | Pull to refresh | Feed reloads with latest data | | |
| 3.1.10 | Loading state | Skeleton shows while loading | | |
| 3.1.11 | Empty state | Message when no connections | | |

### 3.2 Connection Management

| # | Feature | Test Items | Pass/Fail | Notes |
|---|---------|------------|-----------|-------|
| 3.2.1 | View connections | All accepted connections listed | | |
| 3.2.2 | Search connections | Filters by name | | |
| 3.2.3 | Search connections | Hides pending/awaiting sections | | |
| 3.2.4 | Connection card | Shows name and avatar | | |
| 3.2.5 | Connection card | Shows last check-in status | | |
| 3.2.6 | Connection card | Bell icon when alerts enabled | | |
| 3.2.7 | Connection menu | 3-dot menu opens | | |
| 3.2.8 | Remove connection | Confirmation dialog appears | | |
| 3.2.9 | Remove connection | Connection deleted after confirm | | |

### 3.3 Connection Statuses

| # | Status | Expected Behavior | Pass/Fail | Notes |
|---|--------|-------------------|-----------|-------|
| 3.3.1 | PENDING | Shows in "Pending Requests" | | |
| 3.3.2 | ACCEPTED | Shows in main connections list | | |
| 3.3.3 | DECLINED | Removed from all lists | | |

---

## 4. INVITES & ONBOARDING

### 4.1 Invite Existing User (Has Account)

| # | Step | Test Items | Pass/Fail | Notes |
|---|------|------------|-----------|-------|
| 4.1.1 | Enter mobile | System detects existing user | | |
| 4.1.2 | Connection created | Status is PENDING | | |
| 4.1.3 | SMS sent | "wants to connect" message | | |
| 4.1.4 | Target user logs in | Sees pending request | | |
| 4.1.5 | Accept request | Connection becomes ACCEPTED | | |
| 4.1.6 | Decline request | Connection removed | | |
| 4.1.7 | Remind button | Re-sends SMS | | |

### 4.2 Invite New User (Self-Paid)

| # | Step | Test Items | Pass/Fail | Notes |
|---|------|------------|-----------|-------|
| 4.2.1 | Enter mobile & name | pendingInvite created | | |
| 4.2.2 | SMS sent | Contains invite link | | |
| 4.2.3 | Click invite link | Welcome page loads | | |
| 4.2.4 | Welcome page | Shows inviter name and avatar | | |
| 4.2.5 | Accept invitation | Redirects to register | | |
| 4.2.6 | Complete registration | Account created | | |
| 4.2.7 | Verification | SMS code works | | |
| 4.2.8 | Plan selection | Monthly/Annual options shown | | |
| 4.2.9 | Stripe checkout | Redirects to payment | | |
| 4.2.10 | Payment complete | Subscription ACTIVE | | |
| 4.2.11 | Connection created | Auto-connected to inviter | | |

### 4.3 Invite New User (Sponsored)

| # | Step | Test Items | Pass/Fail | Notes |
|---|------|------------|-----------|-------|
| 4.3.1 | Sponsor checks "I'll pay" | Consent checkbox appears | | |
| 4.3.2 | Sponsor selects plan | Monthly/Annual options | | |
| 4.3.3 | Sponsor without payment method | Error shown | | |
| 4.3.4 | Sponsor adds payment method | Setup session works | | |
| 4.3.5 | Invite sent | pendingInvite created | | |
| 4.3.6 | Sponsorship commitment | Database record created | | |
| 4.3.7 | Invitee clicks link | Welcome page shows | | |
| 4.3.8 | Sponsor badge | "X is covering your subscription" | | |
| 4.3.9 | Invitee registers | No payment required | | |
| 4.3.10 | Subscription created | Payer type is SPONSOR | | |

### 4.4 Awaiting Sections

| # | Section | Test Items | Pass/Fail | Notes |
|---|---------|------------|-----------|-------|
| 4.4.1 | Awaiting Acceptance | Shows sent requests (existing users) | | |
| 4.4.2 | Awaiting Acceptance | Count is accurate | | |
| 4.4.3 | Awaiting Acceptance | Remind button works | | |
| 4.4.4 | Invited - Awaiting Registration | Shows pendingInvites (new users) | | |
| 4.4.5 | Invited - Awaiting Registration | Count is accurate | | |
| 4.4.6 | Invited - Awaiting Registration | Resend button works | | |
| 4.4.7 | Search active | Both sections hidden | | |

---

## 5. NOTIFICATIONS & ALERTS

### 5.1 Notification Types

| # | Type | Channel | Trigger | Test Items | Pass/Fail | Notes |
|---|------|---------|---------|------------|-----------|-------|
| 5.1.1 | DAILY_REMINDER | SMS | Scheduled time | User receives at set time | | |
| 5.1.2 | DAILY_REMINDER | In-App | Scheduled time | Notification appears in inbox | | |
| 5.1.3 | MISSED_CHECKIN | SMS | No check-in 48+ hours | Connections notified | | |
| 5.1.4 | MISSED_CHECKIN | In-App | No check-in 48+ hours | Notification appears | | |
| 5.1.5 | RED_ALERT | SMS | RED check-in | Subscribed connections notified | | |
| 5.1.6 | RED_ALERT | In-App | RED check-in | Notification appears | | |
| 5.1.7 | RED_ALERT | SMS | Content says "struggling" | | |
| 5.1.8 | CARE_REACTION | In-App | Someone sends Care | User notified | | |
| 5.1.9 | CONNECTION_REQUEST | SMS | New request | Target user notified | | |
| 5.1.10 | CONNECTION_ACCEPTED | In-App | Request accepted | Requester notified | | |

### 5.2 SMS Messages

| # | Type | Message Contains | Test Items | Pass/Fail | Notes |
|---|------|------------------|------------|-----------|-------|
| 5.2.1 | VERIFY | 6-digit code | Code in message, works for login | | |
| 5.2.2 | INVITE | Join link + inviter name | Link works, opens welcome page | | |
| 5.2.3 | CONNECTION_REQUEST | "wants to connect" + app link | Link works | | |
| 5.2.4 | REMINDER | "Time for check-in" | Sent at scheduled time | | |
| 5.2.5 | RED_ALERT | "is struggling" | Sent only to subscribers | | |
| 5.2.6 | CARE | "sent you care" | Received after Care reaction | | |
| 5.2.7 | TEMP_PASSWORD | Temporary password | Password works for login | | |

### 5.3 In-App Notification Inbox

| # | Feature | Test Items | Pass/Fail | Notes |
|---|---------|------------|-----------|-------|
| 5.3.1 | Bell icon | Visible in header | | |
| 5.3.2 | Unread badge | Shows count of unread | | |
| 5.3.3 | Open inbox | Notification list appears | | |
| 5.3.4 | Notification list | All notifications shown | | |
| 5.3.5 | Mark as read | Tap marks individual read | | |
| 5.3.6 | Badge updates | Count decreases after reading | | |
| 5.3.7 | Timestamps | Relative time format | | |
| 5.3.8 | Empty state | Message when no notifications | | |

### 5.4 Alert Subscriptions

| # | Feature | Test Items | Pass/Fail | Notes |
|---|---------|------------|-----------|-------|
| 5.4.1 | Default opt-in | New connections subscribed by default | | |
| 5.4.2 | Toggle in privacy settings | Can enable/disable per connection | | |
| 5.4.3 | Bell indicator | Shows on connection card when active | | |
| 5.4.4 | Unsubscribed | No RED alert sent to this user | | |
| 5.4.5 | Re-subscribed | RED alerts resume | | |

---

## 6. BILLING & SUBSCRIPTIONS

### 6.1 Subscription Plans

| # | Plan | Price | Test Items | Pass/Fail | Notes |
|---|------|-------|------------|-----------|-------|
| 6.1.1 | MONTHLY_2 | £2/month | Shown in plan selector | | |
| 6.1.2 | MONTHLY_2 | £2/month | Checkout works | | |
| 6.1.3 | ANNUAL_20 | £20/year | Shown in plan selector | | |
| 6.1.4 | ANNUAL_20 | £20/year | Savings displayed ("save £4") | | |
| 6.1.5 | ANNUAL_20 | £20/year | Default selection | | |

### 6.2 Subscription Statuses

| # | Status | Expected Behavior | Pass/Fail | Notes |
|---|--------|-------------------|-----------|-------|
| 6.2.1 | TRIALING | Shows "Trial" badge | | |
| 6.2.2 | TRIALING | 7-day countdown accurate | | |
| 6.2.3 | ACTIVE | Shows "Active" status | | |
| 6.2.4 | ACTIVE | No restrictions on features | | |
| 6.2.5 | PAST_DUE | Shows payment failed message | | |
| 6.2.6 | CANCELED | Shows cancellation date | | |
| 6.2.7 | EXPIRED | Shows expired message | | |

### 6.3 Payer Types

| # | Type | Expected Behavior | Pass/Fail | Notes |
|---|------|-------------------|-----------|-------|
| 6.3.1 | SELF | Shows "Your subscription" | | |
| 6.3.2 | SPONSOR | Shows sponsor name | | |

### 6.4 Billing Flows

| # | Flow | Test Items | Pass/Fail | Notes |
|---|------|------------|-----------|-------|
| 6.4.1 | Self-paid checkout | Stripe page loads | | |
| 6.4.2 | Self-paid checkout | Test card payment works | | |
| 6.4.3 | Self-paid checkout | Success redirect to home | | |
| 6.4.4 | Self-paid checkout | Subscription created in database | | |
| 6.4.5 | Sponsored signup | No payment form shown | | |
| 6.4.6 | Sponsored signup | Subscription auto-created | | |
| 6.4.7 | Add payment method | Setup session opens | | |
| 6.4.8 | Add payment method | Card saved to Stripe | | |
| 6.4.9 | View subscription | Status in settings accurate | | |
| 6.4.10 | Cancel subscription | Confirmation dialog | | |
| 6.4.11 | Cancel subscription | Stripe subscription cancelled | | |
| 6.4.12 | Cancel subscription | Status updates to CANCELED | | |
| 6.4.13 | Webhook processing | Stripe events update database | | |

---

## 7. USER ACCOUNT

### 7.1 Registration Flow

| # | Step | Test Items | Pass/Fail | Notes |
|---|------|------------|-----------|-------|
| 7.1.1 | Mobile input | Format validation works | | |
| 7.1.2 | Mobile input | Availability check (real-time) | | |
| 7.1.3 | Mobile input | "Already registered" error | | |
| 7.1.4 | Next button | Proceeds to verification | | |
| 7.1.5 | Verification code | SMS sent | | |
| 7.1.6 | Verification code | 6-digit input works | | |
| 7.1.7 | Verification code | Correct code accepted | | |
| 7.1.8 | Verification code | Wrong code rejected | | |
| 7.1.9 | Resend code | New SMS sent | | |
| 7.1.10 | Password creation | Strength indicator shows | | |
| 7.1.11 | Password creation | Confirm password matches | | |
| 7.1.12 | Name entry | First/last name inputs | | |
| 7.1.13 | Avatar upload | Image picker opens | | |
| 7.1.14 | Avatar upload | Preview shows | | |
| 7.1.15 | Country selection | Dropdown works | | |
| 7.1.16 | Terms checkbox | Required to proceed | | |
| 7.1.17 | Complete | Account created in database | | |
| 7.1.18 | Complete | Redirects to onboarding/home | | |

### 7.2 Login Flow

| # | Feature | Test Items | Pass/Fail | Notes |
|---|---------|------------|-----------|-------|
| 7.2.1 | Mobile/username | Both formats accepted | | |
| 7.2.2 | Password | Secure input (masked) | | |
| 7.2.3 | Sign in button | Authenticates user | | |
| 7.2.4 | Correct credentials | Redirects to home | | |
| 7.2.5 | Wrong password | Error message shown | | |
| 7.2.6 | Session | Persists in localStorage | | |
| 7.2.7 | Temp password | Forces password reset | | |

### 7.3 Password Reset Flow

| # | Step | Test Items | Pass/Fail | Notes |
|---|------|------------|-----------|-------|
| 7.3.1 | Forgot password link | Opens forgot password page | | |
| 7.3.2 | Enter mobile | Lookup finds user | | |
| 7.3.3 | Send temp password | SMS sent | | |
| 7.3.4 | Login with temp | Forced to reset | | |
| 7.3.5 | Set new password | Validation works | | |
| 7.3.6 | Save new password | Can login with new password | | |

### 7.4 Profile Management

| # | Feature | Test Items | Pass/Fail | Notes |
|---|---------|------------|-----------|-------|
| 7.4.1 | Edit name | Fields pre-populated | | |
| 7.4.2 | Edit name | Changes saved | | |
| 7.4.3 | Change avatar | New image uploaded | | |
| 7.4.4 | Change avatar | Preview updates | | |
| 7.4.5 | Update country | Selection saved | | |

### 7.5 Account Deletion

| # | Step | Test Items | Pass/Fail | Notes |
|---|------|------------|-----------|-------|
| 7.5.1 | Navigate | Settings > Danger Zone | | |
| 7.5.2 | Delete button | Confirmation dialog appears | | |
| 7.5.3 | Confirm delete | Stripe subscription cancelled | | |
| 7.5.4 | Confirm delete | All user data removed | | |
| 7.5.5 | Confirm delete | Redirects to login | | |
| 7.5.6 | Verify deleted | Cannot login with old credentials | | |

---

## 8. SETTINGS & PREFERENCES

### 8.1 Notification Settings

| # | Setting | Test Items | Pass/Fail | Notes |
|---|---------|------------|-----------|-------|
| 8.1.1 | Daily reminder toggle | Can enable/disable | | |
| 8.1.2 | Daily reminder toggle | Setting persists after reload | | |
| 8.1.3 | Reminder time | Time picker works | | |
| 8.1.4 | Reminder time | Selected time saved | | |
| 8.1.5 | SMS notifications | Toggle works | | |
| 8.1.6 | In-app notifications | Toggle works | | |

### 8.2 Privacy Settings

| # | Setting | Test Items | Pass/Fail | Notes |
|---|---------|------------|-----------|-------|
| 8.2.1 | Connection list | All connections shown | | |
| 8.2.2 | Alert toggle | Per-connection control | | |
| 8.2.3 | Toggle on | Bell icon appears on card | | |
| 8.2.4 | Toggle off | Bell icon removed | | |
| 8.2.5 | Default state | New connections are ON | | |

### 8.3 Display Settings

| # | Setting | Test Items | Pass/Fail | Notes |
|---|---------|------------|-----------|-------|
| 8.3.1 | Theme toggle | Light/Dark switch works | | |
| 8.3.2 | Theme toggle | Visual change immediate | | |
| 8.3.3 | Theme persistence | Survives page reload | | |
| 8.3.4 | Theme persistence | Survives logout/login | | |

---

## 9. ADMIN PANEL

### 9.1 Dashboard Stats

| # | Stat | Test Items | Pass/Fail | Notes |
|---|------|------------|-----------|-------|
| 9.1.1 | Total users | Accurate count | | |
| 9.1.2 | Active subscriptions | Accurate count | | |
| 9.1.3 | Check-ins today | Accurate count | | |
| 9.1.4 | SMS sent this month | Accurate count | | |

### 9.2 User Management (Users Tab)

| # | Feature | Test Items | Pass/Fail | Notes |
|---|---------|------------|-----------|-------|
| 9.2.1 | User list | All users displayed | | |
| 9.2.2 | User search | Filters by name | | |
| 9.2.3 | User search | Filters by mobile | | |
| 9.2.4 | User details | Shows user info | | |
| 9.2.5 | User details | Shows subscription status | | |
| 9.2.6 | Delete user | Confirmation dialog | | |
| 9.2.7 | Delete user | Cascading delete works | | |

### 9.3 Alert Management (Alerts Tab)

| # | Feature | Test Items | Pass/Fail | Notes |
|---|---------|------------|-----------|-------|
| 9.3.1 | Notification rules list | All rules shown | | |
| 9.3.2 | Enable/disable rule | Toggle works | | |
| 9.3.3 | Daily reminder time | Time picker works | | |
| 9.3.4 | Missed check-in threshold | Hours input works | | |
| 9.3.5 | Notification logs | Recent deliveries shown | | |
| 9.3.6 | Manual trigger | Test button works | | |

### 9.4 System (System Tab)

| # | Feature | Test Items | Pass/Fail | Notes |
|---|---------|------------|-----------|-------|
| 9.4.1 | Scheduler status | Shows running/stopped | | |
| 9.4.2 | Recent jobs | List with timestamps | | |
| 9.4.3 | SMS quota | Usage count displayed | | |

---

## 10. COMMUNITIES (ORGANISATION TAB)

| # | Feature | Test Items | Pass/Fail | Notes |
|---|---------|------------|-----------|-------|
| 10.1 | Communities list | Joined communities shown | | |
| 10.2 | Join via code | Code input works | | |
| 10.3 | Join via code | Invalid code error | | |
| 10.4 | Join via code | Adds to community | | |
| 10.5 | Community members | Member list visible | | |
| 10.6 | Community feed | Members' check-ins shown | | |
| 10.7 | Leave community | Confirmation dialog | | |
| 10.8 | Leave community | Removes membership | | |

---

## 11. HELPLINES

| # | Feature | Test Items | Pass/Fail | Notes |
|---|---------|------------|-----------|-------|
| 11.1 | Helplines list | All entries displayed | | |
| 11.2 | Country filter | Filter dropdown works | | |
| 11.3 | Country filter | Filters results correctly | | |
| 11.4 | Helpline card | Name visible | | |
| 11.5 | Helpline card | Number visible | | |
| 11.6 | Helpline card | Description visible | | |
| 11.7 | Quick-call button | Opens phone dialer | | |

---

## 12. BACKGROUND JOBS (SCHEDULER)

| # | Job | Test Items | Pass/Fail | Notes |
|---|-----|------------|-----------|-------|
| 12.1 | Daily reminder | Runs at scheduled time | | |
| 12.2 | Daily reminder | Sends to opted-in users | | |
| 12.3 | Daily reminder | Respects user's timezone | | |
| 12.4 | Missed check-in | Detects 48+ hours gap | | |
| 12.5 | Missed check-in | Notifies connections | | |
| 12.6 | Red alert | Triggers on RED check-in | | |
| 12.7 | Red alert | Only to subscribed connections | | |
| 12.8 | Red alert | Uses "struggling" in message | | |

---

## 13. ERROR STATES & EDGE CASES

| # | Scenario | Expected Behavior | Pass/Fail | Notes |
|---|----------|-------------------|-----------|-------|
| 13.1 | Invalid mobile format | Validation error shown | | |
| 13.2 | Mobile already registered | Error + redirect to login | | |
| 13.3 | Wrong password (3x) | Account not locked (or locked?) | | |
| 13.4 | Expired invite link | "Invite not found" page | | |
| 13.5 | Invalid invite ID | Error page with option to register | | |
| 13.6 | Network failure | Error toast shown | | |
| 13.7 | Network failure | Retry option available | | |
| 13.8 | Invalid verification code | Error message shown | | |
| 13.9 | Expired verification code | Resend option available | | |
| 13.10 | Stripe payment failure | Error shown on return | | |
| 13.11 | Stripe payment cancelled | Redirects correctly | | |
| 13.12 | SMS delivery failure | Fallback message shown | | |
| 13.13 | Session expired | Redirects to login | | |
| 13.14 | Invalid file upload | Error (wrong format) | | |
| 13.15 | File too large | Error (size limit) | | |
| 13.16 | Protected route unauthenticated | Redirects to login | | |
| 13.17 | Admin route non-admin | Access denied | | |
| 13.18 | Invite yourself | Error "cannot invite yourself" | | |
| 13.19 | Duplicate connection request | Error or reminder sent | | |

---

## 14. MOBILE/PWA FEATURES

| # | Feature | Test Items | Pass/Fail | Notes |
|---|---------|------------|-----------|-------|
| 14.1 | Add to home screen | PWA install prompt works | | |
| 14.2 | Home screen icon | App icon displays | | |
| 14.3 | Offline indicator | Shows when offline | | |
| 14.4 | Touch targets | Min 44px on all buttons | | |
| 14.5 | Responsive - Mobile | Works on phone screens | | |
| 14.6 | Responsive - Tablet | Works on tablet screens | | |
| 14.7 | Bottom navigation | Fixed at bottom | | |
| 14.8 | Bottom navigation | All 5 tabs accessible | | |
| 14.9 | Scroll behavior | Smooth scrolling | | |
| 14.10 | Keyboard | Doesn't overlap inputs | | |

---

## 15. ACCESSIBILITY

| # | Feature | Test Items | Pass/Fail | Notes |
|---|---------|------------|-----------|-------|
| 15.1 | Color contrast | Meets WCAG standards | | |
| 15.2 | Font size | Readable for elderly users | | |
| 15.3 | Button size | Large touch targets (min-h-24 on check-in) | | |
| 15.4 | Screen reader | Labels on interactive elements | | |
| 15.5 | Focus indicators | Visible on keyboard nav | | |

---

## Test Environment Setup

### Prerequisites
- [ ] Stripe test keys configured
- [ ] SMS sandbox/test mode enabled
- [ ] Test user accounts created
- [ ] Admin account available
- [ ] Multiple devices/browsers ready

### Test Data Needed
- [ ] User 1: Regular user (self-paid subscription)
- [ ] User 2: Sponsored user
- [ ] User 3: Sponsor (has payment method)
- [ ] User 4: Admin user
- [ ] User 5: New unregistered mobile number
- [ ] Valid test card: 4242 4242 4242 4242

---

## Sign-Off

| Role | Name | Date | Signature |
|------|------|------|-----------|
| Tester | | | |
| Developer | | | |
| Product Owner | | | |

---

**Total Test Cases:** 270+  
**Estimated Testing Time:** 5-7 hours (full regression)
