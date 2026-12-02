import puppeteer from 'puppeteer';
import path from 'path';
import fs from 'fs';
import { execSync } from 'child_process';

const BASE_URL = process.env.SCREENSHOT_URL || 'http://localhost:5000';
const SCREENSHOT_DIR = path.join(process.cwd(), 'screenshots');

const MOCK_USER = {
  id: "screenshot-user-001",
  username: "demo_user",
  firstName: "Sarah",
  lastName: "Mitchell",
  mobile: "+447700900001",
  email: "sarah@example.com",
  dateOfBirth: "1990-03-15",
  country: "UK",
  role: "INDIVIDUAL",
  mobileVerified: true,
  avatarUrl: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const PUBLIC_PAGES = [
  { name: 'login', path: '/login' },
  { name: 'register', path: '/register' },
  { name: 'forgot-password', path: '/forgot-password' },
  { name: 'welcome-invite', path: '/welcome-invite/demo-invite-123' },
  { name: 'not-found', path: '/some-page-that-does-not-exist' },
];

const PROTECTED_PAGES = [
  { name: 'home', path: '/home' },
  { name: 'check-in', path: '/check-in' },
  { name: 'feed', path: '/feed' },
  { name: 'communities', path: '/communities' },
  { name: 'connections', path: '/connections' },
  { name: 'helplines', path: '/helplines' },
  { name: 'settings', path: '/settings' },
  { name: 'privacy-settings', path: '/privacy-settings' },
  { name: 'invite', path: '/invite' },
  { name: 'edit-profile', path: '/edit-profile' },
  { name: 'help', path: '/help' },
  { name: 'onboarding', path: '/onboarding' },
  { name: 'verify', path: '/verify' },
  { name: 'reset-password', path: '/reset-password' },
];

const ADMIN_USER = {
  id: "admin-user-001",
  username: "admin_user",
  firstName: "Admin",
  lastName: "User",
  mobile: "+447700900002",
  email: "admin@example.com",
  dateOfBirth: "1985-01-01",
  country: "UK",
  role: "ADMIN",
  mobileVerified: true,
  avatarUrl: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

function findChromiumPath(): string | undefined {
  if (process.env.CHROMIUM_PATH) {
    return process.env.CHROMIUM_PATH;
  }
  
  try {
    const chromiumPath = execSync('which chromium', { encoding: 'utf-8' }).trim();
    if (chromiumPath && fs.existsSync(chromiumPath)) {
      return chromiumPath;
    }
  } catch {}
  
  try {
    const chromePath = execSync('which google-chrome', { encoding: 'utf-8' }).trim();
    if (chromePath && fs.existsSync(chromePath)) {
      return chromePath;
    }
  } catch {}
  
  return undefined;
}

async function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

async function takeScreenshot(page: puppeteer.Page, name: string) {
  const filepath = path.join(SCREENSHOT_DIR, `${name}.png`);
  await page.screenshot({ path: filepath, fullPage: true });
  console.log(`  Captured: ${name}.png`);
}

async function waitForPageLoad(page: puppeteer.Page) {
  await page.waitForNetworkIdle({ timeout: 10000 }).catch(() => {});
  await new Promise(resolve => setTimeout(resolve, 500));
}

async function injectAuth(page: puppeteer.Page) {
  await page.evaluate((user) => {
    localStorage.setItem('cc_user', JSON.stringify(user));
  }, MOCK_USER);
}

async function main() {
  console.log('='.repeat(50));
  console.log('CC Wellbeing - Screenshot Capture Tool');
  console.log('='.repeat(50));
  console.log(`\nTarget URL: ${BASE_URL}`);
  console.log(`Output folder: ${SCREENSHOT_DIR}\n`);
  
  await ensureDir(SCREENSHOT_DIR);

  const chromiumPath = findChromiumPath();
  console.log(`Browser: ${chromiumPath || 'Puppeteer bundled Chrome'}\n`);

  const launchOptions: puppeteer.PuppeteerLaunchOptions = {
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu', '--disable-dev-shm-usage']
  };
  
  if (chromiumPath) {
    launchOptions.executablePath = chromiumPath;
  }

  const browser = await puppeteer.launch(launchOptions);
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844 });

  console.log('--- Public Pages (before login) ---\n');
  for (const { name, path: pagePath } of PUBLIC_PAGES) {
    try {
      await page.goto(`${BASE_URL}${pagePath}`, { waitUntil: 'networkidle0', timeout: 30000 });
      await waitForPageLoad(page);
      await takeScreenshot(page, name);
    } catch (error) {
      console.error(`  Failed to capture ${name}:`, error);
    }
  }

  console.log('\n--- Injecting Authentication ---\n');
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle0', timeout: 30000 });
  await injectAuth(page);
  console.log('  Auth token injected into localStorage');
  
  await page.goto(`${BASE_URL}/home`, { waitUntil: 'networkidle0', timeout: 30000 });
  await waitForPageLoad(page);
  
  const currentUrl = page.url();
  if (currentUrl.includes('/home')) {
    console.log('  Authentication successful - navigated to home\n');
  } else {
    console.log(`  Warning: Redirected to ${currentUrl}\n`);
  }

  console.log('--- Protected Pages (logged in) ---\n');
  for (const { name, path: pagePath } of PROTECTED_PAGES) {
    try {
      await page.goto(`${BASE_URL}${pagePath}`, { waitUntil: 'networkidle0', timeout: 30000 });
      await waitForPageLoad(page);
      
      const url = page.url();
      if (url.includes('/login') && !pagePath.includes('/login')) {
        console.log(`  ${name}: Auth lost, re-injecting...`);
        await injectAuth(page);
        await page.goto(`${BASE_URL}${pagePath}`, { waitUntil: 'networkidle0', timeout: 30000 });
        await waitForPageLoad(page);
      }
      
      await takeScreenshot(page, name);
    } catch (error) {
      console.error(`  Failed to capture ${name}:`, error);
    }
  }

  console.log('\n--- Admin Pages ---\n');
  await page.evaluate((user) => {
    localStorage.setItem('cc_user', JSON.stringify(user));
  }, ADMIN_USER);
  console.log('  Switched to admin user');
  
  try {
    await page.goto(`${BASE_URL}/admin`, { waitUntil: 'networkidle0', timeout: 30000 });
    await waitForPageLoad(page);
    await takeScreenshot(page, 'admin');
  } catch (error) {
    console.error(`  Failed to capture admin:`, error);
  }

  await browser.close();
  
  console.log('\n' + '='.repeat(50));
  console.log('Screenshot capture complete!');
  console.log('='.repeat(50));
  
  const files = fs.readdirSync(SCREENSHOT_DIR).filter(f => f.endsWith('.png'));
  console.log(`\nTotal screenshots: ${files.length}`);
  console.log(`Location: ${SCREENSHOT_DIR}\n`);
  files.sort().forEach(f => console.log(`  - ${f}`));
}

main().catch(console.error);
