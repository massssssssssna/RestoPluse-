import { NextResponse, type NextRequest } from "next/server";

/**
 * BFF proxy: browser -> /api/backend/* -> Django /api/v1/*.
 * - The access token never reaches JavaScript: it lives in the HttpOnly rp_access cookie and is
 *   sent upstream as a Bearer header.
 * - Django's Set-Cookie headers (rp_access, rp_refresh) are passed back to the browser.
 * - Cookies are forwarded upstream so /auth/refresh can read rp_refresh.
 */
const DJANGO_API_BASE_URL = process.env.DJANGO_API_BASE_URL || "http://127.0.0.1:8000";
const AUTH_COOKIES = ["rp_access", "rp_refresh"];
/** A guest phone's QR session. Kept apart from the staff login so one browser can hold both. */
const GUEST_COOKIE = "rp_guest";

function expectedOrigin(request: NextRequest): string {
  const host =
    request.headers.get("x-forwarded-host")?.split(",")[0].trim() ||
    request.headers.get("host")?.trim();
  if (!host) return request.nextUrl.origin;
  const proto =
    request.headers.get("x-forwarded-proto")?.split(",")[0].trim() ||
    request.nextUrl.protocol.replace(/:$/, "");
  return `${proto}://${host}`;
}

function isSameOrigin(request: NextRequest, origin: string): boolean {
  try {
    const incoming = new URL(origin);
    const expected = new URL(expectedOrigin(request));
    return incoming.origin.toLowerCase() === expected.origin.toLowerCase();
  } catch {
    return false;
  }
}

async function proxyToDjango(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  if (process.env.NEXT_PUBLIC_API_MODE !== "django") {
    return NextResponse.json(
      {
        error: {
          code: "MOCK_MODE_ACTIVE",
          message: "The frontend is in mock mode. Set NEXT_PUBLIC_API_MODE=django in .env.local to use the backend.",
        },
      },
      { status: 501 }
    );
  }

  const { path } = await context.params;
  const joined = path.join("/");
  // Django routes mostly end with "/" for collections; keep what the caller sent.
  const trailing = request.nextUrl.pathname.endsWith("/") ? "/" : "";
  const upstreamUrl = new URL(`/api/v1/${joined}${trailing}`, DJANGO_API_BASE_URL);
  upstreamUrl.search = request.nextUrl.search;

  const headers = new Headers();
  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);
  headers.set("accept", "application/json");
  const idempotencyKey = request.headers.get("idempotency-key");
  if (idempotencyKey) headers.set("idempotency-key", idempotencyKey);

  // CSRF wall: the session cookies ride on every browser request to this host, so a write must
  // come from a page of this same site. (Django checks the same thing for direct cookie calls.)
  if (!["GET", "HEAD", "OPTIONS"].includes(request.method)) {
    const origin = request.headers.get("origin");
    const site = request.headers.get("sec-fetch-site");
    if ((origin && !isSameOrigin(request, origin)) || (site && site !== "same-origin" && site !== "none")) {
      return NextResponse.json(
        { error: { code: "CROSS_SITE_BLOCKED", message: "This request came from another site and was blocked." } },
        { status: 403 }
      );
    }
  }

  // A guest's table screen (x-rp-as: guest) speaks only as the guest: no staff cookie goes upstream,
  // so a staff login in another tab of this browser can never act for it, nor the other way round.
  const asGuest = request.headers.get("x-rp-as") === "guest";
  const cookieHeader = asGuest
    ? ""
    : AUTH_COOKIES.map((name) => {
        const value = request.cookies.get(name)?.value;
        return value ? `${name}=${value}` : null;
      })
        .filter(Boolean)
        .join("; ");
  if (cookieHeader) headers.set("cookie", cookieHeader);

  const accessToken = request.cookies.get(asGuest ? GUEST_COOKIE : "rp_access")?.value;
  const isPublic = joined === "auth/login" || joined === "auth/refresh" || joined.startsWith("reviews/public") || joined.startsWith("table/qr/");
  if (accessToken && !isPublic) headers.set("authorization", `Bearer ${accessToken}`);

  const hasBody = !["GET", "HEAD"].includes(request.method);
  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl, {
      method: request.method,
      headers,
      body: hasBody ? await request.arrayBuffer() : undefined,
      cache: "no-store",
      redirect: "manual",
    });
  } catch {
    return NextResponse.json(
      { error: { code: "BACKEND_OFFLINE", message: "Can't reach the RestoPulse server. Is Django running on port 8000?" } },
      { status: 502 }
    );
  }

  const responseHeaders = new Headers();
  const upstreamContentType = upstream.headers.get("content-type");
  if (upstreamContentType) responseHeaders.set("content-type", upstreamContentType);
  for (const h of ["content-disposition", "cache-control"]) {
    const v = upstream.headers.get(h);
    if (v) responseHeaders.set(h, v);
  }
  for (const cookie of upstream.headers.getSetCookie()) responseHeaders.append("set-cookie", cookie);

  // Always clear the session cookies on logout, even if the access token had already expired.
  // A guest leaving clears only the guest cookie.
  if (joined === "auth/logout") {
    for (const name of asGuest ? [GUEST_COOKIE] : AUTH_COOKIES) {
      responseHeaders.append("set-cookie", `${name}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`);
    }
    if (upstream.status === 401) {
      return NextResponse.json({ ok: true }, { status: 200, headers: responseHeaders });
    }
  }

  // Tokens stay in HttpOnly cookies: strip them from login/refresh JSON before it reaches the page.
  const startsQr = joined.startsWith("table/qr/") && joined.endsWith("/start");
  if ((joined === "auth/login" || joined === "auth/refresh" || startsQr) && upstream.ok) {
    const body = (await upstream.json()) as Record<string, unknown>;
    delete body.access;
    delete body.refresh;
    return NextResponse.json(body, { status: upstream.status, headers: responseHeaders });
  }

  return new NextResponse(upstream.status === 204 ? null : upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
}

export const GET = proxyToDjango;
export const POST = proxyToDjango;
export const PUT = proxyToDjango;
export const PATCH = proxyToDjango;
export const DELETE = proxyToDjango;
