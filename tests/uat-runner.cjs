const http = require('http');
const fs = require('fs');

const BASE_URL = 'http://localhost:5000';
const RESULTS = [];
let TEST_USER_ID = null;

function log(testId, status, notes = '') {
  const result = { id: testId, status, notes };
  RESULTS.push(result);
  const statusIcon = status === 'PASS' ? '✓' : status === 'FAIL' ? '✗' : '⚠';
  console.log(`[${statusIcon} ${status}] ${testId}: ${notes || 'OK'}`);
}

function httpRequest(method, url, body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const bodyStr = body ? JSON.stringify(body) : null;
    const options = {
      hostname: urlObj.hostname,
      port: urlObj.port || 80,
      path: urlObj.pathname + urlObj.search,
      method,
      headers: { 
        'Content-Type': 'application/json',
        ...(bodyStr ? { 'Content-Length': Buffer.byteLength(bodyStr) } : {}),
        ...headers 
      },
      timeout: 10000
    };
    const request = http.request(options, (response) => {
      let data = '';
      response.on('data', chunk => data += chunk);
      response.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(data); } catch (e) {}
        resolve({ status: response.statusCode, data, json: parsed, headers: response.headers, contentType: response.headers['content-type'] });
      });
    });
    request.on('error', reject);
    request.on('timeout', () => { request.destroy(); reject(new Error('Timeout')); });
    if (bodyStr) request.write(bodyStr);
    request.end();
  });
}

async function testPageLoads(route, testId, description) {
  try {
    const result = await httpRequest('GET', `${BASE_URL}${route}`);
    if (result.status === 200 && result.contentType && result.contentType.includes('text/html')) {
      log(testId, 'PASS', `${description} - HTTP 200, HTML returned`);
      return { pass: true, data: result.data };
    } else {
      log(testId, 'FAIL', `${description} - Status: ${result.status}, Type: ${result.contentType}`);
      return { pass: false };
    }
  } catch (error) {
    log(testId, 'FAIL', `${description} - ${error.message}`);
    return { pass: false };
  }
}

async function testAPIReturnsJSON(endpoint, testId, description, headers = {}) {
  try {
    const result = await httpRequest('GET', `${BASE_URL}${endpoint}`, null, headers);
    if (result.status === 200 && result.contentType && result.contentType.includes('application/json')) {
      log(testId, 'PASS', `${description} - HTTP 200, JSON returned`);
      return { pass: true, json: result.json };
    } else {
      log(testId, 'FAIL', `${description} - Status: ${result.status}, Type: ${result.contentType}`);
      return { pass: false };
    }
  } catch (error) {
    log(testId, 'FAIL', `${description} - ${error.message}`);
    return { pass: false };
  }
}

async function testAPIReturnsJSONAuth(endpoint, testId, description) {
  try {
    const headers = TEST_USER_ID ? { 'x-user-id': TEST_USER_ID } : {};
    const result = await httpRequest('GET', `${BASE_URL}${endpoint}`, null, headers);
    if (result.status === 200 && result.contentType && result.contentType.includes('application/json')) {
      log(testId, 'PASS', `${description} - HTTP 200, JSON returned`);
      return { pass: true, json: result.json };
    } else {
      log(testId, 'FAIL', `${description} - Status: ${result.status}, Type: ${result.contentType}`);
      return { pass: false };
    }
  } catch (error) {
    log(testId, 'FAIL', `${description} - ${error.message}`);
    return { pass: false };
  }
}

async function testAPISuccessAuth(method, endpoint, testId, description, body = null) {
  try {
    const headers = TEST_USER_ID ? { 'x-user-id': TEST_USER_ID } : {};
    const result = await httpRequest(method, `${BASE_URL}${endpoint}`, body, headers);
    const isJSON = result.contentType && result.contentType.includes('application/json');
    if (isJSON && result.status >= 200 && result.status < 300) {
      log(testId, 'PASS', `${description} - HTTP ${result.status}`);
      return { pass: true, status: result.status, json: result.json };
    } else if (!isJSON) {
      log(testId, 'FAIL', `${description} - not JSON (type: ${result.contentType})`);
      return { pass: false };
    } else {
      log(testId, 'FAIL', `${description} - Expected 2xx, got ${result.status}`);
      return { pass: false };
    }
  } catch (error) {
    log(testId, 'FAIL', `${description} - ${error.message}`);
    return { pass: false };
  }
}

async function testAPISuccess(method, endpoint, testId, description, body = null, headers = {}) {
  try {
    const result = await httpRequest(method, `${BASE_URL}${endpoint}`, body, headers);
    const isJSON = result.contentType && result.contentType.includes('application/json');
    if (isJSON && result.status >= 200 && result.status < 300) {
      log(testId, 'PASS', `${description} - HTTP ${result.status}`);
      return { pass: true, status: result.status, json: result.json };
    } else if (!isJSON) {
      log(testId, 'FAIL', `${description} - not JSON (type: ${result.contentType})`);
      return { pass: false };
    } else {
      log(testId, 'FAIL', `${description} - Expected 2xx, got ${result.status}`);
      return { pass: false };
    }
  } catch (error) {
    log(testId, 'FAIL', `${description} - ${error.message}`);
    return { pass: false };
  }
}

async function testAPIExpectsError(method, endpoint, testId, description, expectedStatus, body = null, headers = {}) {
  try {
    const result = await httpRequest(method, `${BASE_URL}${endpoint}`, body, headers);
    const isJSON = result.contentType && result.contentType.includes('application/json');
    if (isJSON && result.status === expectedStatus) {
      log(testId, 'PASS', `${description} - correctly returns ${result.status}`);
      return { pass: true, status: result.status, json: result.json };
    } else {
      log(testId, 'FAIL', `${description} - Expected ${expectedStatus}, got ${result.status}`);
      return { pass: false };
    }
  } catch (error) {
    log(testId, 'FAIL', `${description} - ${error.message}`);
    return { pass: false };
  }
}

async function setupTestUser() {
  console.log('\n=== SETUP: Authenticating admin user ===\n');
  
  const adminUsername = 'admin';
  const adminPassword = 'Admin123!';
  
  const loginResult = await httpRequest('POST', `${BASE_URL}/api/auth/login`, { mobile: adminUsername, password: adminPassword });
  
  if (loginResult.status === 200 && loginResult.json && loginResult.json.user) {
    TEST_USER_ID = loginResult.json.user.id;
    console.log(`Authenticated as admin user: ${TEST_USER_ID}`);
    return true;
  }
  
  console.log('Admin login failed. Testing unauthenticated endpoints only.');
  console.log(`Login response: ${loginResult.status} - ${JSON.stringify(loginResult.json)}`);
  TEST_USER_ID = 'test-user';
  return false;
}

async function runPageLoadTests() {
  console.log('\n=== SECTION 1: PAGE LOAD TESTS ===\n');

  await testPageLoads('/landing', 'P-1', 'Landing page');
  await testPageLoads('/login', 'P-2', 'Login page');
  await testPageLoads('/register', 'P-3', 'Register page');
  await testPageLoads('/forgot-password', 'P-4', 'Forgot password page');
  await testPageLoads('/welcome-invite/test-id', 'P-5', 'Welcome invite page');
  await testPageLoads('/verify', 'P-6', 'Verify page');
  await testPageLoads('/home', 'P-7', 'Home page');
  await testPageLoads('/check-in', 'P-8', 'Check-in page');
  await testPageLoads('/feed', 'P-9', 'Feed page');
  await testPageLoads('/communities', 'P-10', 'Communities page');
  await testPageLoads('/connections', 'P-11', 'Connections page');
  await testPageLoads('/invite', 'P-12', 'Invite page');
  await testPageLoads('/settings', 'P-13', 'Settings page');
  await testPageLoads('/edit-profile', 'P-14', 'Edit Profile page');
  await testPageLoads('/privacy-settings', 'P-15', 'Privacy Settings page');
  await testPageLoads('/helplines', 'P-16', 'Helplines page');
  await testPageLoads('/help', 'P-17', 'Help page');
  await testPageLoads('/org-dashboard', 'P-18', 'Org Dashboard page');
  await testPageLoads('/admin', 'P-19', 'Admin page');
}

async function runHealthAPITest() {
  console.log('\n=== SECTION 2: HEALTH API ===\n');
  await testAPIReturnsJSON('/api/health', 'API-1', 'GET /api/health');
}

async function runAuthAPITests() {
  console.log('\n=== SECTION 3: AUTH API TESTS ===\n');

  await testAPIExpectsError('POST', '/api/auth/login', 'API-2', 'POST /api/auth/login (invalid creds returns 401)', 401, { mobile: '+1234567890', password: 'wrong' });
  await testAPIExpectsError('POST', '/api/auth/register', 'API-3', 'POST /api/auth/register (missing fields returns 400)', 400, { mobile: '+1234567890' });
  await testAPISuccess('POST', '/api/auth/forgot-password', 'API-4', 'POST /api/auth/forgot-password', { mobile: '+1234567890' });
  await testAPISuccess('GET', '/api/auth/check-mobile?mobile=%2B1234567890', 'API-5', 'GET /api/auth/check-mobile');
  await testAPIExpectsError('POST', '/api/auth/verify', 'API-6', 'POST /api/auth/verify (no session returns 404)', 404, { code: '123456' }, { 'x-user-id': 'fake-user' });
  await testAPIExpectsError('POST', '/api/auth/resend-code', 'API-7', 'POST /api/auth/resend-code (no session returns 401)', 401, { mobile: '+1234567890' });
}

async function runCheckInAPITests() {
  console.log('\n=== SECTION 4: CHECK-IN API TESTS ===\n');

  await testAPIReturnsJSON('/api/checkins/today', 'API-10', 'GET /api/checkins/today');
  await testAPIReturnsJSON('/api/checkins/1', 'API-11', 'GET /api/checkins/:userId');
  await testAPISuccess('POST', '/api/checkins', 'API-12', 'POST /api/checkins (create check-in)', { status: 'GREEN' });
  await testAPIReturnsJSON('/api/feed', 'API-13', 'GET /api/feed');
}

async function runConnectionAPITests() {
  console.log('\n=== SECTION 5: CONNECTION API TESTS ===\n');

  await testAPIReturnsJSON('/api/connections', 'API-20', 'GET /api/connections');
  await testAPIReturnsJSON('/api/connections/pending', 'API-21', 'GET /api/connections/pending');
  await testAPIReturnsJSON('/api/connections/sent', 'API-22', 'GET /api/connections/sent');
  await testAPIReturnsJSONAuth('/api/alert-subscriptions', 'API-23', 'GET /api/alert-subscriptions (authenticated)');
}

async function runCommunityAPITests() {
  console.log('\n=== SECTION 6: COMMUNITY API TESTS ===\n');

  await testAPIReturnsJSONAuth('/api/communities', 'API-30', 'GET /api/communities (authenticated)');
  await testAPIExpectsError('POST', '/api/communities/join', 'API-31', 'POST /api/communities/join (invalid code returns 400)', 400, { code: 'INVALID_CODE_XYZ' }, TEST_USER_ID ? { 'x-user-id': TEST_USER_ID } : {});
}

async function runInviteAPITests() {
  console.log('\n=== SECTION 7: INVITE API TESTS ===\n');

  await testAPISuccessAuth('POST', '/api/invites', 'API-40', 'POST /api/invites (authenticated)', { name: 'Test Invitee', mobile: '07555123456', willPay: false });
  await testAPIReturnsJSON('/api/invites/pending', 'API-41', 'GET /api/invites/pending');
  await testAPIExpectsError('GET', '/api/invites/nonexistent-id', 'API-42', 'GET /api/invites/:inviteId (404 for missing)', 404);
}

async function runNotificationAPITests() {
  console.log('\n=== SECTION 8: NOTIFICATION API TESTS ===\n');

  await testAPIReturnsJSONAuth('/api/notifications', 'API-50', 'GET /api/notifications (authenticated)');
  await testAPIReturnsJSONAuth('/api/notifications/unread-count', 'API-51', 'GET /api/notifications/unread-count (authenticated)');
  await testAPIExpectsError('POST', '/api/notifications/99999/read', 'API-52', 'POST mark nonexistent notification (404)', 404, {}, TEST_USER_ID ? { 'x-user-id': TEST_USER_ID } : {});
  await testAPIReturnsJSONAuth('/api/admin/notification-rules', 'API-53', 'GET notification-rules (as admin)');
}

async function runBillingAPITests() {
  console.log('\n=== SECTION 9: BILLING API TESTS ===\n');

  await testAPIReturnsJSON('/api/subscription', 'API-60', 'GET /api/subscription');
  await testAPIReturnsJSONAuth('/api/billing/subscription', 'API-61', 'GET /api/billing/subscription (authenticated)');
  await testAPIReturnsJSONAuth('/api/billing/sponsor/has-payment-method', 'API-62', 'GET /api/billing/sponsor/has-payment-method (authenticated)');

  log('API-63', 'MANUAL', 'POST /api/billing/self/checkout-session (requires Stripe)');
  log('API-64', 'MANUAL', 'POST /api/billing/sponsor/setup-session (requires Stripe)');
}

async function runUserAPITests() {
  console.log('\n=== SECTION 10: USER API TESTS ===\n');

  await testAPIReturnsJSONAuth('/api/users/me', 'API-70', 'GET /api/users/me (authenticated)');
  await testAPIReturnsJSON('/api/reminders', 'API-71', 'GET /api/reminders');
  await testAPIReturnsJSON('/api/alerts', 'API-72', 'GET /api/alerts');
  await testAPIReturnsJSONAuth('/api/privacy', 'API-73', 'GET /api/privacy (authenticated)');
  await testAPIReturnsJSONAuth('/api/user/organisation', 'API-74', 'GET /api/user/organisation (authenticated)');
}

async function runAdminAPITests() {
  console.log('\n=== SECTION 11: ADMIN API TESTS (as admin user) ===\n');

  await testAPIReturnsJSONAuth('/api/admin/stats', 'API-80', 'GET /api/admin/stats (as admin)');
  await testAPIReturnsJSONAuth('/api/admin/users', 'API-81', 'GET /api/admin/users (as admin)');
  await testAPIReturnsJSONAuth('/api/admin/activity', 'API-82', 'GET /api/admin/activity (as admin)');
  await testAPIReturnsJSONAuth('/api/admin/sms-logs', 'API-83', 'GET /api/admin/sms-logs (as admin)');
  await testAPIReturnsJSONAuth('/api/admin/organisations', 'API-84', 'GET /api/admin/organisations (as admin)');
}

async function runCareReactionTests() {
  console.log('\n=== SECTION 12: CARE REACTION TESTS ===\n');

  await testAPIReturnsJSON('/api/cares/1', 'API-90', 'GET /api/cares/:checkInId');
  await testAPIExpectsError('POST', '/api/cares/nonexistent', 'API-91', 'POST /api/cares (404 for nonexistent)', 404, {}, TEST_USER_ID ? { 'x-user-id': TEST_USER_ID } : {});
}

async function runManualTestList() {
  console.log('\n=== MANUAL TESTING REQUIRED ===\n');
  console.log('The following functionality requires browser/manual testing:\n');
  
  const manualTests = [
    { id: 'M1', desc: 'Full registration flow with SMS verification' },
    { id: 'M2', desc: 'Check-in UI with OK/Not Great/Struggling buttons' },
    { id: 'M3', desc: 'Photo upload and HEIC conversion' },
    { id: 'M4', desc: 'Care reaction sending notifications' },
    { id: 'M5', desc: 'Stripe payment checkout flow' },
    { id: 'M6', desc: 'Theme toggle and persistence' },
    { id: 'M7', desc: 'PWA installation and offline mode' },
    { id: 'M8', desc: 'Responsive design on mobile/tablet' },
    { id: 'M9', desc: 'Accessibility audit (color contrast, screen reader)' },
    { id: 'M10', desc: 'Background scheduler job execution' }
  ];
  
  manualTests.forEach(t => {
    log(t.id, 'MANUAL', t.desc);
  });
}

async function main() {
  console.log('========================================');
  console.log('   CHECK-IN UAT AUTOMATED TEST SUITE');
  console.log('========================================');
  console.log(`Started: ${new Date().toISOString()}\n`);
  console.log('This suite validates API endpoints with strict assertions.\n');

  try {
    await setupTestUser();
    
    await runPageLoadTests();
    await runHealthAPITest();
    await runAuthAPITests();
    await runCheckInAPITests();
    await runConnectionAPITests();
    await runCommunityAPITests();
    await runInviteAPITests();
    await runNotificationAPITests();
    await runBillingAPITests();
    await runUserAPITests();
    await runAdminAPITests();
    await runCareReactionTests();
    await runManualTestList();

  } catch (error) {
    console.error('Test suite error:', error);
  }

  const passCount = RESULTS.filter(r => r.status === 'PASS').length;
  const failCount = RESULTS.filter(r => r.status === 'FAIL').length;
  const naCount = RESULTS.filter(r => r.status === 'N/A').length;
  const manualCount = RESULTS.filter(r => r.status === 'MANUAL').length;

  console.log('\n========================================');
  console.log('           TEST SUMMARY');
  console.log('========================================');
  console.log(`Total Tests: ${RESULTS.length}`);
  console.log(`Passed: ${passCount}`);
  console.log(`Failed: ${failCount}`);
  console.log(`N/A: ${naCount}`);
  console.log(`Manual Testing Required: ${manualCount}`);
  console.log('========================================\n');

  fs.writeFileSync('tests/uat-results.json', JSON.stringify({ 
    summary: { 
      total: RESULTS.length, 
      passed: passCount, 
      failed: failCount, 
      na: naCount,
      manual: manualCount
    },
    timestamp: new Date().toISOString(),
    note: 'Tests use strict assertions - success endpoints require 2xx, error endpoints require expected status',
    results: RESULTS 
  }, null, 2));

  console.log('Results saved to tests/uat-results.json');
  console.log(`\nCompleted: ${new Date().toISOString()}`);
  
  if (failCount > 0) {
    console.log('\n⚠ FAILURES DETECTED - Review failed tests above');
    process.exit(1);
  }
}

main().catch(console.error);
