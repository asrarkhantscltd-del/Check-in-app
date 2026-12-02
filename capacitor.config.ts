import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.ccwellbeing.app',
  appName: 'Check-In App',
  webDir: 'dist/public',
  server: {
    androidScheme: 'https',
    iosScheme: 'https',
    allowNavigation: ['app.check-inapp.com', 'cc-madebyai.replit.app', '*.replit.app'],
  },
  plugins: {
    Camera: {},
    SplashScreen: {
      // Backstop only — the app hides the splash on first paint (hideSplashAfterPaint).
      // This ceiling just prevents a stuck splash if the web bundle fails to load.
      launchShowDuration: 4000,
      launchAutoHide: true,
      backgroundColor: '#ffffff',
      showSpinner: false,
      splashImmersive: true,
      splashFullScreen: true,
    },
    StatusBar: {
      style: 'LIGHT',
      backgroundColor: '#ffffff',
    },
  },
  ios: {
    contentInset: 'automatic',
    preferredContentMode: 'mobile',
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
