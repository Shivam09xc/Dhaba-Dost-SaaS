/**
 * Maps local Dexie records strictly to the columns defined in
 * `supabase/migrations/0001_initial_schema.sql` + `0013_complete_cloud_sync_schema.sql`.
 * Prevents PostgREST PGRST204 "Could not find column" and UUID-cast errors when
 * flushing offline sync queue payloads to Supabase Postgres.
 */

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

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
    'upi_payee_name',
    'device_series',
    'cashier_max_discount_pct',
    'plan_id',
    'trial_ends_at',
    'onboarded',
    'created_at',
    'updated_at',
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
  menu_items: [
    'id',
    'restaurant_id',
    'category_id',
    'name',
    'name_hi',
    'veg',
    'available',
    'sort_order',
  ],
  item_variants: ['id', 'restaurant_id', 'item_id', 'label', 'price_paise'],
  tables: ['id', 'restaurant_id', 'name', 'area', 'seats', 'status', 'active_order_id'],
  orders: [
    'id',
    'restaurant_id',
    'table_id',
    'table_label',
    'type',
    'status',
    'created_by',
    'created_by_name',
    'created_at',
    'updated_at',
  ],
  kots: [
    'id',
    'restaurant_id',
    'order_id',
    'table_label',
    'number',
    'status',
    'items',
    'created_at',
    'updated_at',
  ],
  order_items: [
    'id',
    'restaurant_id',
    'order_id',
    'variant_id',
    'item_id',
    'name_snapshot',
    'name_hi_snapshot',
    'variant_label',
    'price_snapshot_paise',
    'qty',
    'note',
    'kot_id',
    'cancelled',
    'cancel_reason',
  ],
  bill_counters: [
    'id',
    'restaurant_id',
    'financial_year',
    'device_series',
    'last_number',
    'updated_at',
  ],
  bills: [
    'id',
    'restaurant_id',
    'order_id',
    'financial_year',
    'bill_no',
    'table_label',
    'order_type',
    'items',
    'subtotal_paise',
    'discount_paise',
    'discount_label',
    'taxable_paise',
    'cgst_paise',
    'sgst_paise',
    'gst_rate_bps',
    'gst_mode',
    'round_off_paise',
    'total_paise',
    'cash_tendered_paise',
    'change_paise',
    'status',
    'cancel_reason',
    'cancelled_by',
    'cancelled_at',
    'created_by_name',
    'created_at',
  ],
  payments: [
    'id',
    'restaurant_id',
    'bill_id',
    'mode',
    'amount_paise',
    'customer_id',
    'customer_name',
    'reference_id',
    'confirmed_by',
    'confirmed_at',
    'created_at',
  ],
  customers: ['id', 'restaurant_id', 'name', 'phone', 'balance_paise', 'created_at'],
  khata_entries: [
    'id',
    'restaurant_id',
    'customer_id',
    'type',
    'amount_paise',
    'note',
    'bill_id',
    'created_at',
  ],
  expenses: [
    'id',
    'restaurant_id',
    'category',
    'amount_paise',
    'note',
    'date',
    'created_by',
    'created_by_name',
    'created_at',
  ],
  stock_items: ['id', 'restaurant_id', 'name', 'unit', 'qty', 'low_limit', 'updated_at'],
  stock_moves: [
    'id',
    'restaurant_id',
    'stock_item_id',
    'type',
    'qty',
    'note',
    'created_at',
  ],
  day_closings: [
    'id',
    'restaurant_id',
    'date',
    'expected_cash_paise',
    'actual_cash_paise',
    'difference_paise',
    'note',
    'closed_by',
    'closed_by_name',
    'created_at',
  ],
  audit_logs: [
    'id',
    'restaurant_id',
    'user_id',
    'user_name',
    'action',
    'record_type',
    'record_id',
    'detail',
    'created_at',
  ],
};

const TABLE_NAME_MAP: Record<string, string> = {
  dining_tables: 'tables',
};

/**
 * Topological sync flush order: parents MUST be flushed before children
 * so foreign key references never fail on the server.
 */
export const SYNC_TABLE_ORDER: readonly string[] = [
  'restaurants',
  'users',
  'categories',
  'menu_items',
  'item_variants',
  'tables',
  'customers',
  'stock_items',
  'orders',
  'kots',
  'order_items',
  'bill_counters',
  'bills',
  'payments',
  'khata_entries',
  'expenses',
  'stock_moves',
  'day_closings',
  'audit_logs',
];

export function getSyncOrderRank(localTable: string): number {
  const mapped = resolveSupabaseTable(localTable);
  const idx = SYNC_TABLE_ORDER.indexOf(mapped);
  return idx === -1 ? SYNC_TABLE_ORDER.length : idx;
}

/**
 * Insert-only tables whose RLS policies prohibit non-admin UPDATEs on retry.
 * Flushed with `ignoreDuplicates: true` (ON CONFLICT (id) DO NOTHING) so retries
 * never trigger a forbidden UPDATE. Explicit `operation: 'update'` (e.g. bill
 * cancellation) still executes an explicit `.update(...)`.
 */
export const INSERT_ONLY_SYNC_TABLES: ReadonlySet<string> = new Set([
  'bills',
  'payments',
  'audit_logs',
  'khata_entries',
]);

export function isInsertOnlySyncTable(localTable: string): boolean {
  return INSERT_ONLY_SYNC_TABLES.has(resolveSupabaseTable(localTable));
}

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

  // Safely route non-UUID actor names into *_name columns instead of failing UUID casts
  if (table === 'orders' || table === 'expenses') {
    if (typeof payload.created_by === 'string' && !isUuid(payload.created_by)) {
      row.created_by_name = row.created_by_name || payload.created_by;
      delete row.created_by;
    }
  }
  if (table === 'bills') {
    if (typeof payload.created_by === 'string' && !row.created_by_name) {
      row.created_by_name = payload.created_by;
    }
  }
  if (table === 'day_closings') {
    if (typeof payload.closed_by === 'string' && !isUuid(payload.closed_by)) {
      row.closed_by_name = row.closed_by_name || payload.closed_by;
      delete row.closed_by;
    }
  }
  if (table === 'audit_logs') {
    if (typeof row.user_id === 'string' && !isUuid(row.user_id)) {
      delete row.user_id;
    }
  }

  return { table, row };
}

/**
 * Exponential backoff delay for retrying failed sync queue items (capped at 5 minutes).
 */
export function computeSyncBackoffMs(attempts: number): number {
  const safeAttempts = Math.max(1, Math.min(attempts, 10));
  return Math.min(300_000, 2_000 * Math.pow(2, safeAttempts - 1));
}
