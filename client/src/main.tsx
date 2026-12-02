import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { initNativePlugins, hideSplashAfterPaint } from "./lib/capacitor";
import { configureRevenueCat } from "./lib/revenuecat";

// Initialize native plugins (status bar) on mobile
initNativePlugins();
// Configure the in-app purchase SDK early (no-op on web / without keys).
configureRevenueCat();

createRoot(document.getElementById("root")!).render(<App />);

// The splash is dismissed from inside the app once auth has resolved (see
// SplashGate in App.tsx), so it covers the loading state instead of fading out
// into it. This is only a backstop in case that never runs; capacitor.config's
// launchShowDuration caps it natively too.
setTimeout(hideSplashAfterPaint, 5000);
