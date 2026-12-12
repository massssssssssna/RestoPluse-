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
  document.cookie = `${ROLE_COOKIE}=${account.role}; path=/; max-age=${maxAge}; samesite=lax`;
  document.cookie = `${NAME_COOKIE}=${encodeURIComponent(account.name)}; path=/; max-age=${maxAge}; samesite=lax`;
}

export function clearDemoSession() {
  document.cookie = `${ROLE_COOKIE}=; path=/; max-age=0`;
  document.cookie = `${NAME_COOKIE}=; path=/; max-age=0`;
}
