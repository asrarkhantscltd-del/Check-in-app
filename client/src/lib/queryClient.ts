import { QueryClient, QueryFunction } from "@tanstack/react-query";
import { buildApiUrl, getApiBaseUrl } from "./api-config";

/**
 * An API failure. `message` is the server's own wording, ready to show to the
 * user, with `status`, `code` and the parsed `body` alongside for callers that
 * need to tell specific cases apart.
 */
export class ApiError extends Error {
  status: number;
  code?: string;
  body?: any;

  constructor(message: string, status: number, code?: string, body?: any) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    const text = (await res.text()) || res.statusText;

    let body: any = null;
    try {
      body = JSON.parse(text);
    } catch {
      // Not JSON, e.g. an HTML error page. Fall back to the raw text below.
    }

    // Force logout on a dead session: the account was deleted (USER_DELETED) or
    // the token is no longer valid (TOKEN_INVALID, e.g. the JWT secret rotated).
    if (res.status === 401 && (body?.code === "USER_DELETED" || body?.code === "TOKEN_INVALID")) {
      localStorage.removeItem("cc_user");
      localStorage.removeItem("cc_token");
      localStorage.removeItem("cc_active_role");
      window.location.href = "/login";
      throw new ApiError(
        body.code === "USER_DELETED"
          ? "Your account has been deleted. Please contact support if this was unexpected."
          : "Your session has expired. Please sign in again.",
        res.status,
        body.code,
        body
      );
    }

    // The message is shown to users, so prefer the server's wording over
    // "401: {"error":"..."}". An HTML error page would be unreadable, so fall
    // back to something plain rather than dumping markup into a toast.
    const message =
      body?.error ||
      (text.trim().startsWith("<") ? "Something went wrong. Please try again." : text);

    throw new ApiError(message, res.status, body?.code, body);
  }
}

// Check if we're making cross-origin requests (mobile app)
function isCrossOrigin(): boolean {
  return !!getApiBaseUrl();
}

function getAuthToken(): string | null {
  return localStorage.getItem("cc_token");
}

export async function apiRequest(
  method: string,
  url: string,
  data?: unknown | undefined,
): Promise<Response> {
  const token = getAuthToken();
  const headers: Record<string, string> = {};

  if (data) {
    headers["Content-Type"] = "application/json";
  }
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const fetchOptions: RequestInit = {
    method,
    headers,
    body: data ? JSON.stringify(data) : undefined,
  };

  // Only include credentials for same-origin requests
  if (!isCrossOrigin()) {
    fetchOptions.credentials = "include";
  } else {
    fetchOptions.mode = "cors";
  }

  const res = await fetch(buildApiUrl(url), fetchOptions);

  await throwIfResNotOk(res);
  return res;
}

// Check for USER_DELETED error and force logout
async function checkForDeletedUser(res: Response): Promise<boolean> {
  if (res.status === 401) {
    try {
      const clonedRes = res.clone();
      const errorData = await clonedRes.json();
      if (errorData.code === "USER_DELETED" || errorData.code === "TOKEN_INVALID") {
        localStorage.removeItem("cc_user");
        localStorage.removeItem("cc_token");
        localStorage.removeItem("cc_active_role");
        window.location.href = "/login";
        return true;
      }
    } catch {
      // Not JSON or parsing failed, continue normally
    }
  }
  return false;
}

type UnauthorizedBehavior = "returnNull" | "throw";
export const getQueryFn: <T>(options: {
  on401: UnauthorizedBehavior;
}) => QueryFunction<T> =
  ({ on401: unauthorizedBehavior }) =>
  async ({ queryKey }) => {
    const token = getAuthToken();
    const headers: Record<string, string> = {};
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    const fetchOptions: RequestInit = { headers };

    // Only include credentials for same-origin requests
    if (!isCrossOrigin()) {
      fetchOptions.credentials = "include";
    } else {
      fetchOptions.mode = "cors";
    }

    const res = await fetch(buildApiUrl(queryKey.join("/") as string), fetchOptions);

    // Always check for deleted user first, regardless of on401 behavior
    const wasDeleted = await checkForDeletedUser(res);
    if (wasDeleted) {
      throw new Error("Your account has been deleted.");
    }

    if (unauthorizedBehavior === "returnNull" && res.status === 401) {
      return null;
    }

    await throwIfResNotOk(res);
    return await res.json();
  };

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "throw" }),
      refetchInterval: false,
      refetchOnWindowFocus: false,
      staleTime: Infinity,
      retry: false,
    },
    mutations: {
      retry: false,
    },
  },
});
