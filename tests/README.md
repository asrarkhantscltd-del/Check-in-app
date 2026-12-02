# Community Management Tests

## Running Tests

```bash
npx tsx --test tests/community.test.ts
```

## Test Coverage

### Current Tests (Authorization Boundary Tests)
These tests verify that unauthorized access is properly rejected:

1. **Admin Route Authorization** - Verifies that unauthenticated and fake users cannot access admin endpoints
2. **Manager Invite Token** - Verifies that invalid tokens are rejected
3. **Community Feed Access Control** - Verifies that authentication is required for community data
4. **Community Join Flow** - Verifies that authentication is required and invalid links are rejected
5. **Community Detail Access** - Verifies that authentication is required for community details

### Full Integration Tests (Require Test Database)
For complete coverage including positive paths and visibility mode enforcement, the following scenarios need a test database with seeded data:

**Admin Authorization (Positive Path)**
- Create test admin user
- Verify admin can list communities
- Verify admin can create communities
- Verify admin can send manager invites

**Visibility Mode Enforcement**
- Create ADMIN_ONLY community with manager and regular members
- Create check-ins from multiple users
- Verify manager sees all check-ins
- Verify regular member only sees their own check-ins
- Verify member list is empty for non-managers

**Manager Invite Single-Use Token**
- Admin creates manager invite
- User A claims the invite successfully
- User A is now a manager
- User B attempts to claim the same invite
- Verify claim is rejected with "already claimed" error

**Community Membership Enforcement**
- User who is member of community A but not B
- Verify user can access community A feed
- Verify user cannot access community B feed

## Setting Up Full Integration Tests

To run full integration tests, you would need:

1. A test database that can be reset between test runs
2. A seeding script that creates:
   - Admin user (isAdmin: true)
   - Manager user (isAdmin: false)
   - Regular member user (isAdmin: false)
   - ADMIN_ONLY community with manager as MANAGER role
   - ALL_SEE_ALL community with all users as members
   - Check-ins from each user in each community

3. Environment variables:
   - `TEST_DATABASE_URL` - Separate test database
   - `TEST_ADMIN_ID` - ID of seeded admin user
   - `TEST_MANAGER_ID` - ID of seeded manager user
   - `TEST_MEMBER_ID` - ID of seeded regular member

4. After tests complete, the test database should be reset
