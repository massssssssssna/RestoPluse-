import { GUEST_HEADER, QR_COOKIE, onGuestPage, readCookie } from "@/lib/session";

export type ApiMode = "mock" | "django";

export function getApiMode(): ApiMode {
  return process.env.NEXT_PUBLIC_API_MODE === "django" ? "django" : "mock";
}

export const IS_LIVE = getApiMode() === "django";

export class ApiClientError extends Error {
  status: number;
  code: string;
  fields?: Record<string, string>;

  constructor(message: string, status: number, code = "API_ERROR", fields?: Record<string, string>) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

/**
 * - "ok": new cookies are set.
 * - "ended": the server said this login is over, so the user has to sign in again.
 * - "unreachable": the server is down, restarting or busy. The login is still good: keep the screen and retry.
 */
export type RefreshResult = "ok" | "ended" | "unreachable";

/** One refresh at a time, shared by every request that got a 401 and by the websocket. */
let refreshing: Promise<RefreshResult> | null = null;

export function refreshSession(): Promise<RefreshResult> {
  if (!refreshing) {
    refreshing = fetch("/api/backend/auth/refresh", { method: "POST", credentials: "same-origin", cache: "no-store" })
      .then((r): RefreshResult => (r.ok ? "ok" : r.status === 401 || r.status === 403 ? "ended" : "unreachable"))
      .catch((): RefreshResult => "unreachable")
      .finally(() => {
        window.setTimeout(() => (refreshing = null), 0);
      });
  }
  return refreshing;
}

async function readError(response: Response) {
  let message = `Request failed (${response.status})`;
  let code = "HTTP_ERROR";
  let fields: Record<string, string> | undefined;
  try {
    const payload = (await response.json()) as {
      error?: { message?: string; code?: string; fields?: Record<string, string> };
      detail?: string;
      message?: string;
    };
    message = payload.error?.message || payload.detail || payload.message || message;
    code = payload.error?.code || code;
    fields = payload.error?.fields;
  } catch {
    // Non-JSON upstream error body
  }
  return new ApiClientError(message, response.status, code, fields);
}

/** Codes that mean the whole session is over, not just this request. */
const SESSION_ENDED = new Set(["TENANT_ACCESS_EXPIRED", "TENANT_SUSPENDED", "INVALID_REFRESH"]);

/**
 * Typed HTTP client for the Next.js BFF proxy (/api/backend/* -> Django /api/v1/*).
 * Cookies stay HttpOnly; on a 401 it refreshes once and retries, then sends the user to /login.
 */
export async function backendFetch<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const cleanPath = path.replace(/^\/+/, "");
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }
  const guest = onGuestPage();
  if (guest) headers.set(GUEST_HEADER, "guest");

  const response = await fetch(`/api/backend/${cleanPath}`, {
    ...init,
    headers,
    credentials: "same-origin",
    cache: "no-store",
  });

  // A guest phone (QR) has no refresh token: its session ended, so go back through the table's sticker.
  if (response.status === 401 && guest) {
    goToLogin();
  } else if (response.status === 401 && retry && (cleanPath === "auth/me" || !cleanPath.startsWith("auth/"))) {
    const result = await refreshSession();
    if (result === "ok") return backendFetch<T>(path, init, false);
    if (result === "unreachable") {
      throw new ApiClientError("Can't reach the RestoPulse server. Trying again shortly.", 503, "BACKEND_OFFLINE");
    }
    goToLogin();
  }

  if (!response.ok) {
    const err = await readError(response);
    if (response.status === 403 && SESSION_ENDED.has(err.code)) goToLogin(err.code);
    throw err;
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export const api = {
  get: <T>(path: string) => backendFetch<T>(path),
  post: <T>(path: string, body?: unknown, headers?: HeadersInit) =>
    backendFetch<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body), headers }),
  patch: <T>(path: string, body: unknown) => backendFetch<T>(path, { method: "PATCH", body: JSON.stringify(body) }),
  del: <T>(path: string) => backendFetch<T>(path, { method: "DELETE" }),
};

/** DRF list endpoints are either plain arrays or {count, results} pages. */
export function rows<T>(data: T[] | { results: T[] }): T[] {
  return Array.isArray(data) ? data : data.results;
}

function goToLogin(reason?: string) {
  if (typeof window === "undefined" || window.location.pathname.startsWith("/login")) return;
  // A guest who scanned a table's QR code goes back through the sticker, never to the staff login.
  // Only on the guest's own table screen: a staff tab in the same browser goes to the staff login.
  const qr = onGuestPage() ? readCookie(QR_COOKIE) : null;
  if (qr) {
    if (window.location.pathname.startsWith("/q/")) return;
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = `/q/${encodeURIComponent(qr)}?again=1`;
    return;
  }
  const next = encodeURIComponent(window.location.pathname);
  // A full page load on purpose: it drops every cached screen and socket from the old session.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.href = `/login?next=${next}${reason ? `&reason=${reason}` : ""}`;
}

/** Small app-wide notice channel (errors and one-off messages such as a temporary password). */
export type Notice = { tone: "error" | "info"; text: string };

export function notify(notice: Notice) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<Notice>("rp:notice", { detail: notice }));
}

export function notifyError(err: unknown) {
  const text = err instanceof Error ? err.message : "Something went wrong. Please try again.";
  notify({ tone: "error", text });
}
