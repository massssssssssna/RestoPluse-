/**
 * RestoPulse+ Core Domain DTOs (Section 11 of RestoPulse_Master_Specification.pdf)
 * Shared 1:1 contract between the Next.js frontend mock adapter and upcoming Django 5 DRF serializers.
 * All PKR totals travel as decimal strings (never JS floats) and timestamps as ISO-8601 UTC.
 */

export type UserRole =
  | "PLATFORM_OWNER"
  | "MANAGER"
  | "WAITER"
  | "CASHIER"
  | "KDS"
  | "TABLE_CUSTOMER";

export type TenantStatus = "ACTIVE" | "EXPIRING_SOON" | "EXPIRED" | "SUSPENDED";

export type OrderSource = "WAITER" | "TABLE_KIOSK" | "CASHIER_WALKIN";

export type OrderStatus =
  | "PENDING"
  | "PREPARING"
  | "READY"
  | "PAID"
  | "PARTIALLY_REFUNDED"
  | "REFUNDED"
  | "CANCELLED";

export type RefundReasonCategory =
  | "RETURNED_DISH"
  | "WRONG_ORDER"
  | "FOOD_QUALITY"
  | "BILLING_MISTAKE"
  | "DELAY"
  | "OTHER";

export type MenuQuadrant =
  | "Q1_PREMIUM_BESTSELLER"
  | "Q2_VOLUME_DRIVER"
  | "Q3_OVERPRICED_SLOW"
  | "Q4_UNDERPERFORMER";

export interface SessionUserDTO {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  tenant_id: string | null;
  tenant_name: string | null;
  tenant_city: string | null;
  tenant_expires_at: string | null;
  floor_id?: string | null;
  floor_name?: string | null;
  table_id?: string | null;
  table_name?: string | null;
}

export interface TenantDTO {
  id: string;
  name: string;
  city: string;
  business_type: string;
  contact_phone: string;
  is_active: boolean;
  status: TenantStatus;
  registered_at: string;
  expires_at: string;
  manager_name: string;
  manager_email: string;
  staff_count: number;
  table_count: number;
  kds_count: 0 | 1;
}

export interface StaffAccountDTO {
  id: string;
  tenant_id: string;
  name: string;
  email: string;
  role: Exclude<UserRole, "PLATFORM_OWNER" | "MANAGER" | "TABLE_CUSTOMER">;
  shift_label?: string | null;
  is_active: boolean;
  created_at: string;
}

export interface FloorDTO {
  id: string;
  tenant_id: string;
  name: string;
  display_order: number;
}

export type TableVisualStatus =
  | "AVAILABLE"
  | "OCCUPIED"
  | "PREPARING"
  | "READY_TO_SERVE"
  | "BILLING";

export interface DiningTableDTO {
  id: string;
  tenant_id: string;
  floor_id: string;
  floor_name: string;
  name: string;
  seats: number;
  kiosk_email: string;
  status: TableVisualStatus;
  active_order_id: string | null;
  is_active: boolean;
}

export interface TableKioskSessionDTO {
  tenant_id: string;
  restaurant_name: string;
  city: string;
  floor_id: string;
  floor_name: string;
  table_id: string;
  table_name: string;
  seats: number;
  active_order_id: string | null;
  active_order_status: OrderStatus | null;
}

export interface MenuCategoryDTO {
  id: string;
  tenant_id: string;
  name: string;
  display_order: number;
}

export interface RecipeLineDTO {
  ingredient_id: string;
  ingredient_name: string;
  unit: string;
  quantity_required: number;
  yield_factor: number;
}

export interface MenuItemDTO {
  id: string;
  tenant_id: string;
  category_id: string;
  category_name: string;
  name: string;
  description: string;
  selling_price_pkr: string;
  image_url: string | null;
  prep_minutes: number;
  is_available: boolean;
  is_trending?: boolean;
  dietary_tags?: string[];
  recipe: RecipeLineDTO[];
}

export interface IngredientDTO {
  id: string;
  tenant_id: string;
  name: string;
  unit: "g" | "kg" | "ml" | "L" | "pcs";
  current_stock: number;
  min_reorder_threshold: number;
  weighted_avg_cost_pkr: string;
  status: "HEALTHY" | "LOW_STOCK" | "OUT_OF_STOCK";
}

export interface StockLedgerEntryDTO {
  id: string;
  ingredient_name_snapshot: string;
  movement_type: "PURCHASE" | "RECIPE_DEDUCTION" | "MANUAL_ADJUSTMENT" | "SPOILAGE";
  previous_qty: number;
  delta_qty: number;
  new_qty: number;
  unit: string;
  order_number_snapshot: string | null;
  actor_name_snapshot: string;
  note: string;
  created_at: string;
}

export interface OrderItemSnapshotDTO {
  id: string;
  menu_item_id: string | null;
  item_name_snapshot: string;
  qty: number;
  unit_price_snapshot?: string; // Strictly omitted on /kitchen KDS payloads
  line_total_pkr?: string; // Strictly omitted on /kitchen KDS payloads
  notes?: string;
}

export interface OrderSnapshotDTO {
  id: string;
  tenant_id: string;
  order_number: string; // e.g. "RP-1042"
  source: OrderSource;
  order_type: "DINE_IN" | "TAKEAWAY";
  status: OrderStatus;
  actor_name_snapshot: string; // Frozen point-in-time name (e.g. stays "Abdullah" forever)
  actor_email_snapshot: string;
  actor_role_snapshot: UserRole;
  floor_name_snapshot: string | null;
  table_name_snapshot: string | null;
  gross_total_pkr?: string; // Omitted on /kitchen KDS
  discount_pkr?: string;
  refunded_total_pkr?: string;
  net_total_pkr?: string;
  cashier_name_snapshot?: string | null;
  shift_id?: string | null;
  qr_review_token?: string | null;
  items: OrderItemSnapshotDTO[];
  created_at: string;
  preparing_at?: string | null;
  ready_at?: string | null;
  paid_at?: string | null;
}

export interface CashierShiftDTO {
  id: string;
  cashier_name_snapshot: string;
  cashier_email_snapshot: string;
  shift_label: string;
  opened_at: string;
  closed_at: string | null;
  opening_float_pkr: string;
  gross_collected_pkr: string;
  refunds_total_pkr: string;
  refund_count: number;
  net_expected_pkr: string;
}

export interface RefundLedgerEntryDTO {
  id: string;
  order_id: string;
  order_number: string;
  refund_type: "FULL" | "PARTIAL";
  reason_category: RefundReasonCategory;
  reason_note: string; // Mandatory min 15 chars
  refund_amount_pkr: string;
  cashier_name_snapshot: string;
  shift_id: string;
  created_at: string;
}

export interface ExpenseLedgerEntryDTO {
  id: string;
  category: "RENT" | "ELECTRICITY" | "GAS" | "SALARIES" | "TAXES" | "OTHER";
  amount_pkr: string;
  note: string;
  recorded_by_snapshot: string;
  expense_date: string;
  created_at: string;
}

export interface MenuMatrixPointDTO {
  menu_item_id: string;
  name: string;
  category: string;
  selling_price_pkr: number; // Y-Axis (NO PROFIT MARGIN AXIS)
  units_sold: number; // X-Axis (includes 0-sale active dishes)
  quadrant: MenuQuadrant;
  action_hint: string;
}

export interface MenuMatrixResponseDTO {
  median_price_pkr: number;
  median_units_sold: number;
  points: MenuMatrixPointDTO[];
}

export interface ReviewTokenInfoDTO {
  valid: boolean;
  reason?: "already_used" | "expired" | "invalid";
  message?: string;
  restaurant_name: string;
  restaurant_city?: string;
  order_id: string;
  order_number: string;
  floor_name: string | null;
  table_name: string | null;
  seats?: number | null;
  served_by_snapshot: string;
  created_at: string;
  items: {
    menu_item_id: string;
    name: string;
    qty: number;
  }[];
}

export interface ReviewAspectsPayload {
  taste?: number;
  service_speed?: number;
  cleanliness?: number;
  hospitality?: number;
  value?: number;
}

export interface ReviewSubmitPayload {
  token: string;
  overall_rating: 1 | 2 | 3 | 4 | 5;
  comment: string; // 3..1800 chars (EN / Urdu / Roman Urdu)
  dish_ratings: {
    menu_item_id: string;
    rating: number;
    note?: string;
  }[];
  aspects?: ReviewAspectsPayload;
}

export interface GuestReviewRecordDTO {
  id: string;
  order_number: string;
  served_by_snapshot: string;
  floor_table_snapshot: string;
  overall_rating: number;
  comment: string;
  sentiment: "POSITIVE" | "NEUTRAL" | "NEGATIVE";
  aspects: ReviewAspectsPayload;
  evidence_quotes: string[];
  manager_alert: boolean;
  created_at: string;
}

export interface AuditEventDTO {
  id: string;
  scope: "PLATFORM" | "TENANT";
  tenant_name_snapshot: string | null;
  actor_name_snapshot: string;
  actor_role_snapshot: UserRole;
  action: string;
  details: string;
  created_at: string;
}
