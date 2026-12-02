import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Browser } from '@capacitor/browser';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';

export function isNativePlatform(): boolean {
  return Capacitor.isNativePlatform();
}

export function getPlatform(): string {
  return Capacitor.getPlatform();
}

export async function takePhoto(): Promise<{ dataUrl: string; blob: Blob } | null> {
  try {
    const image = await Camera.getPhoto({
      quality: 80,
      allowEditing: false,
      resultType: CameraResultType.DataUrl,
      source: CameraSource.Prompt,
      saveToGallery: false,
      correctOrientation: true,
    });

    if (!image.dataUrl) {
      return null;
    }

    const response = await fetch(image.dataUrl);
    const blob = await response.blob();

    return {
      dataUrl: image.dataUrl,
      blob,
    };
  } catch (error) {
    console.error('Camera error:', error);
    return null;
  }
}

/**
 * Initialize native plugins. Call once on app startup.
 */
export async function initNativePlugins(): Promise<void> {
  if (!isNativePlatform()) return;

  try {
    await StatusBar.setStyle({ style: Style.Light });
    if (getPlatform() === 'android') {
      await StatusBar.setBackgroundColor({ color: '#ffffff' });
    }
  } catch (e) {
    console.warn('StatusBar init failed:', e);
  }
}

/**
 * Hide the launch splash once the web UI has actually painted. Called after the
 * React tree renders so the splash stays up continuously until real content is on
 * screen — no white gap, and no second flash of the logo. The splash and the app's
 * first loading screen both show the centred logo on white, so fading the splash
 * out here reads as one continuous screen rather than two.
 */
let splashHidden = false;

/**
 * Fade out the launch splash. Call this once the app has something real to
 * show, not merely when React has painted: the first paint is a loading state,
 * and fading the splash into that reads as a second splash screen.
 */
export function hideSplashAfterPaint(): void {
  if (!isNativePlatform() || splashHidden) return;
  splashHidden = true;
  // Two frames guarantees the browser has committed a paint before we fade out.
  requestAnimationFrame(() => {
    requestAnimationFrame(async () => {
      try {
        await SplashScreen.hide({ fadeOutDuration: 250 });
      } catch (e) {
        console.warn('SplashScreen hide failed:', e);
      }
    });
  });
}

export async function openExternalLink(url: string): Promise<void> {
  if (isNativePlatform()) {
    await Browser.open({ url });
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}
