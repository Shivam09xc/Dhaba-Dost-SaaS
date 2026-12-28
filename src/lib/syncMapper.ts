/**
 * Maps local Dexie records strictly to the columns defined in
 * `supabase/migrations/0001_initial_schema.sql`.
 * Prevents PostgREST PGRST204 "Could not find column" errors when flushing
 * offline sync queue payloads to Supabase Postgres.
 */

const ALLOWED_COLUMNS: Record<string, readonly string[]> = {
  restaurants: [
    'id',
    'name',
    'address',
    'phone',
    'gstin',
    'gst_mode',
    'gst_rate_bps',
    'upi_id',
    'device_series',
    'cashier_max_discount_pct',
    'plan_id',
    'trial_ends_at',
    'created_at',
  ],
  users: [
    'id',
    'restaurant_id',
    'name',
    'phone',
    'role',
    'pin_hash',
    'active',
    'failed_attempts',
    'locked_until',
    'created_at',
  ],
  categories: ['id', 'restaurant_id', 'name', 'name_hi', 'sort_order'],
  menu_items: ['id', 'restaurant_id', 'category_id', 'name', 'name_hi', 'veg', 'available', 'sort_order'],
  item_variants: ['id', 'restaurant_id', 'item_id', 'label', 'price_paise'],
  tables: ['id', 'restaurant_id', 'name', 'area', 'seats', 'status'],
  orders: ['id', 'restaurant_id', 'table_id', 'type', 'status', 'created_by', 'created_at'],
  kots: ['id', 'restaurant_id', 'order_id', 'number', 'status', 'created_at'],
  order_items: [
    'id',
    'restaurant_id',
    'order_id',
    'variant_id',
    'name_snapshot',
    'price_snapshot_paise',
    'qty',
    'note',
    'kot_id',
    'cancelled',
    'cancel_reason',
  ],
  bills: [
    'id',
    'restaurant_id',
    'order_id',
    'financial_year',
    'bill_no',
    'subtotal_paise',
    'discount_paise',
    'cgst_paise',
    'sgst_paise',
    'round_off_paise',
    'total_paise',
    'status',
    'cancel_reason',
    'created_at',
  ],
  payments: ['id', 'restaurant_id', 'bill_id', 'mode', 'amount_paise', 'created_at'],
  customers: ['id', 'restaurant_id', 'name', 'phone', 'balance_paise', 'created_at'],
  khata_entries: ['id', 'restaurant_id', 'customer_id', 'type', 'amount_paise', 'note', 'bill_id', 'created_at'],
  expenses: ['id', 'restaurant_id', 'category', 'amount_paise', 'note', 'date', 'created_by', 'created_at'],
  stock_items: ['id', 'restaurant_id', 'name', 'unit', 'qty', 'low_limit', 'updated_at'],
  stock_moves: ['id', 'restaurant_id', 'stock_item_id', 'type', 'qty', 'note', 'created_at'],
  day_closings: [
    'id',
    'restaurant_id',
    'date',
    'expected_cash_paise',
    'actual_cash_paise',
    'difference_paise',
    'note',
    'closed_by',
    'created_at',
  ],
  audit_logs: ['id', 'restaurant_id', 'user_id', 'action', 'record_type', 'record_id', 'detail', 'created_at'],
};

const TABLE_NAME_MAP: Record<string, string> = {
  dining_tables: 'tables',
};

export function resolveSupabaseTable(localTable: string): string {
  return TABLE_NAME_MAP[localTable] ?? localTable;
}

export function mapRecordForSupabase(
  localTable: string,
  payload: Record<string, unknown>
): { table: string; row: Record<string, unknown> } {
  const table = resolveSupabaseTable(localTable);
  const allowed = ALLOWED_COLUMNS[table];

  if (!allowed) {
    return { table, row: { ...payload } };
  }

  const row: Record<string, unknown> = {};
  for (const col of allowed) {
    if (Object.prototype.hasOwnProperty.call(payload, col) && payload[col] !== undefined) {
      row[col] = payload[col];
    }
  }
  return { table, row };
}
