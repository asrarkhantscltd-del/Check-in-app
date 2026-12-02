# Check-In App - Mobile Build Guide

This document explains how to build iOS and Android versions of the Check-In App app using Capacitor.

## Prerequisites

### All Platforms
- Node.js 20 LTS or later
- npm 9 or later

### iOS (macOS only)
- macOS 13 (Ventura) or later
- Xcode 15 or later (from Mac App Store)
- Xcode Command Line Tools: `xcode-select --install`
- CocoaPods: `sudo gem install cocoapods`

### Android
- Android Studio (latest stable)
- JDK 17 or later
- Android SDK (API 34 recommended)
- Set `ANDROID_HOME` environment variable

## One-Time Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Generate iOS and Android projects:**
   ```bash
   npx cap add ios
   npx cap add android
   ```

3. **Set the API base URL for mobile builds (CRITICAL):**
   
   Phones and emulators cannot reach `localhost`. You MUST set this before every mobile build.
   
   **For Replit-hosted apps:** Use your published Replit app URL:
   ```bash
   export VITE_API_BASE_URL=https://your-app-name.replit.app
   ```
   
   **For staging/production:** Use your HTTPS API URL:
   ```bash
   export VITE_API_BASE_URL=https://staging-api.yourdomain.com
   ```
   
   **For local development:** Use your machine's local network IP (not localhost):
   ```bash
   export VITE_API_BASE_URL=http://192.168.1.100:5000
   ```
   
   > **Important:** This must be set every time before running `npm run build` for mobile.

## Development Loop

### Build and Sync

**Every time you change web code**, you must rebuild and sync:

1. **Set the API URL (if not already set):**
   ```bash
   export VITE_API_BASE_URL=https://your-app-name.replit.app
   ```

2. **Build and sync:**
   ```bash
   npm run build && npx cap sync
   ```

> **Remember:** Changes to the web app won't appear in the mobile shell until you rebuild and sync.

2. **Open in Xcode (iOS):**
   ```bash
   npx cap open ios
   ```

3. **Open in Android Studio (Android):**
   ```bash
   npx cap open android
   ```

### Running on Simulators/Emulators

**iOS Simulator:**
1. Open the project in Xcode
2. Select a simulator from the device dropdown
3. Click the Play button or press `Cmd+R`

**Android Emulator:**
1. Open the project in Android Studio
2. Create an AVD (Android Virtual Device) if you haven't already
3. Select the emulator and click Run

### Running on Physical Devices

**iOS Device:**
1. Connect your iPhone via USB
2. In Xcode, select your device from the dropdown
3. You may need to trust the developer certificate on your device:
   - Go to Settings > General > VPN & Device Management
   - Tap your developer certificate and tap "Trust"
4. Click Run

**Android Device:**
1. Enable Developer Options and USB Debugging on your device
2. Connect via USB
3. Select your device in Android Studio and click Run

## Updating the App

After making changes to the web app:

```bash
npm run build
npx cap sync
```

Then rebuild in Xcode or Android Studio.

## Release Builds

### iOS Release (App Store)

1. In Xcode, select "Any iOS Device" as the build target
2. Go to Product > Archive
3. Once archived, use the Organizer to validate and upload to App Store Connect

### Android Release (Play Store)

1. In Android Studio, go to Build > Generate Signed Bundle / APK
2. Choose "Android App Bundle" for Play Store distribution
3. Create or use an existing signing key
4. Upload the `.aab` file to Google Play Console

## App Icons and Splash Screens

To update app icons and splash screens:

1. Place your source images in the project (recommended sizes):
   - App icon: 1024x1024 PNG
   - Splash: 2732x2732 PNG (centered design)

2. Use Capacitor Assets plugin or generate manually:
   ```bash
   npx @capacitor/assets generate
   ```

3. Sync the changes:
   ```bash
   npx cap sync
   ```

## Troubleshooting

### Common Issues

**"localhost" doesn't work on device:**
- Set `VITE_API_BASE_URL` to your actual backend URL before building

**iOS build fails with signing error:**
- Open Xcode > Project Settings > Signing & Capabilities
- Set your development team and ensure certificates are valid

**Android build fails with SDK version error:**
- Check that your Android SDK is up to date
- Update `minSdkVersion` and `targetSdkVersion` in `android/app/build.gradle` if needed

**Camera permissions not working:**
- iOS: Check `Info.plist` has camera usage descriptions
- Android: Check `AndroidManifest.xml` has camera permissions

## Project Structure

```
/
├── capacitor.config.ts    # Capacitor configuration
├── ios/                   # iOS native project (Xcode)
├── android/               # Android native project (Android Studio)
├── dist/public/           # Built web app (webDir)
└── client/                # React source code
```

## Environment Variables

| Variable | Description | Example |
|----------|-------------|---------|
| `VITE_API_BASE_URL` | Backend API URL for mobile builds | `https://app.check-inapp.com` |

## Notes

- The app uses Capacitor's Camera plugin for native photo capture
- External links open in the system browser (Capacitor Browser plugin)
- Safe-area insets are handled for notched devices
