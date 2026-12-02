import { test, describe } from "node:test";
import assert from "node:assert";

const BASE_URL = process.env.TEST_BASE_URL || "http://localhost:5000";

async function apiRequest(
  endpoint: string,
  options: RequestInit = {},
  userId?: string
): Promise<Response> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  };
  if (userId) {
    headers["x-user-id"] = userId;
  }
  return fetch(`${BASE_URL}${endpoint}`, {
    ...options,
    headers,
  });
}

describe("Admin Route Authorization Tests", () => {
  test("rejects unauthenticated access to admin community list", async () => {
    const response = await apiRequest("/api/admin/communities", {
      method: "GET",
    });
    
    assert.strictEqual(
      response.status,
      401,
      `Expected 401, got ${response.status}`
    );
  });

  test("rejects unauthenticated access to create community", async () => {
    const response = await apiRequest("/api/admin/communities", {
      method: "POST",
      body: JSON.stringify({
        name: "Test Community",
        description: "Test",
        visibilityMode: "ALL_SEE_ALL",
      }),
    });
    
    assert.strictEqual(
      response.status,
      401,
      `Expected 401, got ${response.status}`
    );
  });

  test("rejects fake user access to admin community endpoints", async () => {
    const response = await apiRequest(
      "/api/admin/communities",
      { method: "GET" },
      "fake-user-id-12345"
    );
    
    assert.ok(
      response.status === 401 || response.status === 403,
      `Expected 401 or 403, got ${response.status}`
    );
  });

  test("rejects fake user access to manager invite creation", async () => {
    const response = await apiRequest(
      "/api/admin/communities/test-community-id/manager-invites",
      {
        method: "POST",
        body: JSON.stringify({ mobile: "+447000000000" }),
      },
      "fake-user-id-12345"
    );
    
    assert.ok(
      response.status === 401 || response.status === 403,
      `Expected 401 or 403, got ${response.status}`
    );
  });

  test("rejects unauthenticated access to rotate invite code", async () => {
    const response = await apiRequest(
      "/api/admin/communities/test-community-id/rotate-invite",
      { method: "POST" }
    );
    
    assert.strictEqual(
      response.status,
      401,
      `Expected 401, got ${response.status}`
    );
  });

  test("rejects unauthenticated access to remove member", async () => {
    const response = await apiRequest(
      "/api/admin/communities/test-community-id/members/user-id",
      { method: "DELETE" }
    );
    
    assert.strictEqual(
      response.status,
      401,
      `Expected 401, got ${response.status}`
    );
  });
});

describe("Manager Invite Token Tests", () => {
  test("rejects invalid manager invite token", async () => {
    const response = await apiRequest("/api/claim-manager/invalid-token-12345");
    
    assert.strictEqual(
      response.status,
      404,
      `Expected 404, got ${response.status}`
    );
    
    const data = await response.json();
    assert.ok(
      data.error.includes("Invalid") || data.error.includes("expired"),
      `Error should mention invalid/expired, got: ${data.error}`
    );
  });

  test("rejects random UUID as manager invite token", async () => {
    const randomToken = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";
    const response = await apiRequest(`/api/claim-manager/${randomToken}`);
    
    assert.strictEqual(
      response.status,
      404,
      `Expected 404, got ${response.status}`
    );
  });
});

describe("Community Feed Access Control Tests", () => {
  test("requires authentication for community feed", async () => {
    const response = await apiRequest(
      "/api/communities/any-community-id/feed"
    );
    
    assert.strictEqual(
      response.status,
      401,
      `Expected 401, got ${response.status}`
    );
  });

  test("requires authentication for community members list", async () => {
    const response = await apiRequest(
      "/api/communities/any-community-id/members"
    );
    
    assert.strictEqual(
      response.status,
      401,
      `Expected 401, got ${response.status}`
    );
  });

  test("requires authentication for community check-ins", async () => {
    const response = await apiRequest(
      "/api/communities/any-community-id/checkins",
      { method: "POST", body: JSON.stringify({ status: "GREEN" }) }
    );
    
    assert.strictEqual(
      response.status,
      401,
      `Expected 401, got ${response.status}`
    );
  });

  test("rejects fake user access to community feed", async () => {
    const response = await apiRequest(
      "/api/communities/non-existent-community-id/feed",
      {},
      "fake-user-id-12345"
    );
    
    assert.ok(
      response.status === 401 || response.status === 403,
      `Expected 401 or 403, got ${response.status}`
    );
  });
});

describe("Community Join Flow Tests", () => {
  test("requires authentication for join via code", async () => {
    const response = await apiRequest(
      "/api/communities/join",
      {
        method: "POST",
        body: JSON.stringify({ code: "TEST123" }),
      }
    );
    
    assert.strictEqual(
      response.status,
      401,
      `Expected 401, got ${response.status}`
    );
  });

  test("rejects invalid invite link token", async () => {
    const response = await apiRequest(
      "/api/communities/join/invalid-link-token"
    );
    
    assert.strictEqual(
      response.status,
      404,
      `Expected 404, got ${response.status}`
    );
  });
});

describe("Community Detail Access Tests", () => {
  test("requires authentication for community details", async () => {
    const response = await apiRequest(
      "/api/communities/any-community-id"
    );
    
    assert.strictEqual(
      response.status,
      401,
      `Expected 401, got ${response.status}`
    );
  });

  test("rejects fake user access to community details", async () => {
    const response = await apiRequest(
      "/api/communities/non-existent-community-id",
      {},
      "fake-user-id-12345"
    );
    
    assert.ok(
      response.status === 401 || response.status === 403 || response.status === 404,
      `Expected 401, 403, or 404, got ${response.status}`
    );
  });
});

console.log("Community Management Security Tests");
console.log("====================================");
console.log("Run with: npx tsx --test tests/community.test.ts");
console.log("");
