# Check-In App - App Store Checklist

This document contains the requirements and compliance checklist for submitting the Check-In App app to the Apple App Store and Google Play Store.

## Apple App Store (iOS)

### Required Information

| Item | Status | Value/Notes |
|------|--------|-------------|
| App Name | Required | Check-In App |
| Bundle ID | Required | com.ccwellbeing.app |
| Primary Category | Required | Health & Fitness or Lifestyle |
| Age Rating | Required | 4+ (no objectionable content) |
| Privacy Policy URL | **Required** | https://check-inapp.com/privacy |
| Support URL | Required | https://check-inapp.com/support |
| Marketing URL | Optional | https://check-inapp.com |

### Screenshots Required

- 6.7" iPhone (iPhone 15 Pro Max): 1290 x 2796 pixels
- 6.5" iPhone (iPhone 11 Pro Max): 1242 x 2688 pixels
- 5.5" iPhone (iPhone 8 Plus): 1242 x 2208 pixels
- iPad Pro 12.9" (optional): 2048 x 2732 pixels

Recommended screenshots:
1. Login/Welcome screen
2. Check-in selection (Green/Amber/Red)
3. Feed showing connections' check-ins
4. Connections list
5. Settings page
6. Helplines page

### App Privacy (Nutrition Labels)

**Data Collected:**

| Data Type | Collected | Linked to User | Used for Tracking |
|-----------|-----------|----------------|-------------------|
| Name | Yes | Yes | No |
| Phone Number | Yes | Yes | No |
| Photos | Yes (optional) | Yes | No |
| Health & Fitness (wellbeing status) | Yes | Yes | No |
| User Content (notes) | Yes | Yes | No |

**Data Use Purposes:**
- App Functionality
- Product Personalization

### Account Deletion Requirement

Apple requires apps with account creation to provide in-app account deletion.

**Status:** Implemented

The Settings page includes:
- "Delete account" option in the Danger Zone section
- Confirmation dialog requiring user to type "DELETE"
- API endpoint `DELETE /api/account` handles data removal

### Common Rejection Reasons to Avoid

1. **Login Issues:** Ensure login works reliably on first attempt
2. **Broken Links:** All links must work (privacy policy, support, etc.)
3. **Placeholder Content:** Remove any mock data or placeholder text
4. **Missing Privacy Policy:** Must have a publicly accessible privacy policy
5. **Permissions Without Context:** Camera permission has usage description
6. **Account Deletion:** Must be easily discoverable and functional

---

## Google Play Store (Android)

### Required Information

| Item | Status | Value/Notes |
|------|--------|-------------|
| App Name | Required | Check-In App |
| Package Name | Required | com.ccwellbeing.app |
| Category | Required | Health & Fitness |
| Content Rating | Required | Complete questionnaire |
| Privacy Policy URL | **Required** | https://check-inapp.com/privacy |
| Target SDK | Required | API 34 (Android 14) |
| Min SDK | Required | API 24 (Android 7.0) |

### Data Safety Form

**Data Types Collected:**

| Data Type | Collected | Shared | Required | Purpose |
|-----------|-----------|--------|----------|---------|
| Name | Yes | No | Yes | Account management |
| Phone number | Yes | No | Yes | Account management, notifications |
| Photos | Yes | No | No | App functionality |
| App activity | Yes | No | No | App functionality |

**Security Practices:**
- Data encrypted in transit: Yes (HTTPS)
- Data can be deleted: Yes (account deletion)

### Account Deletion Disclosure

Google requires apps to provide account deletion capability and disclose this in the Data Safety section.

**In-app deletion:** Available in Settings > Danger Zone > Delete account

**Web deletion (optional):** Consider adding a web form for users who can't access the app

### Permissions Required

| Permission | Reason | Required |
|------------|--------|----------|
| CAMERA | Take photos for check-ins | Optional |
| READ_EXTERNAL_STORAGE | Select existing photos | Optional |
| INTERNET | API communication | Yes |

### Common Rejection Reasons to Avoid

1. **Target SDK Too Low:** Must target at least API 33 for new apps
2. **Missing Privacy Policy:** Required for apps collecting personal data
3. **Incomplete Data Safety:** All collected data must be accurately disclosed
4. **Permissions Policy:** Request only permissions you actually use
5. **Deceptive Behaviour:** App must do what it says in the listing

---

## Pre-Submission Checklist

### General

- [ ] App runs without crashes on launch
- [ ] Login/registration flow works
- [ ] All features are functional
- [ ] No placeholder or test data visible
- [ ] Privacy policy is publicly accessible
- [ ] Support contact/URL is valid
- [ ] Account deletion works end-to-end

### iOS Specific

- [ ] App tested on iOS 15, 16, 17
- [ ] Works on iPhone SE (small screen)
- [ ] Works on iPhone 15 Pro Max (large screen)
- [ ] Safe areas handled for notched devices
- [ ] Camera permission includes usage description
- [ ] No private API usage

### Android Specific

- [ ] Target SDK is 34 or higher
- [ ] Works on Android 8 to 14
- [ ] Permissions are requested at runtime
- [ ] Back button behaviour is correct
- [ ] App works in portrait and landscape (or locks to portrait)

### Assets

- [ ] App icon meets size requirements (1024x1024)
- [ ] Screenshots for all required device sizes
- [ ] Short description (80 chars)
- [ ] Full description (4000 chars max)
- [ ] Feature graphic (Play Store): 1024 x 500

---

## Privacy Policy Requirements

Your privacy policy must include:

1. **What data is collected**
   - Name, phone number, email (optional)
   - Check-in status and notes
   - Photos (if uploaded)
   - Connections/relationships

2. **How data is used**
   - To provide the wellbeing check-in service
   - To notify connections of check-ins
   - To send SMS reminders (with consent)

3. **Data sharing**
   - Only shared with user's chosen connections
   - SMS sent via third-party provider (SMSWORKS)

4. **Data retention**
   - Stored until account deletion
   - Deleted upon user request

5. **User rights**
   - Right to access data
   - Right to delete account
   - Right to modify data

6. **Contact information**
   - Support email address
   - Data protection officer (if applicable)

---

## Post-Submission

### Expected Review Times

- **App Store:** 24-48 hours (typically)
- **Play Store:** 1-7 days (varies)

### If Rejected

1. Read the rejection reason carefully
2. Fix the specific issue mentioned
3. Resubmit with notes explaining the fix

### Version Updates

When updating the app:
1. Increment version number in capacitor.config.ts
2. Update version code in native projects
3. Write release notes describing changes
4. Submit for review
