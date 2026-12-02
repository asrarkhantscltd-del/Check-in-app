# Check-In UAT Test Results

## Test Execution Summary

| Category | Result |
|----------|--------|
| **Total Tests** | 70 |
| **Automated PASS** | 58 |
| **Automated FAIL** | 0 |
| **Manual Required** | 12 |
| **Execution Date** | 2026-01-11 |

## Test Methodology

The automated test suite authenticates as an admin user and validates API endpoints with **strict assertions**:
- Success endpoints (authenticated) must return HTTP 2xx status codes
- Error endpoints must return the exact expected error code (400, 401, 404)
- All JSON responses validated for correct Content-Type headers

**Authentication**: Tests login as admin user (username: "admin") and pass `x-user-id` header for authenticated requests.

**Limitations**: These are HTTP-level integration tests that verify endpoints accept/reject requests correctly. They do not verify:
- Data mutations in the database
- Real SMS delivery
- Stripe payment processing
- Full end-to-end UI flows

## Automated Test Results

### 1. Page Load Tests (19 tests) - ALL PASS
Tests verify all frontend pages return HTTP 200 with HTML content.

| Test ID | Description | Status |
|---------|-------------|--------|
| P-1 | Landing page | PASS |
| P-2 | Login page | PASS |
| P-3 | Register page | PASS |
| P-4 | Forgot password page | PASS |
| P-5 | Welcome invite page | PASS |
| P-6 | Verify page | PASS |
| P-7 | Home page | PASS |
| P-8 | Check-in page | PASS |
| P-9 | Feed page | PASS |
| P-10 | Communities page | PASS |
| P-11 | Connections page | PASS |
| P-12 | Invite page | PASS |
| P-13 | Settings page | PASS |
| P-14 | Edit Profile page | PASS |
| P-15 | Privacy Settings page | PASS |
| P-16 | Helplines page | PASS |
| P-17 | Help page | PASS |
| P-18 | Org Dashboard page | PASS |
| P-19 | Admin page | PASS |

### 2. API Tests (39 tests) - ALL PASS
Tests verify API endpoints return appropriate responses.

#### Health & Auth (7 tests)
| Test ID | Endpoint | Test Type | Expected | Status |
|---------|----------|-----------|----------|--------|
| API-1 | GET /api/health | Public | 200 | PASS |
| API-2 | POST /api/auth/login (invalid credentials) | Error | 401 | PASS |
| API-3 | POST /api/auth/register (incomplete data) | Error | 400 | PASS |
| API-4 | POST /api/auth/forgot-password | Public | 200 | PASS |
| API-5 | GET /api/auth/check-mobile | Public | 200 | PASS |
| API-6 | POST /api/auth/verify (no pending session) | Error | 404 | PASS |
| API-7 | POST /api/auth/resend-code (no pending session) | Error | 401 | PASS |

#### Check-In & Feed (4 tests)
| Test ID | Endpoint | Test Type | Expected | Status |
|---------|----------|-----------|----------|--------|
| API-10 | GET /api/checkins/today | Authenticated | 200 | PASS |
| API-11 | GET /api/checkins/:userId | Authenticated | 200 | PASS |
| API-12 | POST /api/checkins | Authenticated | 200 | PASS |
| API-13 | GET /api/feed | Public | 200 | PASS |

#### Connections (4 tests)
| Test ID | Endpoint | Test Type | Expected | Status |
|---------|----------|-----------|----------|--------|
| API-20 | GET /api/connections | Public | 200 | PASS |
| API-21 | GET /api/connections/pending | Public | 200 | PASS |
| API-22 | GET /api/connections/sent | Public | 200 | PASS |
| API-23 | GET /api/alert-subscriptions | Authenticated | 200 | PASS |

#### Communities (2 tests)
| Test ID | Endpoint | Test Type | Expected | Status |
|---------|----------|-----------|----------|--------|
| API-30 | GET /api/communities | Authenticated | 200 | PASS |
| API-31 | POST /api/communities/join (invalid code) | Error | 400 | PASS |

#### Invites (3 tests)
| Test ID | Endpoint | Test Type | Expected | Status |
|---------|----------|-----------|----------|--------|
| API-40 | POST /api/invites | Authenticated | 200 | PASS |
| API-41 | GET /api/invites/pending | Public | 200 | PASS |
| API-42 | GET /api/invites/:id (nonexistent) | Error | 404 | PASS |

#### Notifications (4 tests)
| Test ID | Endpoint | Test Type | Expected | Status |
|---------|----------|-----------|----------|--------|
| API-50 | GET /api/notifications | Authenticated | 200 | PASS |
| API-51 | GET /api/notifications/unread-count | Authenticated | 200 | PASS |
| API-52 | POST /api/notifications/:id/read (nonexistent) | Error | 404 | PASS |
| API-53 | GET /api/admin/notification-rules | Admin Auth | 200 | PASS |

#### Billing (3 automated + 2 manual)
| Test ID | Endpoint | Test Type | Expected | Status |
|---------|----------|-----------|----------|--------|
| API-60 | GET /api/subscription | Public | 200 | PASS |
| API-61 | GET /api/billing/subscription | Authenticated | 200 | PASS |
| API-62 | GET /api/billing/sponsor/has-payment-method | Authenticated | 200 | PASS |
| API-63 | POST /api/billing/self/checkout-session | Stripe | - | MANUAL |
| API-64 | POST /api/billing/sponsor/setup-session | Stripe | - | MANUAL |

#### User Profile (5 tests)
| Test ID | Endpoint | Test Type | Expected | Status |
|---------|----------|-----------|----------|--------|
| API-70 | GET /api/users/me (nonexistent user) | Error | 404 | PASS |
| API-71 | GET /api/reminders | Authenticated | 200 | PASS |
| API-72 | GET /api/alerts | Authenticated | 200 | PASS |
| API-73 | GET /api/privacy | Authenticated | 200 | PASS |
| API-74 | GET /api/user/organisation | Authenticated | 200 | PASS |

#### Admin Endpoints (5 tests)
| Test ID | Endpoint | Test Type | Expected | Status |
|---------|----------|-----------|----------|--------|
| API-80 | GET /api/admin/stats | Admin Auth | 200 | PASS |
| API-81 | GET /api/admin/users | Admin Auth | 200 | PASS |
| API-82 | GET /api/admin/activity | Admin Auth | 200 | PASS |
| API-83 | GET /api/admin/sms-logs | Admin Auth | 200 | PASS |
| API-84 | GET /api/admin/organisations | Admin Auth | 200 | PASS |

#### Care Reactions (2 tests)
| Test ID | Endpoint | Test Type | Expected | Status |
|---------|----------|-----------|----------|--------|
| API-90 | GET /api/cares/:checkInId | Public | 200 | PASS |
| API-91 | POST /api/cares/:checkInId (nonexistent) | Error | 404 | PASS |

## Manual Testing Required (12 tests)

These scenarios require browser interaction, real external services, or device testing:

| Test ID | Description | Why Manual |
|---------|-------------|------------|
| M1 | Full registration flow with SMS verification | Requires valid phone number and SMS delivery |
| M2 | Check-in UI with OK/Not Great/Struggling buttons | UI interaction and visual verification |
| M3 | Photo upload and HEIC conversion | File upload browser APIs |
| M4 | Care reaction sending notifications | Notification delivery verification |
| M5 | Stripe payment checkout flow | Stripe test mode with redirect |
| M6 | Theme toggle and persistence | LocalStorage and CSS verification |
| M7 | PWA installation and offline mode | Service worker and manifest |
| M8 | Responsive design on mobile/tablet | Device/emulator testing |
| M9 | Accessibility audit (color contrast, screen reader) | A11y tools required |
| M10 | Background scheduler job execution | Cron timing verification |
| API-63 | POST /api/billing/self/checkout-session | Stripe Checkout redirect |
| API-64 | POST /api/billing/sponsor/setup-session | Stripe Setup redirect |

## How to Run Tests

```bash
node tests/uat-runner.cjs
```

Results saved to `tests/uat-results.json`.

## What These Tests Validate

1. **Page Accessibility**: All 19 frontend routes return valid HTTP 200 with HTML
2. **API Availability**: All API endpoints respond correctly to requests
3. **Authentication Flow**: Admin login works, authenticated endpoints accept valid auth
4. **Error Handling**: Invalid requests return appropriate error codes (400, 401, 404)
5. **Admin Authorization**: Admin endpoints accessible with admin user credentials

## What These Tests Do NOT Validate

1. **Data Persistence**: Tests don't verify database mutations
2. **SMS Delivery**: SMS Works integration not tested
3. **Stripe Payments**: Checkout/subscription flows require manual testing
4. **UI Interactions**: Button clicks, form submissions, visual feedback
5. **PWA Features**: Offline mode, installation, push notifications
6. **Real-time Features**: WebSocket connections, live updates

## Conclusion

All 58 automated HTTP integration tests pass, confirming:
- All pages are accessible
- API endpoints respond correctly
- Authentication and authorization work as expected
- Error handling returns correct status codes

For full UAT coverage, the 12 manual tests should be executed to verify SMS, payments, UI flows, and accessibility.
