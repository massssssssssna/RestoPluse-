/**
 * Server-computed analytics kept next to the live data, in the same shapes the charts already use.
 * Filled only in django mode; the mock analytics fall back to their local maths when it's absent.
 */
import type { MenuMatrixResponseDTO, RefundReasonCategory } from "@/lib/types/domain";

export interface LiveDailyPoint {
  day: string;
  label: string;
  gross: number;
  refunds: number;
  net: number;
  orders: number;
  refundCount: number;
}

export interface LiveForecastRow {
  day: string;
  actual: number | null;
  forecast: number | null;
  band: [number, number] | null;
}

export interface SalesForecast {
  method: string;
  note: string | null;
  /** Weighted % error when the model forecast last week without seeing it. */
  errorPct: number | null;
  trainedOnDays: number;
  total: number;
  low: number;
  high: number;
  /** 21 days of actual net sales, then the forecast days with an 80% band. */
  rows: LiveForecastRow[];
}

export interface LiveAnalytics {
  /** Today's KPIs from /analytics/kpis?range=today */
  today: { gross: number; refunds: number; refundCount: number; net: number; paidCount: number; aov: number; active: number } | null;
  /** 60 closed+open PKT days, oldest first, from /analytics/revenue?range=60d */
  revenue: LiveDailyPoint[];
  /** Menu matrix per period ("1" | "7" | "30") */
  matrix: Record<string, MenuMatrixResponseDTO>;
  peakHours: { hour: string; table: number; waiter: number; takeaway: number }[];
  refundReasons: { key: RefundReasonCategory; label: string; count: number; amount: number }[];
  salesVsExpenses: { label: string; net: number; overheads: number }[];
  sentiment: { aspect: string; positive: number; neutral: number; negative: number; avg: number }[];
  /** ingredient id -> 14 days actual + 7 days forecast */
  forecast: Record<string, LiveForecastRow[]>;
  forecastOrder: string[];
  /** Holt-Winters net-sales forecast from /analytics/sales-forecast (null if it failed). */
  salesForecast?: SalesForecast | null;
}
