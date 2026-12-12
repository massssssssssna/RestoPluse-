/**
 * Seeded multi-tenant demo data for the mock-first frontend.
 * Every record uses the DTOs from src/lib/types/domain.ts so the Django adapter can replace it 1:1.
 * Timestamps are generated relative to an `anchor` (ms) so the demo always looks "live".
 */
import type {
  AuditEventDTO,
  CashierShiftDTO,
  DiningTableDTO,
  ExpenseLedgerEntryDTO,
  FloorDTO,
  GuestReviewRecordDTO,
  IngredientDTO,
  MenuCategoryDTO,
  MenuItemDTO,
  OrderItemSnapshotDTO,
  OrderSnapshotDTO,
  RefundLedgerEntryDTO,
  StaffAccountDTO,
  StockLedgerEntryDTO,
  TenantDTO,
} from "@/lib/types/domain";
import type { LiveAnalytics } from "@/lib/live/types";

export const ACTIVE_TENANT_ID = "t_isb_savory";

/** Small deterministic PRNG so server + client seeds agree. */
export function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface LoyaltyCustomer {
  phone: string;
  name: string;
  points: number;
  visits: number;
}

export interface TableRequest {
  id: string;
  table_id: string;
  table_name: string;
  floor_name: string;
  kind: "CALL_WAITER" | "REQUEST_BILL";
  created_at: string;
  resolved: boolean;
  /** The waiter who said "On my way". */
  claimed_by_id?: string | null;
  claimed_by_name?: string | null;
}

export interface ReviewTokenRecord {
  token: string;
  order_id: string;
  state: "VALID" | "USED" | "EXPIRED";
}

export interface TenantLifecycleEvent {
  id: string;
  tenant_id: string;
  label: string;
  at: string;
  kind: "REGISTERED" | "MANAGER" | "FLOORS" | "LIVE" | "EXTENDED" | "SUSPENDED" | "EXPIRED" | "REACTIVATED";
}

export interface DemoState {
  version: number;
  anchor: number;
  tenants: TenantDTO[];
  lifecycle: TenantLifecycleEvent[];
  staff: StaffAccountDTO[];
  floors: FloorDTO[];
  tables: DiningTableDTO[];
  categories: MenuCategoryDTO[];
  menu: MenuItemDTO[];
  /** Units sold in the last 30 days per menu item id (drives the 4-category matrix). */
  unitsSold30d: Record<string, number>;
  ingredients: IngredientDTO[];
  stockLedger: StockLedgerEntryDTO[];
  orders: OrderSnapshotDTO[];
  refunds: RefundLedgerEntryDTO[];
  shifts: CashierShiftDTO[];
  expenses: ExpenseLedgerEntryDTO[];
  reviews: GuestReviewRecordDTO[];
  /** Reviews written on the table iPad for orders not paid yet (hidden from the manager). */
  heldReviews?: { order_id: string; review: GuestReviewRecordDTO }[];
  audit: AuditEventDTO[];
  loyalty: LoyaltyCustomer[];
  requests: TableRequest[];
  reviewTokens: ReviewTokenRecord[];
  orderSeq: number;
  /** Active waiters for handover and assigning, with who is on shift right now. */
  waiters?: { id: string; name: string; on_shift?: boolean; shift_started_at?: string | null }[];
  /** Live mode: the signed-in waiter's own shift. */
  myShift?: { on_shift: boolean; started_at: string | null };
  /** Demo mode: waiter id -> when their shift started (only waiters on shift are listed). */
  waiterShifts?: Record<string, string>;
  /** Live (django) mode only: server analytics and load state. */
  live?: { ready: boolean; analytics: LiveAnalytics | null };
}

const DAY = 86_400_000;
const MIN = 60_000;

export function buildSeed(anchor: number): DemoState {
  const iso = (ms: number) => new Date(ms).toISOString();
  const ago = (minutes: number) => iso(anchor - minutes * MIN);
  const daysAgo = (d: number, hourOffsetMin = 0) => iso(anchor - d * DAY - hourOffsetMin * MIN);
  const ahead = (d: number) => iso(anchor + d * DAY);

  /* ------------------------------ Tenants ------------------------------ */
  const tenants: TenantDTO[] = [
    {
      id: ACTIVE_TENANT_ID,
      name: "Savory Grill",
      city: "Islamabad",
      business_type: "Desi & BBQ Restaurant",
      contact_phone: "+92 51 2873 440",
      is_active: true,
      status: "ACTIVE",
      registered_at: daysAgo(48),
      expires_at: ahead(42),
      manager_name: "Ayesha Siddiqui",
      manager_email: "ayesha@savorygrill.pk",
      staff_count: 7,
      table_count: 19,
      kds_count: 1,
    },
    {
      id: "t_lhr_royal",
      name: "Royal Karahi House",
      city: "Lahore",
      business_type: "Karahi & Handi",
      contact_phone: "+92 42 3571 2290",
      is_active: true,
      status: "EXPIRING_SOON",
      registered_at: daysAgo(86),
      expires_at: ahead(4),
      manager_name: "Faisal Mehmood",
      manager_email: "faisal@royalkarahi.pk",
      staff_count: 11,
      table_count: 24,
      kds_count: 1,
    },
    {
      id: "t_guj_chai",
      name: "Chai Adda",
      city: "Gujrat",
      business_type: "Café & Fast Food",
      contact_phone: "+92 53 3525 118",
      is_active: true,
      status: "ACTIVE",
      registered_at: daysAgo(21),
      expires_at: ahead(69),
      manager_name: "Hira Naveed",
      manager_email: "hira@chaiadda.pk",
      staff_count: 5,
      table_count: 10,
      kds_count: 1,
    },
    {
      id: "t_mur_kohsar",
      name: "Kohsar Café",
      city: "Murree",
      business_type: "Café & Grill",
      contact_phone: "+92 51 3410 776",
      is_active: true,
      status: "EXPIRING_SOON",
      registered_at: daysAgo(55),
      expires_at: ahead(6),
      manager_name: "Zeeshan Abbasi",
      manager_email: "zeeshan@kohsarcafe.pk",
      staff_count: 6,
      table_count: 14,
      kds_count: 0,
    },
    {
      id: "t_fsd_tandoor",
      name: "Lahori Tandoor",
      city: "Faisalabad",
      business_type: "Tandoor & Breakfast",
      contact_phone: "+92 41 8732 005",
      is_active: false,
      status: "EXPIRED",
      registered_at: daysAgo(124),
      expires_at: daysAgo(3),
      manager_name: "Kamran Yousaf",
      manager_email: "kamran@lahoritandoor.pk",
      staff_count: 8,
      table_count: 16,
      kds_count: 1,
    },
    {
      id: "t_khi_saffron",
      name: "Saffron Table",
      city: "Karachi",
      business_type: "Fine Dining",
      contact_phone: "+92 21 3587 9014",
      is_active: false,
      status: "SUSPENDED",
      registered_at: daysAgo(70),
      expires_at: ahead(20),
      manager_name: "Mariam Shaikh",
      manager_email: "mariam@saffrontable.pk",
      staff_count: 13,
      table_count: 28,
      kds_count: 1,
    },
    {
      id: "t_rwp_bbq",
      name: "Charsi Tikka Point",
      city: "Rawalpindi",
      business_type: "BBQ & Tikka",
      contact_phone: "+92 51 5550 312",
      is_active: true,
      status: "ACTIVE",
      registered_at: daysAgo(9),
      expires_at: ahead(81),
      manager_name: "Adeel Khan",
      manager_email: "adeel@charsitikka.pk",
      staff_count: 4,
      table_count: 12,
      kds_count: 1,
    },
  ];

  const lifecycle: TenantLifecycleEvent[] = [];
  tenants.forEach((t, i) => {
    const reg = new Date(t.registered_at).getTime();
    const push = (kind: TenantLifecycleEvent["kind"], label: string, at: number) =>
      lifecycle.push({ id: `lc_${t.id}_${kind}`, tenant_id: t.id, kind, label, at: iso(at) });
    push("REGISTERED", "Restaurant registered", reg);
    push("MANAGER", `Manager login · ${t.manager_name}`, reg + 25 * MIN);
    push("FLOORS", `${t.table_count} tables provisioned`, reg + (1 + (i % 3)) * DAY);
    push("LIVE", "First paid order", reg + (2 + (i % 4)) * DAY);
    if (t.status === "SUSPENDED") push("SUSPENDED", "Suspended by owner", anchor - 2 * DAY);
    if (t.status === "EXPIRED") push("EXPIRED", "Auto-deactivated at expiry", new Date(t.expires_at).getTime());
    if (t.id === ACTIVE_TENANT_ID) push("EXTENDED", "Expiry extended +3 months", anchor - 6 * DAY);
  });

  /* ------------------------------ Staff ------------------------------ */
  const T = ACTIVE_TENANT_ID;
  const staff: StaffAccountDTO[] = [
    { id: "u_w1", tenant_id: T, name: "Ali Raza", email: "ali@savorygrill.pk", role: "WAITER", shift_label: "Evening", is_active: true, created_at: daysAgo(46) },
    { id: "u_w2", tenant_id: T, name: "Usman Tariq", email: "usman@savorygrill.pk", role: "WAITER", shift_label: "Evening", is_active: true, created_at: daysAgo(46) },
    { id: "u_w3", tenant_id: T, name: "Sana Javed", email: "sana@savorygrill.pk", role: "WAITER", shift_label: "Morning", is_active: true, created_at: daysAgo(30) },
    { id: "u_c1", tenant_id: T, name: "Bilal Ahmed", email: "bilal@savorygrill.pk", role: "CASHIER", shift_label: "Evening", is_active: true, created_at: daysAgo(46) },
    // Account #14 — originally "Abdullah", reassigned to Hamza on day 15. History keeps "Abdullah".
    { id: "u_c14", tenant_id: T, name: "Hamza Iqbal", email: "hamza@savorygrill.pk", role: "CASHIER", shift_label: "Morning", is_active: true, created_at: daysAgo(46) },
    { id: "u_w4", tenant_id: T, name: "Danish Ali", email: "danish@savorygrill.pk", role: "WAITER", shift_label: "Morning", is_active: false, created_at: daysAgo(44) },
    { id: "u_kds", tenant_id: T, name: "Main Kitchen Display", email: "kitchen@savorygrill.pk", role: "KDS", shift_label: null, is_active: true, created_at: daysAgo(47) },
  ];

  /* ------------------------------ Floors & tables ------------------------------ */
  const floors: FloorDTO[] = [
    { id: "f_ground", tenant_id: T, name: "Ground Floor", display_order: 1 },
    { id: "f_family", tenant_id: T, name: "Family Hall", display_order: 2 },
    { id: "f_roof", tenant_id: T, name: "Rooftop", display_order: 3 },
  ];
  const tableSpec: [string, number, number[]][] = [
    ["f_ground", 8, [4, 4, 2, 6, 4, 2, 4, 8]],
    ["f_family", 6, [6, 8, 6, 10, 4, 6]],
    ["f_roof", 5, [4, 2, 4, 6, 4]],
  ];
  const SECTION: Record<string, { id: string; name: string }> = {
    f_ground: { id: "u_w1", name: "Ali Raza" },
    f_family: { id: "u_w2", name: "Usman Tariq" },
  };
  const tables: DiningTableDTO[] = [];
  let tableCounter = 1;
  for (const [floorId, count, seats] of tableSpec) {
    const floor = floors.find((f) => f.id === floorId)!;
    for (let i = 0; i < count; i++) {
      const n = String(tableCounter).padStart(2, "0");
      tables.push({
        id: `tb_${n}`,
        tenant_id: T,
        floor_id: floorId,
        floor_name: floor.name,
        name: `T-${n}`,
        seats: seats[i],
        kiosk_email: `t${n}@savorygrill.pk`,
        status: "AVAILABLE",
        active_order_id: null,
        is_active: true,
        // Sections: Ali has the ground floor, Usman the family hall. The roof has no section,
        // so kiosk orders there wait in "Unclaimed" until someone taps "I'll take it".
        assigned_waiter_id: SECTION[floorId]?.id ?? null,
        assigned_waiter_name: SECTION[floorId]?.name ?? null,
      });
      tableCounter++;
    }
  }

  /* ------------------------------ Inventory ------------------------------ */
  const ing = (
    id: string,
    name: string,
    unit: IngredientDTO["unit"],
    current: number,
    min: number,
    cost: number
  ): IngredientDTO => ({
    id,
    tenant_id: T,
    name,
    unit,
    current_stock: current,
    min_reorder_threshold: min,
    weighted_avg_cost_pkr: cost.toFixed(2),
    status: current <= 0 ? "OUT_OF_STOCK" : current < min ? "LOW_STOCK" : "HEALTHY",
  });
  const ingredients: IngredientDTO[] = [
    ing("i_chicken", "Chicken (bone-in)", "kg", 38.4, 15, 820),
    ing("i_mutton", "Mutton", "kg", 9.2, 12, 2650),
    ing("i_beef", "Beef undercut", "kg", 6.8, 5, 1850),
    ing("i_oil", "Cooking oil", "L", 24.5, 10, 545),
    ing("i_ghee", "Desi ghee", "kg", 3.1, 4, 2400),
    ing("i_tomato", "Tomatoes", "kg", 18.0, 8, 160),
    ing("i_onion", "Onions", "kg", 22.0, 10, 120),
    ing("i_spice", "Karahi spice mix", "g", 2600, 1500, 2.4),
    ing("i_flour", "Flour (maida)", "kg", 41.0, 20, 140),
    ing("i_rice", "Basmati rice", "kg", 7.5, 12, 390),
    ing("i_bun", "Burger buns", "pcs", 64, 40, 38),
    ing("i_potato", "Potatoes (fries cut)", "kg", 14.2, 10, 110),
    ing("i_yogurt", "Yogurt", "kg", 6.0, 5, 260),
    ing("i_box", "Takeaway box", "pcs", 0, 120, 22),
    ing("i_mint", "Fresh mint", "g", 900, 400, 0.9),
    ing("i_milk", "Milk", "L", 28, 15, 210),
  ];

  /* ------------------------------ Menu ------------------------------ */
  const categories: MenuCategoryDTO[] = [
    { id: "c_karahi", tenant_id: T, name: "Karahi & Handi", display_order: 1 },
    { id: "c_bbq", tenant_id: T, name: "BBQ Grill", display_order: 2 },
    { id: "c_fast", tenant_id: T, name: "Fast Food", display_order: 3 },
    { id: "c_rice", tenant_id: T, name: "Rice & Breads", display_order: 4 },
    { id: "c_dessert", tenant_id: T, name: "Desserts", display_order: 5 },
    { id: "c_drinks", tenant_id: T, name: "Beverages", display_order: 6 },
  ];
  const catName = (id: string) => categories.find((c) => c.id === id)!.name;
  const r = (ingredient_id: string, quantity_required: number, yield_factor = 1) => {
    const i = ingredients.find((x) => x.id === ingredient_id)!;
    return { ingredient_id, ingredient_name: i.name, unit: i.unit, quantity_required, yield_factor };
  };
  type MenuSeed = [
    id: string,
    cat: string,
    name: string,
    desc: string,
    price: number,
    prep: number,
    sold30: number,
    tags: string[],
    recipe: ReturnType<typeof r>[],
    trending?: boolean,
    available?: boolean,
  ];
  const menuSeed: MenuSeed[] = [
    ["m_mutton_karahi", "c_karahi", "Mutton Karahi (Full)", "Slow-cooked in desi ghee, green chilli, fresh ginger.", 2950, 28, 84, ["Desi ghee"], [r("i_mutton", 1, 0.82), r("i_ghee", 0.12), r("i_tomato", 0.35), r("i_spice", 40)], true],
    ["m_chicken_karahi", "c_karahi", "Chicken Karahi (Half)", "Tomato-led karahi finished with julienne ginger.", 1450, 20, 132, ["Spicy"], [r("i_chicken", 0.5, 0.85), r("i_oil", 0.08), r("i_tomato", 0.15), r("i_spice", 20)], true],
    ["m_white_handi", "c_karahi", "Chicken White Handi", "Creamy yogurt base, cracked black pepper.", 1650, 22, 58, [], [r("i_chicken", 0.5, 0.85), r("i_yogurt", 0.2), r("i_oil", 0.06)]],
    ["m_lamb_platter", "c_karahi", "Lamb Shank Platter", "Braised lamb shank, saffron rice, burnt garlic.", 3200, 35, 7, ["Chef special"], [r("i_mutton", 0.7, 0.8), r("i_rice", 0.2), r("i_ghee", 0.05)]],
    ["m_bbq_platter", "c_bbq", "BBQ Mixed Platter", "Tikka, malai boti, seekh kebab and grilled onions.", 2400, 25, 61, ["Sharing"], [r("i_chicken", 0.6, 0.8), r("i_beef", 0.25, 0.8), r("i_spice", 30), r("i_onion", 0.15)], true],
    ["m_malai_boti", "c_bbq", "Malai Boti (10 pcs)", "Cream & cheese marinated chicken, charcoal grilled.", 1350, 18, 77, [], [r("i_chicken", 0.45, 0.8), r("i_yogurt", 0.1)]],
    ["m_seekh", "c_bbq", "Beef Seekh Kebab (4)", "Hand-minced beef, coriander, green chilli.", 1150, 15, 49, ["Spicy"], [r("i_beef", 0.4, 0.85), r("i_onion", 0.08), r("i_spice", 12)]],
    ["m_steak", "c_bbq", "Imported Ribeye Steak", "300g ribeye, pepper sauce, mash.", 3800, 30, 4, ["Imported"], [r("i_beef", 0.35, 0.9), r("i_potato", 0.2), r("i_ghee", 0.03)]],
    ["m_zinger", "c_fast", "Zinger Crunch Burger", "Double-dredged fillet, house slaw, chilli mayo.", 690, 12, 112, ["Crowd favourite"], [r("i_chicken", 0.18, 0.9), r("i_bun", 1), r("i_oil", 0.05)], true],
    ["m_fries", "c_fast", "Loaded Masala Fries", "Twice-fried, cheese sauce, chaat masala.", 520, 8, 95, [], [r("i_potato", 0.3, 0.9), r("i_oil", 0.04)]],
    ["m_club", "c_fast", "Club Sandwich", "Grilled chicken, egg, cheddar, fries on side.", 750, 10, 11, [], [r("i_chicken", 0.12), r("i_flour", 0.08), r("i_potato", 0.12)]],
    ["m_wrap", "c_fast", "Chicken Paratha Roll", "Flaky paratha, tikka chunks, mint chutney.", 480, 9, 68, [], [r("i_chicken", 0.14, 0.85), r("i_flour", 0.1), r("i_mint", 15)]],
    ["m_biryani", "c_rice", "Chicken Biryani", "Sella basmati, aloo bukhara, raita on side.", 650, 6, 104, ["Spicy"], [r("i_rice", 0.22), r("i_chicken", 0.2, 0.85), r("i_yogurt", 0.06)], true],
    ["m_pulao", "c_rice", "Beef Yakhni Pulao", "Aromatic stock-cooked rice, shami kebab.", 720, 6, 36, [], [r("i_rice", 0.22), r("i_beef", 0.15, 0.85)]],
    ["m_naan", "c_rice", "Roghni Garlic Naan", "Tandoor naan brushed with garlic butter.", 150, 4, 268, ["Veg"], [r("i_flour", 0.12), r("i_ghee", 0.01)]],
    ["m_soup", "c_rice", "Plain Chicken Soup", "Light clear broth, spring onion.", 450, 7, 6, [], [r("i_chicken", 0.08)]],
    ["m_kheer", "c_dessert", "Pista Kheer", "Slow-reduced milk, rice, crushed pistachio.", 380, 3, 41, ["Veg"], [r("i_milk", 0.25), r("i_rice", 0.03)]],
    ["m_lava", "c_dessert", "Molten Lava Cake", "Warm chocolate centre, vanilla scoop.", 890, 9, 9, [], [r("i_flour", 0.05), r("i_milk", 0.05)]],
    ["m_kulfi", "c_dessert", "Matka Kulfi", "Clay-pot kulfi with falooda.", 320, 2, 0, ["Veg"], [r("i_milk", 0.2)]],
    ["m_mint_lemon", "c_drinks", "Mint Margarita", "Fresh mint, lime, crushed ice.", 350, 3, 121, ["Veg"], [r("i_mint", 20)]],
    ["m_chai", "c_drinks", "Doodh Patti Chai", "Strong karak tea, cardamom.", 180, 4, 147, ["Veg"], [r("i_milk", 0.18)]],
    ["m_lassi", "c_drinks", "Sweet Lassi", "Churned yogurt, a touch of rose.", 290, 3, 38, ["Veg"], [r("i_yogurt", 0.25)]],
  ];
  const tones = ["#9A4A2C", "#7C3A22", "#8F6624", "#5A4120", "#3F6A4C", "#5E2F1E"];
  const menu: MenuItemDTO[] = menuSeed.map(([id, cat, name, desc, price, prep, , tags, recipe, trending, available], idx) => ({
    id,
    tenant_id: T,
    category_id: cat,
    category_name: catName(cat),
    name,
    description: desc,
    selling_price_pkr: price.toFixed(2),
    image_url: tones[idx % tones.length],
    prep_minutes: prep,
    is_available: available ?? true,
    is_trending: trending ?? false,
    dietary_tags: tags,
    recipe,
  }));
  const unitsSold30d = Object.fromEntries(menuSeed.map((m) => [m[0], m[6]]));
  const menuById = new Map(menu.map((m) => [m.id, m]));

  /* ------------------------------ Orders ------------------------------ */
  const line = (menuId: string, qty: number, notes?: string, i = 0): OrderItemSnapshotDTO => {
    const m = menuById.get(menuId)!;
    const unit = Number(m.selling_price_pkr);
    return {
      id: `li_${menuId}_${i}_${qty}`,
      menu_item_id: menuId,
      item_name_snapshot: m.name,
      qty,
      unit_price_snapshot: unit.toFixed(2),
      line_total_pkr: (unit * qty).toFixed(2),
      notes,
    };
  };
  const total = (items: OrderItemSnapshotDTO[]) =>
    items.reduce((s, it) => s + Number(it.line_total_pkr ?? 0), 0);

  let seq = 1100;
  const orders: OrderSnapshotDTO[] = [];
  const WAITER_IDS: Record<string, string> = { "Ali Raza": "u_w1", "Usman Tariq": "u_w2", "Sana Javed": "u_w3" };
  const mk = (o: {
    source: OrderSnapshotDTO["source"];
    type?: OrderSnapshotDTO["order_type"];
    status: OrderSnapshotDTO["status"];
    actor: string;
    actorEmail: string;
    role: OrderSnapshotDTO["actor_role_snapshot"];
    tableId?: string;
    items: OrderItemSnapshotDTO[];
    createdMinAgo: number;
    prepMinAgo?: number;
    readyMinAgo?: number;
    paidMinAgo?: number;
    cashier?: string;
    discount?: number;
    refunded?: number;
    number?: number;
  }) => {
    const tb = o.tableId ? tables.find((t) => t.id === o.tableId)! : null;
    const gross = total(o.items);
    const discount = o.discount ?? 0;
    const refunded = o.refunded ?? 0;
    const num = o.number ?? ++seq;
    const order: OrderSnapshotDTO = {
      id: `o_${num}`,
      tenant_id: T,
      order_number: `RP-${num}`,
      source: o.source,
      order_type: o.type ?? (tb ? "DINE_IN" : "TAKEAWAY"),
      status: o.status,
      actor_name_snapshot: o.actor,
      actor_email_snapshot: o.actorEmail,
      actor_role_snapshot: o.role,
      floor_name_snapshot: tb?.floor_name ?? null,
      table_name_snapshot: tb?.name ?? null,
      gross_total_pkr: gross.toFixed(2),
      discount_pkr: discount.toFixed(2),
      refunded_total_pkr: refunded.toFixed(2),
      net_total_pkr: (gross - discount - refunded).toFixed(2),
      cashier_name_snapshot: o.cashier ?? null,
      shift_id: o.cashier ? (o.cashier === "Bilal Ahmed" ? "sh_bilal_eve" : "sh_hamza_morn") : null,
      qr_review_token: o.paidMinAgo !== undefined ? `qr_${num}` : null,
      items: o.items,
      created_at: ago(o.createdMinAgo),
      preparing_at: o.prepMinAgo !== undefined ? ago(o.prepMinAgo) : null,
      ready_at: o.readyMinAgo !== undefined ? ago(o.readyMinAgo) : null,
      paid_at: o.paidMinAgo !== undefined ? ago(o.paidMinAgo) : null,
      table_id: tb?.id ?? null,
      // The waiter who took it serves it; kiosk orders go to the table's section waiter.
      server_id: o.role === "WAITER" ? (WAITER_IDS[o.actor] ?? null) : (tb?.assigned_waiter_id ?? null),
      server_name_snapshot: o.role === "WAITER" ? o.actor : (tb?.assigned_waiter_name ?? null),
      claimed_at: o.role === "WAITER" || tb?.assigned_waiter_id ? ago(o.createdMinAgo) : null,
      served_at: o.paidMinAgo !== undefined ? ago(o.paidMinAgo + 5) : null,
      paid_total_pkr: o.paidMinAgo !== undefined ? (gross - discount).toFixed(2) : "0.00",
      balance_due_pkr: o.paidMinAgo !== undefined ? "0.00" : (gross - discount).toFixed(2),
    };
    orders.push(order);
    if (tb && ["PENDING", "PREPARING", "READY"].includes(o.status)) {
      tb.status = o.status === "PENDING" ? "OCCUPIED" : o.status === "PREPARING" ? "PREPARING" : "READY_TO_SERVE";
      tb.active_order_id = order.id;
    }
    return order;
  };

  const W1 = { actor: "Ali Raza", actorEmail: "ali@savorygrill.pk", role: "WAITER" as const };
  const W2 = { actor: "Usman Tariq", actorEmail: "usman@savorygrill.pk", role: "WAITER" as const };
  const W3 = { actor: "Sana Javed", actorEmail: "sana@savorygrill.pk", role: "WAITER" as const };
  const KIOSK = (tableId: string) => {
    const t = tables.find((x) => x.id === tableId)!;
    return { actor: `${t.name} Kiosk`, actorEmail: t.kiosk_email, role: "TABLE_CUSTOMER" as const };
  };

  // The famous Abdullah order (paid weeks ago, before the account was reassigned to Hamza).
  mk({
    number: 1042,
    source: "WAITER",
    status: "PAID",
    ...W1,
    tableId: "tb_05",
    items: [line("m_mutton_karahi", 1), line("m_naan", 2, undefined, 1)],
    createdMinAgo: 32 * 24 * 60 + 70,
    prepMinAgo: 32 * 24 * 60 + 66,
    readyMinAgo: 32 * 24 * 60 + 40,
    paidMinAgo: 32 * 24 * 60 + 5,
    cashier: "Abdullah",
  }).shift_id = "sh_abdullah_old";

  // Paid today (morning shift, Hamza; evening shift, Bilal)
  const paidToday: Parameters<typeof mk>[0][] = [
    { source: "WAITER", status: "PAID", ...W3, tableId: "tb_02", items: [line("m_chai", 3), line("m_wrap", 2)], createdMinAgo: 540, prepMinAgo: 536, readyMinAgo: 525, paidMinAgo: 505, cashier: "Hamza Iqbal" },
    { source: "CASHIER_WALKIN", status: "PAID", actor: "Hamza Iqbal", actorEmail: "hamza@savorygrill.pk", role: "CASHIER", items: [line("m_zinger", 2), line("m_fries", 1)], createdMinAgo: 470, prepMinAgo: 468, readyMinAgo: 455, paidMinAgo: 468, cashier: "Hamza Iqbal" },
    { source: "TABLE_KIOSK", status: "PAID", ...KIOSK("tb_09"), tableId: "tb_09", items: [line("m_chicken_karahi", 1), line("m_naan", 4), line("m_mint_lemon", 2)], createdMinAgo: 420, prepMinAgo: 417, readyMinAgo: 396, paidMinAgo: 350, cashier: "Hamza Iqbal" },
    { source: "WAITER", status: "PAID", ...W3, tableId: "tb_04", items: [line("m_biryani", 3), line("m_lassi", 3)], createdMinAgo: 380, prepMinAgo: 377, readyMinAgo: 370, paidMinAgo: 330, cashier: "Hamza Iqbal", discount: 150 },
    { source: "WAITER", status: "PARTIALLY_REFUNDED", ...W1, tableId: "tb_11", items: [line("m_bbq_platter", 1), line("m_naan", 3), line("m_mint_lemon", 3)], createdMinAgo: 310, prepMinAgo: 306, readyMinAgo: 282, paidMinAgo: 250, cashier: "Hamza Iqbal", refunded: 350 },
    { source: "WAITER", status: "PAID", ...W2, tableId: "tb_07", items: [line("m_mutton_karahi", 1), line("m_naan", 4), line("m_chai", 4)], createdMinAgo: 230, prepMinAgo: 226, readyMinAgo: 196, paidMinAgo: 150, cashier: "Bilal Ahmed" },
    { source: "CASHIER_WALKIN", status: "PAID", actor: "Bilal Ahmed", actorEmail: "bilal@savorygrill.pk", role: "CASHIER", items: [line("m_zinger", 1), line("m_fries", 2)], createdMinAgo: 160, prepMinAgo: 158, readyMinAgo: 146, paidMinAgo: 158, cashier: "Bilal Ahmed" },
    { source: "TABLE_KIOSK", status: "REFUNDED", ...KIOSK("tb_15"), tableId: "tb_15", items: [line("m_steak", 1)], createdMinAgo: 150, prepMinAgo: 147, readyMinAgo: 118, paidMinAgo: 95, cashier: "Bilal Ahmed", refunded: 3800 },
    { source: "WAITER", status: "PAID", ...W1, tableId: "tb_12", items: [line("m_malai_boti", 1), line("m_seekh", 1), line("m_naan", 4), line("m_mint_lemon", 4)], createdMinAgo: 130, prepMinAgo: 127, readyMinAgo: 108, paidMinAgo: 70, cashier: "Bilal Ahmed" },
    { source: "WAITER", status: "PAID", ...W2, tableId: "tb_03", items: [line("m_white_handi", 1), line("m_naan", 2), line("m_kheer", 2)], createdMinAgo: 105, prepMinAgo: 101, readyMinAgo: 80, paidMinAgo: 48, cashier: "Bilal Ahmed" },
    { source: "TABLE_KIOSK", status: "PAID", ...KIOSK("tb_17"), tableId: "tb_17", items: [line("m_biryani", 2), line("m_chai", 2)], createdMinAgo: 90, prepMinAgo: 88, readyMinAgo: 80, paidMinAgo: 32, cashier: "Bilal Ahmed" },
  ];
  paidToday.forEach(mk);

  // Live floor right now
  mk({ source: "WAITER", status: "READY", ...W1, tableId: "tb_05", items: [line("m_mutton_karahi", 1), line("m_naan", 4, "Extra crispy"), line("m_mint_lemon", 3)], createdMinAgo: 34, prepMinAgo: 31, readyMinAgo: 3 });
  mk({ source: "TABLE_KIOSK", status: "READY", ...KIOSK("tb_10"), tableId: "tb_10", items: [line("m_biryani", 2), line("m_lassi", 2)], createdMinAgo: 19, prepMinAgo: 17, readyMinAgo: 6 });
  mk({ source: "WAITER", status: "PREPARING", ...W2, tableId: "tb_14", items: [line("m_bbq_platter", 1), line("m_malai_boti", 1), line("m_naan", 6), line("m_chai", 6)], createdMinAgo: 23, prepMinAgo: 21 });
  mk({ source: "TABLE_KIOSK", status: "PREPARING", ...KIOSK("tb_09"), tableId: "tb_09", items: [line("m_chicken_karahi", 1, "Less spicy, no green chillies"), line("m_naan", 3)], createdMinAgo: 14, prepMinAgo: 12 });
  mk({ source: "WAITER", status: "PREPARING", ...W1, tableId: "tb_02", items: [line("m_zinger", 2, "No mayo on one"), line("m_fries", 1)], createdMinAgo: 9, prepMinAgo: 8 });
  mk({ source: "CASHIER_WALKIN", status: "PREPARING", actor: "Bilal Ahmed", actorEmail: "bilal@savorygrill.pk", role: "CASHIER", type: "TAKEAWAY", items: [line("m_seekh", 2), line("m_naan", 4), line("m_wrap", 2)], createdMinAgo: 7, prepMinAgo: 6 });
  mk({ source: "WAITER", status: "PENDING", ...W3, tableId: "tb_16", items: [line("m_white_handi", 1), line("m_pulao", 2), line("m_naan", 2)], createdMinAgo: 3 });
  mk({ source: "TABLE_KIOSK", status: "PENDING", ...KIOSK("tb_18"), tableId: "tb_18", items: [line("m_club", 1), line("m_fries", 1), line("m_mint_lemon", 2)], createdMinAgo: 1 });
  // Table 07 waiting for bill
  const billing = mk({ source: "WAITER", status: "READY", ...W2, tableId: "tb_07", items: [line("m_chicken_karahi", 1), line("m_naan", 3), line("m_chai", 2)], createdMinAgo: 52, prepMinAgo: 50, readyMinAgo: 28 });
  const t7 = tables.find((t) => t.id === "tb_07")!;
  t7.status = "BILLING";
  t7.active_order_id = billing.id;

  /* ------------------------------ Shifts & refunds ------------------------------ */
  const sumPaid = (cashier: string) =>
    orders
      .filter((o) => o.cashier_name_snapshot === cashier && o.paid_at)
      .reduce((s, o) => s + Number(o.gross_total_pkr) - Number(o.discount_pkr), 0);

  const refunds: RefundLedgerEntryDTO[] = [
    {
      id: "rf_1",
      order_id: orders.find((o) => o.status === "REFUNDED")!.id,
      order_number: orders.find((o) => o.status === "REFUNDED")!.order_number,
      refund_type: "FULL",
      reason_category: "FOOD_QUALITY",
      reason_note: "Steak served well-done after guest asked for medium; guest declined a re-fire.",
      refund_amount_pkr: "3800.00",
      cashier_name_snapshot: "Bilal Ahmed",
      shift_id: "sh_bilal_eve",
      created_at: ago(82),
    },
    {
      id: "rf_2",
      order_id: orders.find((o) => o.status === "PARTIALLY_REFUNDED")!.id,
      order_number: orders.find((o) => o.status === "PARTIALLY_REFUNDED")!.order_number,
      refund_type: "PARTIAL",
      reason_category: "WRONG_ORDER",
      reason_note: "One mint margarita served instead of fresh lime; returned untouched.",
      refund_amount_pkr: "350.00",
      cashier_name_snapshot: "Hamza Iqbal",
      shift_id: "sh_hamza_morn",
      created_at: ago(236),
    },
    {
      id: "rf_3",
      order_id: "o_1019",
      order_number: "RP-1019",
      refund_type: "PARTIAL",
      reason_category: "DELAY",
      reason_note: "Karahi took 46 minutes on a full Friday night; comped one naan basket.",
      refund_amount_pkr: "450.00",
      cashier_name_snapshot: "Abdullah",
      shift_id: "sh_abdullah_old",
      created_at: daysAgo(34, 30),
    },
  ];

  const bilalGross = sumPaid("Bilal Ahmed");
  const hamzaGross = sumPaid("Hamza Iqbal");
  const shifts: CashierShiftDTO[] = [
    {
      id: "sh_hamza_morn",
      cashier_name_snapshot: "Hamza Iqbal",
      cashier_email_snapshot: "hamza@savorygrill.pk",
      shift_label: "Morning",
      opened_at: ago(560),
      closed_at: ago(200),
      opening_float_pkr: "10000.00",
      gross_collected_pkr: hamzaGross.toFixed(2),
      refunds_total_pkr: "350.00",
      refund_count: 1,
      net_expected_pkr: (10000 + hamzaGross - 350).toFixed(2),
    },
    {
      id: "sh_bilal_eve",
      cashier_name_snapshot: "Bilal Ahmed",
      cashier_email_snapshot: "bilal@savorygrill.pk",
      shift_label: "Evening",
      opened_at: ago(195),
      closed_at: null,
      opening_float_pkr: "15000.00",
      gross_collected_pkr: bilalGross.toFixed(2),
      refunds_total_pkr: "3800.00",
      refund_count: 1,
      net_expected_pkr: (15000 + bilalGross - 3800).toFixed(2),
    },
  ];

  /* ------------------------------ Stock ledger ------------------------------ */
  const stockLedger: StockLedgerEntryDTO[] = [
    { id: "sl_1", ingredient_name_snapshot: "Chicken (bone-in)", movement_type: "PURCHASE", previous_qty: 12.4, delta_qty: 30, new_qty: 42.4, unit: "kg", order_number_snapshot: null, actor_name_snapshot: "Ayesha Siddiqui", note: "Supplier: Big Bird Poultry · Inv #BB-2291", created_at: ago(610) },
    { id: "sl_2", ingredient_name_snapshot: "Chicken (bone-in)", movement_type: "RECIPE_DEDUCTION", previous_qty: 42.4, delta_qty: -0.5, new_qty: 41.9, unit: "kg", order_number_snapshot: "RP-1103", actor_name_snapshot: "Main Kitchen Display", note: "Chicken Karahi (Half) ×1", created_at: ago(417) },
    { id: "sl_3", ingredient_name_snapshot: "Mutton", movement_type: "RECIPE_DEDUCTION", previous_qty: 10.2, delta_qty: -1, new_qty: 9.2, unit: "kg", order_number_snapshot: "RP-1106", actor_name_snapshot: "Main Kitchen Display", note: "Mutton Karahi (Full) ×1", created_at: ago(226) },
    { id: "sl_4", ingredient_name_snapshot: "Takeaway box", movement_type: "MANUAL_ADJUSTMENT", previous_qty: 14, delta_qty: -14, new_qty: 0, unit: "pcs", order_number_snapshot: null, actor_name_snapshot: "Ayesha Siddiqui", note: "Physical count: boxes damaged by rain in store room", created_at: ago(300) },
    { id: "sl_5", ingredient_name_snapshot: "Beef undercut", movement_type: "SPOILAGE", previous_qty: 7.15, delta_qty: -0.35, new_qty: 6.8, unit: "kg", order_number_snapshot: "RP-1108", actor_name_snapshot: "Bilal Ahmed", note: "Refund loss: steak already cooked (not returned to stock)", created_at: ago(82) },
    { id: "sl_6", ingredient_name_snapshot: "Desi ghee", movement_type: "RECIPE_DEDUCTION", previous_qty: 3.22, delta_qty: -0.12, new_qty: 3.1, unit: "kg", order_number_snapshot: "RP-1106", actor_name_snapshot: "Main Kitchen Display", note: "Mutton Karahi (Full) ×1", created_at: ago(226) },
    { id: "sl_7", ingredient_name_snapshot: "Basmati rice", movement_type: "PURCHASE", previous_qty: 2.5, delta_qty: 5, new_qty: 7.5, unit: "kg", order_number_snapshot: null, actor_name_snapshot: "Ayesha Siddiqui", note: "Emergency purchase · local market", created_at: ago(1440 + 120) },
  ];

  /* ------------------------------ Expenses ------------------------------ */
  const expenses: ExpenseLedgerEntryDTO[] = [
    { id: "ex_1", category: "RENT", amount_pkr: "380000.00", note: "December rent · F-7 Markaz", recorded_by_snapshot: "Ayesha Siddiqui", expense_date: daysAgo(11).slice(0, 10), created_at: daysAgo(11) },
    { id: "ex_2", category: "SALARIES", amount_pkr: "612000.00", note: "November payroll (14 staff)", recorded_by_snapshot: "Ayesha Siddiqui", expense_date: daysAgo(10).slice(0, 10), created_at: daysAgo(10) },
    { id: "ex_3", category: "ELECTRICITY", amount_pkr: "96400.00", note: "IESCO bill", recorded_by_snapshot: "Ayesha Siddiqui", expense_date: daysAgo(6).slice(0, 10), created_at: daysAgo(6) },
    { id: "ex_4", category: "GAS", amount_pkr: "41250.00", note: "SNGPL + 2 LPG cylinders", recorded_by_snapshot: "Ayesha Siddiqui", expense_date: daysAgo(4).slice(0, 10), created_at: daysAgo(4) },
    { id: "ex_5", category: "OTHER", amount_pkr: "18500.00", note: "Tandoor repair", recorded_by_snapshot: "Ayesha Siddiqui", expense_date: daysAgo(2).slice(0, 10), created_at: daysAgo(2) },
    { id: "ex_6", category: "TAXES", amount_pkr: "54800.00", note: "PRA sales tax deposit", recorded_by_snapshot: "Ayesha Siddiqui", expense_date: daysAgo(1).slice(0, 10), created_at: daysAgo(1) },
  ];

  /* ------------------------------ Reviews ------------------------------ */
  const reviews: GuestReviewRecordDTO[] = [
    { id: "rv_1", order_number: "RP-1042", served_by_snapshot: "Ali Raza", floor_table_snapshot: "Ground Floor · T-05", overall_rating: 5, comment: "Karahi was perfect, gravy and meat super tender. Ali was very polite.", sentiment: "POSITIVE", aspects: { taste: 5, service_speed: 4, cleanliness: 5, hospitality: 5, value: 4 }, evidence_quotes: ["meat super tender", "very polite"], manager_alert: false, created_at: daysAgo(32) },
    { id: "rv_2", order_number: "RP-1108", served_by_snapshot: "T-15 Kiosk", floor_table_snapshot: "Rooftop · T-15", overall_rating: 2, comment: "Steak overcooked, asked for medium. Staff handled refund well though.", sentiment: "NEGATIVE", aspects: { taste: 1, service_speed: 3, cleanliness: 4, hospitality: 4, value: 1 }, evidence_quotes: ["Steak overcooked", "handled refund well"], manager_alert: true, created_at: ago(75) },
    { id: "rv_3", order_number: "RP-1106", served_by_snapshot: "Usman Tariq", floor_table_snapshot: "Ground Floor · T-07", overall_rating: 5, comment: "Khana bohat zabardast tha aur service fast thi!", sentiment: "POSITIVE", aspects: { taste: 5, service_speed: 5, hospitality: 5, value: 4 }, evidence_quotes: ["khana bohat zabardast", "service fast"], manager_alert: false, created_at: ago(140) },
    { id: "rv_4", order_number: "RP-1105", served_by_snapshot: "Ali Raza", floor_table_snapshot: "Family Hall · T-11", overall_rating: 4, comment: "Great BBQ platter. Drinks mix-up but they fixed it quickly.", sentiment: "POSITIVE", aspects: { taste: 5, service_speed: 3, cleanliness: 4, hospitality: 4, value: 4 }, evidence_quotes: ["Great BBQ platter", "fixed it quickly"], manager_alert: false, created_at: ago(230) },
    { id: "rv_5", order_number: "RP-1104", served_by_snapshot: "Sana Javed", floor_table_snapshot: "Ground Floor · T-04", overall_rating: 3, comment: "Biryani achi thi lekin AC kaam nahi kar raha tha. Thora garam tha hall.", sentiment: "NEUTRAL", aspects: { taste: 4, service_speed: 4, cleanliness: 3, hospitality: 4, value: 3 }, evidence_quotes: ["AC kaam nahi kar raha tha"], manager_alert: false, created_at: ago(320) },
    { id: "rv_6", order_number: "RP-1094", served_by_snapshot: "Usman Tariq", floor_table_snapshot: "Rooftop · T-17", overall_rating: 5, comment: "Rooftop view and the chai, both 10/10.", sentiment: "POSITIVE", aspects: { taste: 5, cleanliness: 5, hospitality: 5, value: 5 }, evidence_quotes: ["both 10/10"], manager_alert: false, created_at: daysAgo(1, 200) },
    { id: "rv_7", order_number: "RP-1089", served_by_snapshot: "Ali Raza", floor_table_snapshot: "Family Hall · T-13", overall_rating: 4, comment: "Family hall was clean, kids loved the kulfi. Naan came a little late.", sentiment: "POSITIVE", aspects: { taste: 4, service_speed: 3, cleanliness: 5, hospitality: 4, value: 4 }, evidence_quotes: ["kids loved the kulfi", "Naan came a little late"], manager_alert: false, created_at: daysAgo(1, 500) },
    { id: "rv_8", order_number: "RP-1071", served_by_snapshot: "Sana Javed", floor_table_snapshot: "Ground Floor · T-01", overall_rating: 1, comment: "Waited 40 minutes for karahi, nobody updated us.", sentiment: "NEGATIVE", aspects: { taste: 3, service_speed: 1, hospitality: 2, value: 2 }, evidence_quotes: ["Waited 40 minutes", "nobody updated us"], manager_alert: true, created_at: daysAgo(2, 100) },
  ];

  /* ------------------------------ Audit ------------------------------ */
  const audit: AuditEventDTO[] = [
    { id: "au_1", scope: "PLATFORM", tenant_name_snapshot: "Charsi Tikka Point", actor_name_snapshot: "Massna Ijaz", actor_role_snapshot: "PLATFORM_OWNER", action: "TENANT_CREATED", details: "Rawalpindi · expires in 90 days · manager adeel@charsitikka.pk", created_at: daysAgo(9) },
    { id: "au_2", scope: "PLATFORM", tenant_name_snapshot: "Savory Grill", actor_name_snapshot: "Massna Ijaz", actor_role_snapshot: "PLATFORM_OWNER", action: "EXPIRY_EXTENDED", details: "+3 months · new expiry in 42 days", created_at: daysAgo(6) },
    { id: "au_3", scope: "PLATFORM", tenant_name_snapshot: "Lahori Tandoor", actor_name_snapshot: "System", actor_role_snapshot: "PLATFORM_OWNER", action: "TENANT_AUTO_EXPIRED", details: "expires_at reached · 8 staff + 16 table logins locked", created_at: daysAgo(3) },
    { id: "au_4", scope: "PLATFORM", tenant_name_snapshot: "Saffron Table", actor_name_snapshot: "Massna Ijaz", actor_role_snapshot: "PLATFORM_OWNER", action: "TENANT_SUSPENDED", details: "Manual suspension · pending contract renewal", created_at: daysAgo(2) },
    { id: "au_5", scope: "PLATFORM", tenant_name_snapshot: "Chai Adda", actor_name_snapshot: "Massna Ijaz", actor_role_snapshot: "PLATFORM_OWNER", action: "MANAGER_PASSWORD_RESET", details: "Temporary password issued to hira@chaiadda.pk", created_at: daysAgo(1, 90) },
    { id: "au_6", scope: "TENANT", tenant_name_snapshot: "Savory Grill", actor_name_snapshot: "Ayesha Siddiqui", actor_role_snapshot: "MANAGER", action: "STAFF_REASSIGNED", details: "Account #14 renamed Abdullah → Hamza Iqbal (history unchanged)", created_at: daysAgo(31) },
    { id: "au_7", scope: "TENANT", tenant_name_snapshot: "Savory Grill", actor_name_snapshot: "Ayesha Siddiqui", actor_role_snapshot: "MANAGER", action: "MENU_PRICE_CHANGED", details: "Mutton Karahi (Full) PKR 2,750 → PKR 2,950", created_at: daysAgo(12) },
    { id: "au_8", scope: "TENANT", tenant_name_snapshot: "Savory Grill", actor_name_snapshot: "Bilal Ahmed", actor_role_snapshot: "CASHIER", action: "ORDER_REFUNDED", details: "RP-1108 · FULL · Food quality · PKR 3,800", created_at: ago(82) },
  ];

  const loyalty: LoyaltyCustomer[] = [
    { phone: "03001234567", name: "Omar Farooq", points: 420, visits: 14 },
    { phone: "03215550199", name: "Nimra Khalid", points: 120, visits: 4 },
    { phone: "03339876543", name: "Taimoor Shah", points: 860, visits: 27 },
  ];

  const requests: TableRequest[] = [
    { id: "rq_1", table_id: "tb_07", table_name: "T-07", floor_name: "Ground Floor", kind: "REQUEST_BILL", created_at: ago(2), resolved: false },
    { id: "rq_2", table_id: "tb_10", table_name: "T-10", floor_name: "Family Hall", kind: "CALL_WAITER", created_at: ago(1), resolved: false },
  ];

  const reviewTokens: ReviewTokenRecord[] = orders
    .filter((o) => o.qr_review_token)
    .map((o) => ({
      token: o.qr_review_token!,
      order_id: o.id,
      state: o.order_number === "RP-1042" ? "USED" : "VALID",
    }));
  reviewTokens.push({ token: "qr_expired_demo", order_id: orders[0].id, state: "EXPIRED" });

  return {
    version: 3,
    anchor,
    tenants,
    lifecycle,
    staff,
    floors,
    tables,
    categories,
    menu,
    unitsSold30d,
    ingredients,
    stockLedger,
    orders,
    refunds,
    shifts,
    expenses,
    reviews,
    audit,
    loyalty,
    requests,
    reviewTokens,
    orderSeq: seq,
    // Usman is already on the floor; Ali starts his shift after signing in.
    waiterShifts: { u_w2: ago(80) },
  };
}

/** Fixed anchor used only for the server-rendered first paint (client swaps to "now"). */
export const SERVER_ANCHOR = Date.UTC(2026, 11, 12, 15, 0, 0);
