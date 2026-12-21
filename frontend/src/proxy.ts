import { NextResponse, type NextRequest } from "next/server";
import { PORTAL_ROLES, ROLE_COOKIE, ROLE_HOME } from "@/lib/session";
import type { UserRole } from "@/lib/types/domain";

/**
 * Next.js 16 network boundary (replaces middleware.ts). Locks each portal to its role.
 * - django mode: the role comes from the HttpOnly rp_access JWT. The signature is checked with
 *   JWT_SIGNING_KEY (same value as Django's DJANGO_SECRET_KEY / JWT_SIGNING_KEY). An expired
 *   access token is renewed here with rp_refresh, so pages never open with a dead session.
 * - mock mode: the role comes from the demo cookie.
 * Django still checks the role on every API call; this guard only decides which page opens.
 */
const LIVE = process.env.NEXT_PUBLIC_API_MODE === "django";
const DJANGO_API_BASE_URL = process.env.DJANGO_API_BASE_URL || "http://127.0.0.1:8000";

type Claims = { role?: UserRole; exp?: number; token_type?: string };

function b64urlToBytes(input: string): Uint8Array<ArrayBuffer> {
  const pad = input.length % 4 ? "=".repeat(4 - (input.length % 4)) : "";
  const bin = atob(input.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

let keyPromise: Promise<CryptoKey> | null = null;
function signingKey(secret: string) {
  keyPromise ??= crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return keyPromise;
}

/** Returns the claims if the token is well-formed, signed by Django (when a key is set) and not expired. */
async function readAccessToken(token: string | undefined): Promise<Claims | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const secret = process.env.JWT_SIGNING_KEY;
    if (secret) {
      const ok = await crypto.subtle.verify(
        "HMAC",
        await signingKey(secret),
        b64urlToBytes(parts[2]),
        new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
      );
      if (!ok) return null;
    }
    const claims = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1]))) as Claims;
    if (claims.token_type && claims.token_type !== "access") return null;
    if (!claims.exp || claims.exp * 1000 <= Date.now() + 5_000) return null;
    return claims;
  } catch {
    return null;
  }
}

/** Ask Django for a fresh pair using rp_refresh. Returns the new cookies and claims, or null. */
async function refresh(request: NextRequest) {
  const raw = request.cookies.get("rp_refresh")?.value;
  if (!raw) return null;
  try {
    const res = await fetch(new URL("/api/v1/auth/refresh", DJANGO_API_BASE_URL), {
      method: "POST",
      headers: { cookie: `rp_refresh=${raw}`, "content-type": "application/json" },
      body: "{}",
      cache: "no-store",
    });
    if (!res.ok) return null;
    const cookies = res.headers.getSetCookie();
    const access = cookies.find((c) => c.startsWith("rp_access="))?.split(";")[0].slice("rp_access=".length);
    const claims = await readAccessToken(access);
    return claims ? { cookies, claims, access: access! } : null;
  } catch {
    return null;
  }
}

function toLogin(request: NextRequest, pathname: string) {
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(pathname)}`;
  const res = NextResponse.redirect(url);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const portal = Object.keys(PORTAL_ROLES).find((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (!portal) return NextResponse.next();

  // A browser that scanned a table's QR code opens /table as that guest, from its own cookie
  // (rp_guest), whatever staff login the same browser also holds for its other tabs.
  const qrCode = request.cookies.get("rp_qr")?.value;
  if (portal === "/table" && qrCode) {
    const guest = LIVE
      ? (await readAccessToken(request.cookies.get("rp_guest")?.value))?.role
      : request.cookies.get("rp_qr_table")?.value && "TABLE_CUSTOMER";
    if (guest === "TABLE_CUSTOMER") return NextResponse.next();
    const url = request.nextUrl.clone();
    url.pathname = `/q/${qrCode}`;
    url.search = "?again=1";
    const res = NextResponse.redirect(url);
    res.headers.set("Cache-Control", "no-store");
    return res;
  }

  let role: UserRole | undefined;
  let renewed: string[] | null = null;
  let renewedAccess: string | null = null;

  if (LIVE) {
    const claims = (await readAccessToken(request.cookies.get("rp_access")?.value)) ?? null;
    if (claims) role = claims.role;
    else {
      const fresh = await refresh(request);
      if (fresh) {
        role = fresh.claims.role;
        renewed = fresh.cookies;
        renewedAccess = fresh.access;
      }
    }
  } else {
    role = request.cookies.get(ROLE_COOKIE)?.value as UserRole | undefined;
  }

  if (!role || !(role in ROLE_HOME)) return toLogin(request, pathname);

  let response: NextResponse;
  if (PORTAL_ROLES[portal] !== role) {
    const url = request.nextUrl.clone();
    url.pathname = ROLE_HOME[role];
    url.search = "";
    response = NextResponse.redirect(url);
    response.headers.set("Cache-Control", "no-store");
  } else if (renewedAccess) {
    // Let this same request (and the page's first API calls) see the new token.
    const headers = new Headers(request.headers);
    const others = request.cookies.getAll().filter((c) => c.name !== "rp_access").map((c) => `${c.name}=${c.value}`);
    headers.set("cookie", [...others, `rp_access=${renewedAccess}`].join("; "));
    response = NextResponse.next({ request: { headers } });
  } else {
    response = NextResponse.next();
  }
  for (const cookie of renewed ?? []) response.headers.append("set-cookie", cookie);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|api|icon.svg|favicon.ico).*)"],
};
