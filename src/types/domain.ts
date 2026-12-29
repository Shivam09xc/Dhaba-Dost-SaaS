export type Role = 'owner' | 'cashier' | 'waiter' | 'kitchen';

export type GstMode = 'off' | 'exclusive' | 'inclusive';

export type TableStatus = 'free' | 'occupied' | 'bill_pending';

export type OrderType = 'dine_in' | 'parcel';

export type OrderStatus = 'open' | 'billed' | 'cancelled';

export type KotStatus = 'new' | 'cooking' | 'ready' | 'served';

export type PaymentMode = 'cash' | 'upi' | 'card' | 'udhaar';

export type BillStatus = 'final' | 'cancelled';

export type Language = 'hi' | 'en';

export type PlanId = 'free' | 'basic' | 'pro' | 'hotel';

export interface Restaurant {
  id: string;
  name: string;
  address: string;
  phone: string;
  gstin: string;
  gst_mode: GstMode;
  /** GST rate in basis points, e.g. 500 = 5%, 1800 = 18%. Never hard-coded. */
  gst_rate_bps: number;
  upi_id: string;
  upi_payee_name?: string;
  /** Series prefix for this device so offline bills never collide, e.g. "A" */
  device_series: string;
  /** Cashier max discount percent (0-100) */
  cashier_max_discount_pct: number;
  plan_id: PlanId;
  trial_ends_at: string;
  onboarded: boolean;
  created_at: string;
  updated_at: string;
}

export interface StaffUser {
  id: string;
  restaurant_id: string;
  name: string;
  phone: string;
  role: Role;
  /** Hashed PIN only (never plaintext in persistent storage) */
  pin_hash: string;
  active: boolean;
  failed_attempts: number;
  locked_until: string | null;
  created_at: string;
}

export interface Category {
  id: string;
  restaurant_id: string;
  name: string;
  name_hi: string;
  sort_order: number;
}

export interface MenuItem {
  id: string;
  restaurant_id: string;
  category_id: string;
  name: string;
  name_hi: string;
  veg: boolean;
  available: boolean;
  sort_order: number;
}

export interface ItemVariant {
  id: string;
  restaurant_id: string;
  item_id: string;
  label: string; // e.g. "Full", "Half", "Regular"
  price_paise: number; // integer paise only!
}

export interface DiningTable {
  id: string;
  restaurant_id: string;
  name: string; // e.g. "T1", "T2"
  area: string; // e.g. "Hall", "Bahar", "AC"
  seats: number;
  status: TableStatus;
  active_order_id: string | null;
}

export interface Order {
  id: string;
  restaurant_id: string;
  table_id: string | null;
  table_label: string; // e.g. "T3" or "Parcel #12"
  type: OrderType;
  status: OrderStatus;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface OrderItem {
  id: string;
  restaurant_id: string;
  order_id: string;
  variant_id: string;
  item_id: string;
  name_snapshot: string;
  name_hi_snapshot: string;
  variant_label: string;
  price_snapshot_paise: number; // integer paise
  qty: number;
  note: string;
  kot_id: string | null; // null until sent to kitchen
  cancelled: boolean;
  cancel_reason?: string;
}

export interface Kot {
  id: string;
  restaurant_id: string;
  order_id: string;
  table_label: string;
  number: number;
  status: KotStatus;
  items: {
    name: string;
    name_hi: string;
    variant_label: string;
    qty: number;
    note: string;
  }[];
  created_at: string;
  updated_at: string;
}

export interface PaymentLine {
  id: string;
  restaurant_id: string;
  bill_id: string;
  mode: PaymentMode;
  amount_paise: number;
  customer_id?: string;
  customer_name?: string;
  reference_id?: string;
  confirmed_by?: string;
  confirmed_at?: string;
  created_at: string;
}

export interface BillLineSnapshot {
  name: string;
  name_hi: string;
  variant_label: string;
  qty: number;
  unit_price_paise: number;
  line_total_paise: number;
}

export interface Bill {
  id: string;
  restaurant_id: string;
  order_id: string;
  bill_no: string; // e.g. A/26-27/00001
  financial_year: string; // e.g. 26-27
  table_label: string;
  order_type: OrderType;
  items: BillLineSnapshot[];
  subtotal_paise: number;
  discount_paise: number;
  discount_label: string;
  taxable_paise: number;
  cgst_paise: number;
  sgst_paise: number;
  gst_rate_bps: number;
  gst_mode: GstMode;
  round_off_paise: number;
  total_paise: number;
  cash_tendered_paise?: number;
  change_paise?: number;
  status: BillStatus;
  cancel_reason?: string;
  cancelled_by?: string;
  cancelled_at?: string;
  payments: PaymentLine[];
  created_by: string;
  created_at: string;
}

export interface Customer {
  id: string;
  restaurant_id: string;
  name: string;
  phone: string;
  balance_paise: number; // positive = customer owes dhaba (udhaar)
  created_at: string;
}

export interface BillCounter {
  id: string; // `${restaurant_id}|${financial_year}|${device_series}`
  restaurant_id: string;
  financial_year: string;
  device_series: string;
  last_number: number;
  updated_at: string;
}

export interface KhataEntry {
  id: string;
  restaurant_id: string;
  customer_id: string;
  type: 'debit' | 'credit'; // debit = udhaar diya, credit = paisa mila
  amount_paise: number;
  note: string;
  bill_id?: string;
  created_at: string;
}

export interface Expense {
  id: string;
  restaurant_id: string;
  category: string;
  amount_paise: number;
  note: string;
  date: string; // YYYY-MM-DD
  created_by: string;
  created_at: string;
}

export interface StockItem {
  id: string;
  restaurant_id: string;
  name: string;
  unit: string; // kg, L, packet, pcs
  qty: number;
  low_limit: number;
  updated_at: string;
}

export interface StockMove {
  id: string;
  restaurant_id: string;
  stock_item_id: string;
  type: 'in' | 'out';
  qty: number;
  note: string;
  created_at: string;
}

export interface DayClosing {
  id: string;
  restaurant_id: string;
  date: string; // YYYY-MM-DD
  expected_cash_paise: number;
  actual_cash_paise: number;
  difference_paise: number;
  note: string;
  closed_by: string;
  created_at: string;
}

export interface AuditLog {
  id: string;
  restaurant_id: string;
  user_id: string;
  user_name: string;
  action: string;
  record_type: string;
  record_id: string;
  detail: string;
  created_at: string;
}

export interface SyncQueueItem {
  id: string; // client-generated idempotency key
  restaurant_id: string;
  table: string;
  operation: 'upsert' | 'insert' | 'update';
  record_id: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'syncing' | 'synced' | 'failed';
  attempts: number;
  last_error?: string;
  next_retry_at?: string;
  created_at: string;
}
