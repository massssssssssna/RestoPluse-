import type { SessionUserDTO, UserRole } from "@/lib/types/domain";

export const ROLE_COOKIE = "rp_role";
export const NAME_COOKIE = "rp_name";

export const ROLE_HOME: Record<UserRole, string> = {
  PLATFORM_OWNER: "/owner",
  MANAGER: "/manager",
  WAITER: "/waiter",
  CASHIER: "/cashier",
  KDS: "/kitchen",
  TABLE_CUSTOMER: "/table",
};

export const ROLE_LABEL: Record<UserRole, string> = {
  PLATFORM_OWNER: "Platform owner",
  MANAGER: "Manager",
  WAITER: "Waiter",
  CASHIER: "Cashier",
  KDS: "Kitchen display",
  TABLE_CUSTOMER: "Table kiosk",
};

export interface DemoAccount {
  role: UserRole;
  name: string;
  email: string;
  device: string;
  blurb: string;
}

/** Demo logins (seeded in both mock data and `manage.py seed_demo`). Password for all: demo1234 */
export const DEMO_ACCOUNTS: DemoAccount[] = [
  { role: "PLATFORM_OWNER", name: "Massna Ijaz", email: "owner@restopulse.pk", device: "Laptop · tablet · phone", blurb: "Onboard restaurants, set expiry, audit the platform" },
  { role: "MANAGER", name: "Ayesha Siddiqui", email: "ayesha@savorygrill.pk", device: "Laptop · tablet · phone", blurb: "Graphs, menu matrix, stock, staff and refunds" },
  { role: "WAITER", name: "Ali Raza", email: "ali@savorygrill.pk", device: "Handheld tablet · phone", blurb: "Floor map, order pad and ready alerts" },
  { role: "CASHIER", name: "Bilal Ahmed", email: "bilal@savorygrill.pk", device: "Desktop POS", blurb: "Bills, loyalty, receipts and audited refunds" },
  { role: "KDS", name: "Main Kitchen Display", email: "kitchen@savorygrill.pk", device: "Wall LCD 16:9", blurb: "Live tickets, timers and chime. No prices" },
  { role: "TABLE_CUSTOMER", name: "T-05 Kiosk", email: "t05@savorygrill.pk", device: "Table iPad", blurb: "Guests browse, order and call the waiter" },
];

export const PORTAL_ROLES: Record<string, UserRole> = {
  "/owner": "PLATFORM_OWNER",
  "/manager": "MANAGER",
  "/waiter": "WAITER",
  "/cashier": "CASHIER",
  "/kitchen": "KDS",
  "/table": "TABLE_CUSTOMER",
};

/** Mock-mode session details per demo role (live mode reads /api/v1/auth/me instead). */
export const DEMO_SESSION_EXTRA: Partial<Record<UserRole, Partial<SessionUserDTO>>> = {
  // Same ids as the seeded staff so "my orders" and claims line up with the mock data.
  WAITER: { id: "u_w1" },
  CASHIER: { id: "u_c1" },
  TABLE_CUSTOMER: { table_id: "tb_05", table_name: "T-05", floor_id: "f_ground", floor_name: "Ground Floor" },
};

export function setDemoSession(account: DemoAccount) {
  const maxAge = 60 * 60 * 12;
  // Only a table iPad takes over the table screen; a staff login leaves a guest tab alone.
  if (account.role === "TABLE_CUSTOMER") clearQrSession();
  document.cookie = `${ROLE_COOKIE}=${account.role}; path=/; max-age=${maxAge}; samesite=lax`;
  document.cookie = `${NAME_COOKIE}=${encodeURIComponent(account.name)}; path=/; max-age=${maxAge}; samesite=lax`;
}

export function clearDemoSession() {
  document.cookie = `${ROLE_COOKIE}=; path=/; max-age=0`;
  document.cookie = `${NAME_COOKIE}=; path=/; max-age=0`;
}

/* ------------------------------ QR ordering on a guest's phone ------------------------------ */

/** The code of the QR sticker this phone scanned. Not a secret (it is printed on the table): it lets
 *  an expired phone session go straight back to /q/<code> instead of the staff login page. */
export const QR_COOKIE = "rp_qr";
/** Mock mode only: which table the phone opened ("id|name|floor id|floor name"). */
export const QR_TABLE_COOKIE = "rp_qr_table";
export const QR_SESSION_SECONDS = 60 * 60 * 3;

export function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const hit = document.cookie.split("; ").find((c) => c.startsWith(`${name}=`));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : null;
}

export function setQrSession(token: string, mockTable?: { id: string; name: string; floor_id: string; floor_name: string }) {
  const tail = `path=/; max-age=${QR_SESSION_SECONDS}; samesite=lax`;
  document.cookie = `${QR_COOKIE}=${encodeURIComponent(token)}; ${tail}`;
  if (mockTable) {
    const packed = [mockTable.id, mockTable.name, mockTable.floor_id, mockTable.floor_name].join("|");
    document.cookie = `${QR_TABLE_COOKIE}=${encodeURIComponent(packed)}; ${tail}`;
  }
}

export function clearQrSession() {
  document.cookie = `${QR_COOKIE}=; path=/; max-age=0`;
  document.cookie = `${QR_TABLE_COOKIE}=; path=/; max-age=0`;
}

/** Sent by the table screens of a browser that scanned a QR code: the BFF then uses the guest's own
 *  cookie (rp_guest) instead of the staff login (rp_access), so both can live in one browser. */
export const GUEST_HEADER = "x-rp-as";

/** Pages a QR guest uses: the scan page and the table ordering screen. */
export function isGuestPath(pathname: string): boolean {
  return pathname === "/table" || pathname.startsWith("/table/") || pathname.startsWith("/q/");
}

/** True when this tab is a guest's ordering screen (it scanned a QR code). Staff pages in other tabs
 *  of the same browser keep using the staff login. */
export function onGuestPage(): boolean {
  if (typeof window === "undefined") return false;
  return isGuestPath(window.location.pathname) && readCookie(QR_COOKIE) !== null;
}

/** Where a QR guest goes when the phone session has ended: back through the sticker's link. */
export function qrRestartPath(): string | null {
  const token = readCookie(QR_COOKIE);
  return token ? `/q/${encodeURIComponent(token)}` : null;
}
