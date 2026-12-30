import type {
  AuditLog,
  Bill,
  BillLineSnapshot,
  Category,
  Customer,
  DayClosing,
  DiningTable,
  Expense,
  GstMode,
  ItemVariant,
  KhataEntry,
  Kot,
  KotStatus,
  MenuItem,
  Order,
  OrderItem,
  PaymentLine,
  PaymentMode,
  PlanId,
  Restaurant,
  Role,
  StaffUser,
  StockItem,
  StockMove,
} from '@/types/domain';
import { db } from './db';
import { calculateBillTotals } from './billing';
import {
  formatBillNumber,
  getFinancialYear,
  getTodayKey,
  hashPin,
  verifyPinHash,
} from './billNumber';
import { NORTH_INDIAN_DHABA_TEMPLATE } from './seed';
import { isSupabaseConfigured, supabase } from './supabase';
import { validatePayeeName, validateUpiId } from './paymentProvider';
import {
  computeSyncBackoffMs,
  getSyncOrderRank,
  isInsertOnlySyncTable,
  mapRecordForSupabase,
} from './syncMapper';
import {
  cacheEntitlement,
  readCachedEntitlement,
  type Entitlement,
} from './entitlement';
import {
  isValidUtr,
  normalizeUtr,
  type SaasPaymentRecord,
} from './manualUpi';

/**
 * Single data access layer.
 * Screens MUST call functions here instead of calling Supabase directly.
 * All mutations write to IndexedDB (Dexie) first and enqueue an idempotent sync item.
 */

async function enqueueSync(
  restaurantId: string,
  table: string,
  operation: 'upsert' | 'insert' | 'update',
  recordId: string,
  payload: Record<string, unknown>
): Promise<void> {
  await db.sync_queue.add({
    id: crypto.randomUUID(),
    restaurant_id: restaurantId,
    table,
    operation,
    record_id: recordId,
    payload,
    status: 'pending',
    attempts: 0,
    created_at: new Date().toISOString(),
  });
}

export async function logAudit(params: {
  restaurantId: string;
  userId: string;
  userName: string;
  action: string;
  recordType: string;
  recordId: string;
  detail: string;
}): Promise<void> {
  const entry: AuditLog = {
    id: crypto.randomUUID(),
    restaurant_id: params.restaurantId,
    user_id: params.userId,
    user_name: params.userName,
    action: params.action,
    record_type: params.recordType,
    record_id: params.recordId,
    detail: params.detail,
    created_at: new Date().toISOString(),
  };
  await db.audit_logs.add(entry);
  await enqueueSync(params.restaurantId, 'audit_logs', 'insert', entry.id, entry as unknown as Record<string, unknown>);
}

// ── Restaurant & Staff ─────────────────────────────────────────────────────────

export async function getRestaurant(restaurantId: string): Promise<Restaurant | undefined> {
  return db.restaurants.get(restaurantId);
}

export async function updateRestaurant(
  restaurantId: string,
  patch: Partial<
    Pick<
      Restaurant,
      | 'name'
      | 'address'
      | 'phone'
      | 'gstin'
      | 'gst_mode'
      | 'gst_rate_bps'
      | 'upi_id'
      | 'upi_payee_name'
      | 'device_series'
      | 'cashier_max_discount_pct'
      | 'plan_id'
      | 'onboarded'
    >
  >
): Promise<Restaurant> {
  const existing = await db.restaurants.get(restaurantId);
  if (!existing) throw new Error('Restaurant not found');
  const updated: Restaurant = {
    ...existing,
    ...patch,
    updated_at: new Date().toISOString(),
  };
  await db.restaurants.put(updated);
  await enqueueSync(restaurantId, 'restaurants', 'update', restaurantId, updated as unknown as Record<string, unknown>);
  return updated;
}

export async function updateRestaurantUpiSettings(params: {
  restaurantId: string;
  upiId: string;
  payeeName: string;
  userId: string;
  userName: string;
  userRole: Role;
}): Promise<Restaurant> {
  if (params.userRole !== 'owner') {
    throw new Error('Only the Owner can update UPI payment settings');
  }
  const upiCheck = validateUpiId(params.upiId);
  if (!upiCheck.valid) throw new Error(upiCheck.error);

  const nameCheck = validatePayeeName(params.payeeName);
  if (!nameCheck.valid) throw new Error(nameCheck.error);

  const existing = await db.restaurants.get(params.restaurantId);
  if (!existing) throw new Error('Restaurant not found');

  const nextUpiId = params.upiId.trim();
  const nextPayeeName = params.payeeName.trim();

  const updated: Restaurant = {
    ...existing,
    upi_id: nextUpiId,
    upi_payee_name: nextPayeeName,
    updated_at: new Date().toISOString(),
  };

  await db.restaurants.put(updated);
  await enqueueSync(
    params.restaurantId,
    'restaurants',
    'update',
    params.restaurantId,
    updated as unknown as Record<string, unknown>
  );

  await logAudit({
    restaurantId: params.restaurantId,
    userId: params.userId,
    userName: params.userName,
    action: 'update_upi_settings',
    recordType: 'restaurant',
    recordId: params.restaurantId,
    detail: `UPI updated: "${existing.upi_id}" (${existing.upi_payee_name || existing.name}) -> "${nextUpiId}" (${nextPayeeName})`,
  });

  return updated;
}

export async function listStaff(restaurantId: string): Promise<StaffUser[]> {
  return db.users.where('restaurant_id').equals(restaurantId).toArray();
}

export async function verifyStaffPin(
  staffId: string,
  pin: string
): Promise<{ ok: true; user: StaffUser } | { ok: false; reason: 'locked' | 'invalid' | 'not_found' }> {
  const user = await db.users.get(staffId);
  if (!user || !user.active) return { ok: false, reason: 'not_found' };

  const now = Date.now();
  if (user.locked_until && new Date(user.locked_until).getTime() > now) {
    return { ok: false, reason: 'locked' };
  }

  const check = await verifyPinHash(pin, user.pin_hash);
  if (check.valid) {
    let nextPinHash = user.pin_hash;
    // Automatically upgrade legacy fixed-salt SHA-256 hashes to per-user salted PBKDF2
    if (check.needsUpgrade) {
      nextPinHash = await hashPin(pin);
    }
    const reset: StaffUser = {
      ...user,
      pin_hash: nextPinHash,
      failed_attempts: 0,
      locked_until: null,
    };
    await db.users.put(reset);
    if (check.needsUpgrade) {
      await enqueueSync(
        user.restaurant_id,
        'users',
        'update',
        user.id,
        reset as unknown as Record<string, unknown>
      );
    }
    return { ok: true, user: reset };
  }

  const attempts = user.failed_attempts + 1;
  const lockedUntil = attempts >= 5 ? new Date(now + 60_000).toISOString() : null;
  await db.users.put({
    ...user,
    failed_attempts: attempts,
    locked_until: lockedUntil,
  });
  return { ok: false, reason: lockedUntil ? 'locked' : 'invalid' };
}

export async function createStaff(params: {
  restaurantId: string;
  name: string;
  phone: string;
  role: Role;
  pin: string;
}): Promise<StaffUser> {
  const pinHash = await hashPin(params.pin);
  const staff: StaffUser = {
    id: crypto.randomUUID(),
    restaurant_id: params.restaurantId,
    name: params.name.trim(),
    phone: params.phone.trim(),
    role: params.role,
    pin_hash: pinHash,
    active: true,
    failed_attempts: 0,
    locked_until: null,
    created_at: new Date().toISOString(),
  };
  await db.users.add(staff);
  await enqueueSync(params.restaurantId, 'users', 'insert', staff.id, staff as unknown as Record<string, unknown>);
  return staff;
}

// ── Menu & Categories ──────────────────────────────────────────────────────────

export async function createCategory(params: {
  restaurantId: string;
  name: string;
  name_hi: string;
}): Promise<Category> {
  const count = await db.categories.where('restaurant_id').equals(params.restaurantId).count();
  const cat: Category = {
    id: crypto.randomUUID(),
    restaurant_id: params.restaurantId,
    name: params.name.trim(),
    name_hi: params.name_hi.trim() || params.name.trim(),
    sort_order: count,
  };
  await db.categories.add(cat);
  await enqueueSync(
    params.restaurantId,
    'categories',
    'upsert',
    cat.id,
    cat as unknown as Record<string, unknown>
  );
  return cat;
}

export async function createMenuItem(params: {
  restaurantId: string;
  categoryId: string;
  name: string;
  name_hi: string;
  veg: boolean;
  variants: { label: string; price_paise: number }[];
}): Promise<MenuItem> {
  const count = await db.menu_items.where('restaurant_id').equals(params.restaurantId).count();
  const item: MenuItem = {
    id: crypto.randomUUID(),
    restaurant_id: params.restaurantId,
    category_id: params.categoryId,
    name: params.name.trim(),
    name_hi: params.name_hi.trim() || params.name.trim(),
    veg: params.veg,
    available: true,
    sort_order: count,
  };
  const variantRows: ItemVariant[] = params.variants.map((v) => ({
    id: crypto.randomUUID(),
    restaurant_id: params.restaurantId,
    item_id: item.id,
    label: v.label.trim() || 'Full',
    price_paise: Math.max(0, Math.round(v.price_paise)),
  }));
  await db.transaction('rw', [db.menu_items, db.item_variants, db.sync_queue], async () => {
    await db.menu_items.add(item);
    await db.item_variants.bulkAdd(variantRows);
    await enqueueSync(
      params.restaurantId,
      'menu_items',
      'upsert',
      item.id,
      item as unknown as Record<string, unknown>
    );
    for (const v of variantRows) {
      await enqueueSync(
        params.restaurantId,
        'item_variants',
        'upsert',
        v.id,
        v as unknown as Record<string, unknown>
      );
    }
  });
  return item;
}

export async function toggleMenuItemAvailability(itemId: string, available: boolean): Promise<void> {
  const existing = await db.menu_items.get(itemId);
  if (!existing) return;
  const updated = { ...existing, available };
  await db.menu_items.put(updated);
  await enqueueSync(
    existing.restaurant_id,
    'menu_items',
    'update',
    itemId,
    updated as unknown as Record<string, unknown>
  );
}

export async function updateVariantPrice(variantId: string, pricePaise: number): Promise<void> {
  const existing = await db.item_variants.get(variantId);
  if (!existing) return;
  const updated = { ...existing, price_paise: Math.max(0, Math.round(pricePaise)) };
  await db.item_variants.put(updated);
  await enqueueSync(
    existing.restaurant_id,
    'item_variants',
    'update',
    variantId,
    updated as unknown as Record<string, unknown>
  );
}

export async function importDhabaTemplate(restaurantId: string): Promise<number> {
  const existingCats = await db.categories.where('restaurant_id').equals(restaurantId).toArray();
  const catByName = new Map(existingCats.map((c) => [c.name.toLowerCase(), c]));
  const existingItems = await db.menu_items.where('restaurant_id').equals(restaurantId).toArray();
  const existingNames = new Set(existingItems.map((i) => i.name.toLowerCase()));

  let added = 0;
  for (const entry of NORTH_INDIAN_DHABA_TEMPLATE) {
    if (existingNames.has(entry.name.toLowerCase())) continue;
    let cat = catByName.get(entry.categoryEn.toLowerCase());
    if (!cat) {
      cat = await createCategory({
        restaurantId,
        name: entry.categoryEn,
        name_hi: entry.categoryHi,
      });
      catByName.set(entry.categoryEn.toLowerCase(), cat);
    }
    await createMenuItem({
      restaurantId,
      categoryId: cat.id,
      name: entry.name,
      name_hi: entry.name_hi,
      veg: entry.veg,
      variants: entry.variants,
    });
    added++;
  }
  return added;
}

// ── Tables & Orders ────────────────────────────────────────────────────────────

export async function addDiningTable(params: {
  restaurantId: string;
  name: string;
  area: string;
  seats: number;
}): Promise<DiningTable> {
  const table: DiningTable = {
    id: crypto.randomUUID(),
    restaurant_id: params.restaurantId,
    name: params.name.trim(),
    area: params.area.trim() || 'Hall',
    seats: Math.max(1, Math.round(params.seats)),
    status: 'free',
    active_order_id: null,
  };
  await db.dining_tables.add(table);
  await enqueueSync(
    params.restaurantId,
    'dining_tables',
    'upsert',
    table.id,
    table as unknown as Record<string, unknown>
  );
  return table;
}

export async function getOrCreateTableOrder(params: {
  restaurantId: string;
  tableId: string;
  createdBy: string;
}): Promise<Order> {
  const table = await db.dining_tables.get(params.tableId);
  if (!table) throw new Error('Table not found');

  if (table.active_order_id) {
    const existing = await db.orders.get(table.active_order_id);
    if (existing && existing.status === 'open') return existing;
  }

  const now = new Date().toISOString();
  const order: Order = {
    id: crypto.randomUUID(),
    restaurant_id: params.restaurantId,
    table_id: table.id,
    table_label: table.name,
    type: 'dine_in',
    status: 'open',
    created_by: params.createdBy,
    created_at: now,
    updated_at: now,
  };
  await db.transaction('rw', [db.orders, db.dining_tables, db.sync_queue], async () => {
    await db.orders.add(order);
    const updatedTable: DiningTable = { ...table, status: 'occupied', active_order_id: order.id };
    await db.dining_tables.put(updatedTable);
    await enqueueSync(
      params.restaurantId,
      'orders',
      'upsert',
      order.id,
      order as unknown as Record<string, unknown>
    );
    await enqueueSync(
      params.restaurantId,
      'dining_tables',
      'update',
      table.id,
      updatedTable as unknown as Record<string, unknown>
    );
  });
  return order;
}

export async function createParcelOrder(params: {
  restaurantId: string;
  createdBy: string;
}): Promise<Order> {
  const count = await db.orders.where('restaurant_id').equals(params.restaurantId).count();
  const now = new Date().toISOString();
  const order: Order = {
    id: crypto.randomUUID(),
    restaurant_id: params.restaurantId,
    table_id: null,
    table_label: `Parcel #${count + 1}`,
    type: 'parcel',
    status: 'open',
    created_by: params.createdBy,
    created_at: now,
    updated_at: now,
  };
  await db.orders.add(order);
  await enqueueSync(
    params.restaurantId,
    'orders',
    'upsert',
    order.id,
    order as unknown as Record<string, unknown>
  );
  return order;
}

export async function addOrIncrementOrderItem(params: {
  restaurantId: string;
  orderId: string;
  item: MenuItem;
  variant: ItemVariant;
  deltaQty: number;
}): Promise<void> {
  const existing = await db.order_items
    .where('order_id')
    .equals(params.orderId)
    .toArray();

  // Only mutate unsent (kot_id === null) non-cancelled row for the same variant
  const match = existing.find(
    (oi) => oi.variant_id === params.variant.id && oi.kot_id === null && !oi.cancelled
  );

  if (match) {
    const nextQty = match.qty + params.deltaQty;
    if (nextQty <= 0) {
      await db.order_items.delete(match.id);
      await enqueueSync(
        params.restaurantId,
        'order_items',
        'update',
        match.id,
        { ...match, cancelled: true, cancel_reason: 'Removed before KOT' } as unknown as Record<string, unknown>
      );
    } else {
      const updatedMatch = { ...match, qty: nextQty };
      await db.order_items.put(updatedMatch);
      await enqueueSync(
        params.restaurantId,
        'order_items',
        'update',
        match.id,
        updatedMatch as unknown as Record<string, unknown>
      );
    }
    return;
  }

  if (params.deltaQty <= 0) return;

  const newRow: OrderItem = {
    id: crypto.randomUUID(),
    restaurant_id: params.restaurantId,
    order_id: params.orderId,
    variant_id: params.variant.id,
    item_id: params.item.id,
    name_snapshot: params.item.name,
    name_hi_snapshot: params.item.name_hi,
    variant_label: params.variant.label,
    price_snapshot_paise: params.variant.price_paise,
    qty: params.deltaQty,
    note: '',
    kot_id: null,
    cancelled: false,
  };
  await db.order_items.add(newRow);
  await enqueueSync(
    params.restaurantId,
    'order_items',
    'upsert',
    newRow.id,
    newRow as unknown as Record<string, unknown>
  );
}

export async function updateOrderItemQty(orderItemId: string, qty: number): Promise<void> {
  const existing = await db.order_items.get(orderItemId);
  if (!existing) return;
  if (qty <= 0) {
    await db.order_items.delete(orderItemId);
    await enqueueSync(
      existing.restaurant_id,
      'order_items',
      'update',
      orderItemId,
      { ...existing, cancelled: true, cancel_reason: 'Removed before KOT' } as unknown as Record<string, unknown>
    );
  } else {
    const updated = { ...existing, qty: Math.round(qty) };
    await db.order_items.put(updated);
    await enqueueSync(
      existing.restaurant_id,
      'order_items',
      'update',
      orderItemId,
      updated as unknown as Record<string, unknown>
    );
  }
}

export async function updateOrderItemNote(orderItemId: string, note: string): Promise<void> {
  const existing = await db.order_items.get(orderItemId);
  if (!existing) return;
  const updated = { ...existing, note: note.trim() };
  await db.order_items.put(updated);
  await enqueueSync(
    existing.restaurant_id,
    'order_items',
    'update',
    orderItemId,
    updated as unknown as Record<string, unknown>
  );
}

export async function cancelOrderItemWithReason(params: {
  restaurantId: string;
  orderItemId: string;
  reason: string;
  userId: string;
  userName: string;
}): Promise<void> {
  const row = await db.order_items.get(params.orderItemId);
  if (!row) return;
  const updated = {
    ...row,
    cancelled: true,
    cancel_reason: params.reason.trim(),
  };
  await db.order_items.put(updated);
  await enqueueSync(
    params.restaurantId,
    'order_items',
    'update',
    row.id,
    updated as unknown as Record<string, unknown>
  );
  await logAudit({
    restaurantId: params.restaurantId,
    userId: params.userId,
    userName: params.userName,
    action: 'cancel_order_item',
    recordType: 'order_item',
    recordId: row.id,
    detail: `${row.name_snapshot} x${row.qty} — ${params.reason.trim()}`,
  });
}

// ── KOT / Kitchen ──────────────────────────────────────────────────────────────

export async function sendKotForOrder(orderId: string): Promise<Kot | null> {
  return db.transaction('rw', [db.kots, db.order_items, db.orders, db.sync_queue], async () => {
    const order = await db.orders.get(orderId);
    if (!order) throw new Error('Order not found');

    const items = await db.order_items.where('order_id').equals(orderId).toArray();
    const unsent = items.filter((oi) => oi.kot_id === null && !oi.cancelled);
    if (unsent.length === 0) return null;

    const existingKots = await db.kots.where('restaurant_id').equals(order.restaurant_id).count();
    const now = new Date().toISOString();
    const kot: Kot = {
      id: crypto.randomUUID(),
      restaurant_id: order.restaurant_id,
      order_id: order.id,
      table_label: order.table_label,
      number: existingKots + 1,
      status: 'new',
      items: unsent.map((oi) => ({
        name: oi.name_snapshot,
        name_hi: oi.name_hi_snapshot,
        variant_label: oi.variant_label,
        qty: oi.qty,
        note: oi.note,
      })),
      created_at: now,
      updated_at: now,
    };

    await db.kots.add(kot);
    for (const oi of unsent) {
      await db.order_items.update(oi.id, { kot_id: kot.id });
    }
    await db.orders.update(order.id, { updated_at: now });
    await enqueueSync(
      order.restaurant_id,
      'kots',
      'insert',
      kot.id,
      kot as unknown as Record<string, unknown>
    );
    return kot;
  });
}

export async function advanceKotStatus(kotId: string, nextStatus: KotStatus): Promise<void> {
  const kot = await db.kots.get(kotId);
  if (!kot) return;
  await db.kots.update(kotId, {
    status: nextStatus,
    updated_at: new Date().toISOString(),
  });
  await enqueueSync(kot.restaurant_id, 'kots', 'update', kotId, { status: nextStatus });
}

// ── Billing & Payment ──────────────────────────────────────────────────────────

function normalizeSeries(rawSeries: string): string {
  return (rawSeries || 'A').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'A';
}

async function nextBillNumberInTx(
  restaurantId: string,
  financialYear: string,
  rawSeries: string,
  nowIso: string
): Promise<string> {
  const series = normalizeSeries(rawSeries);
  const counterId = `${restaurantId}|${financialYear}|${series}`;
  const existing = await db.bill_counters.get(counterId);

  let lastNumber = existing?.last_number ?? 0;
  if (!existing) {
    // Seed from existing bills for this (restaurant, FY, device_series) so numbers never collide
    const prefix = `${series}/${financialYear}/`;
    const fyBills = await db.bills
      .where('restaurant_id')
      .equals(restaurantId)
      .filter((b) => b.financial_year === financialYear && b.bill_no.startsWith(prefix))
      .toArray();
    for (const b of fyBills) {
      const seq = Number.parseInt(b.bill_no.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > lastNumber) {
        lastNumber = seq;
      }
    }
  }

  const nextNumber = lastNumber + 1;
  await db.bill_counters.put({
    id: counterId,
    restaurant_id: restaurantId,
    financial_year: financialYear,
    device_series: series,
    last_number: nextNumber,
    updated_at: nowIso,
  });

  return formatBillNumber(series, financialYear, nextNumber);
}

export async function finaliseBill(params: {
  restaurantId: string;
  orderId: string;
  discountPaise: number;
  discountLabel?: string;
  payments: {
    mode: PaymentMode;
    amount_paise: number;
    customer_id?: string;
    customer_name?: string;
    reference_id?: string;
    confirmed_by?: string;
    confirmed_at?: string;
  }[];
  cashTenderedPaise?: number;
  createdBy: string;
  gstModeOverride?: GstMode;
}): Promise<Bill> {
  // Validate payment lines before entering transaction
  for (const p of params.payments) {
    if (!Number.isFinite(p.amount_paise) || !Number.isInteger(p.amount_paise) || p.amount_paise < 0) {
      throw new Error('Invalid payment amount: must be a non-negative integer in paise');
    }
  }

  const fy = getFinancialYear();
  const now = new Date().toISOString();

  return db.transaction(
    'rw',
    [
      db.restaurants,
      db.bills,
      db.bill_counters,
      db.orders,
      db.order_items,
      db.dining_tables,
      db.customers,
      db.khata_entries,
      db.sync_queue,
    ],
    async () => {
      const restaurant = await db.restaurants.get(params.restaurantId);
      if (!restaurant) throw new Error('Restaurant not found');

      // Re-check order state inside transaction (prevents double taps & two-tab races)
      const order = await db.orders.get(params.orderId);
      if (!order) throw new Error('Order not found');
      if (order.status === 'billed') throw new Error('Order is already billed');

      const allItems = await db.order_items.where('order_id').equals(order.id).toArray();
      const activeItems = allItems.filter((oi) => !oi.cancelled);
      if (activeItems.length === 0) throw new Error('Cannot bill an empty order');

      const gstMode = params.gstModeOverride ?? restaurant.gst_mode;
      const calc = calculateBillTotals({
        lines: activeItems.map((oi) => ({ qty: oi.qty, unitPricePaise: oi.price_snapshot_paise })),
        discountPaise: params.discountPaise,
        gstMode,
        gstRateBps: restaurant.gst_rate_bps,
        roundToNearestRupee: true,
      });

      const paidTotal = params.payments.reduce((s, p) => s + p.amount_paise, 0);
      if (paidTotal < calc.totalPaise) {
        throw new Error('Payment amount does not match bill total (less than payable)');
      }
      if (paidTotal > calc.totalPaise) {
        throw new Error('Payment amount does not match bill total (exceeds payable; keep cash change separate)');
      }

      const cashAmountPaise = params.payments
        .filter((p) => p.mode === 'cash')
        .reduce((s, p) => s + p.amount_paise, 0);

      let cashTenderedPaise: number | undefined;
      let changePaise: number | undefined;
      if (params.cashTenderedPaise !== undefined && cashAmountPaise > 0) {
        const tendered = Math.round(params.cashTenderedPaise);
        if (!Number.isFinite(tendered) || tendered < cashAmountPaise) {
          throw new Error('Cash received is less than cash payment amount');
        }
        cashTenderedPaise = tendered;
        changePaise = tendered - cashAmountPaise;
      }

      const billNo = await nextBillNumberInTx(
        params.restaurantId,
        fy,
        restaurant.device_series,
        now
      );
      const billId = crypto.randomUUID();

      const paymentLines: PaymentLine[] = params.payments
        .filter((p) => p.amount_paise > 0)
        .map((p) => ({
          id: crypto.randomUUID(),
          restaurant_id: params.restaurantId,
          bill_id: billId,
          mode: p.mode,
          amount_paise: p.amount_paise,
          customer_id: p.customer_id,
          customer_name: p.customer_name,
          reference_id: p.reference_id,
          confirmed_by: p.confirmed_by,
          confirmed_at: p.confirmed_at,
          created_at: now,
        }));

      const lineSnapshots: BillLineSnapshot[] = activeItems.map((oi) => ({
        name: oi.name_snapshot,
        name_hi: oi.name_hi_snapshot,
        variant_label: oi.variant_label,
        qty: oi.qty,
        unit_price_paise: oi.price_snapshot_paise,
        line_total_paise: oi.qty * oi.price_snapshot_paise,
      }));

      const bill: Bill = {
        id: billId,
        restaurant_id: params.restaurantId,
        order_id: order.id,
        bill_no: billNo,
        financial_year: fy,
        table_label: order.table_label,
        order_type: order.type,
        items: lineSnapshots,
        subtotal_paise: calc.subtotalPaise,
        discount_paise: calc.discountPaise,
        discount_label: params.discountLabel ?? '',
        taxable_paise: calc.taxablePaise,
        cgst_paise: calc.cgstPaise,
        sgst_paise: calc.sgstPaise,
        gst_rate_bps: restaurant.gst_rate_bps,
        gst_mode: gstMode,
        round_off_paise: calc.roundOffPaise,
        total_paise: calc.totalPaise,
        ...(cashTenderedPaise !== undefined ? { cash_tendered_paise: cashTenderedPaise } : {}),
        ...(changePaise !== undefined ? { change_paise: changePaise } : {}),
        status: 'final',
        payments: paymentLines,
        created_by: params.createdBy,
        created_at: now,
      };

      await db.bills.add(bill);
      await db.orders.update(order.id, { status: 'billed', updated_at: now });
      if (order.table_id) {
        const tbl = await db.dining_tables.get(order.table_id);
        if (tbl) {
          const updatedTbl: DiningTable = { ...tbl, status: 'free', active_order_id: null };
          await db.dining_tables.put(updatedTbl);
          await enqueueSync(
            params.restaurantId,
            'dining_tables',
            'update',
            tbl.id,
            updatedTbl as unknown as Record<string, unknown>
          );
        }
      }

      // Sync bill_counters row so multi-device sequence is preserved in cloud
      const counterSeries = normalizeSeries(restaurant.device_series);
      const counterId = `${params.restaurantId}|${fy}|${counterSeries}`;
      const counterRow = await db.bill_counters.get(counterId);
      if (counterRow) {
        await enqueueSync(
          params.restaurantId,
          'bill_counters',
          'upsert',
          counterRow.id,
          counterRow as unknown as Record<string, unknown>
        );
      }

      // Record udhaar in khata
      for (const p of paymentLines) {
        if (p.mode === 'udhaar' && p.customer_id) {
          const customer = await db.customers.get(p.customer_id);
          if (customer) {
            await db.customers.update(customer.id, {
              balance_paise: customer.balance_paise + p.amount_paise,
            });
            const entry: KhataEntry = {
              id: crypto.randomUUID(),
              restaurant_id: params.restaurantId,
              customer_id: customer.id,
              type: 'debit',
              amount_paise: p.amount_paise,
              note: `Bill ${bill.bill_no}`,
              bill_id: bill.id,
              created_at: now,
            };
            await db.khata_entries.add(entry);
            await enqueueSync(
              params.restaurantId,
              'khata_entries',
              'upsert',
              entry.id,
              entry as unknown as Record<string, unknown>
            );
          }
        }
      }

      await enqueueSync(
        params.restaurantId,
        'orders',
        'update',
        order.id,
        { ...order, status: 'billed', updated_at: now } as unknown as Record<string, unknown>
      );
      await enqueueSync(
        params.restaurantId,
        'bills',
        'insert',
        bill.id,
        bill as unknown as Record<string, unknown>
      );
      // Queue each payment line into child `payments` table
      for (const p of paymentLines) {
        await enqueueSync(
          params.restaurantId,
          'payments',
          'upsert',
          p.id,
          p as unknown as Record<string, unknown>
        );
      }

      return bill;
    }
  );
}

export async function cancelBillWithReason(params: {
  restaurantId: string;
  billId: string;
  reason: string;
  userId: string;
  userName: string;
}): Promise<Bill> {
  const cleanReason = params.reason.trim();
  if (!cleanReason) throw new Error('Cancel reason is required');

  const now = new Date().toISOString();

  return db.transaction(
    'rw',
    [db.bills, db.customers, db.khata_entries, db.audit_logs, db.sync_queue],
    async () => {
      const bill = await db.bills.get(params.billId);
      if (!bill) throw new Error('Bill not found');
      // Idempotent guard inside transaction: never cancel or reverse udhaar twice
      if (bill.status === 'cancelled') return bill;

      const updated: Bill = {
        ...bill,
        status: 'cancelled',
        cancel_reason: cleanReason,
        cancelled_by: params.userName,
        cancelled_at: now,
      };
      // Never delete or renumber: bill_no stays untouched
      await db.bills.put(updated);

      // Reverse ONLY udhaar payment lines (supports both full-udhaar & split payments)
      for (const p of bill.payments) {
        if (p.mode === 'udhaar' && p.customer_id && p.amount_paise > 0) {
          const customer = await db.customers.get(p.customer_id);
          if (customer) {
            const nextBalance = customer.balance_paise - p.amount_paise;
            await db.customers.update(customer.id, { balance_paise: nextBalance });
            const reversalEntry: KhataEntry = {
              id: crypto.randomUUID(),
              restaurant_id: params.restaurantId,
              customer_id: customer.id,
              type: 'credit',
              amount_paise: p.amount_paise,
              note: `Cancelled Bill ${bill.bill_no}: ${cleanReason}`,
              bill_id: bill.id,
              created_at: now,
            };
            await db.khata_entries.add(reversalEntry);
            await enqueueSync(
              params.restaurantId,
              'khata_entries',
              'upsert',
              reversalEntry.id,
              reversalEntry as unknown as Record<string, unknown>
            );
          }
        }
      }

      const auditEntry: AuditLog = {
        id: crypto.randomUUID(),
        restaurant_id: params.restaurantId,
        user_id: params.userId,
        user_name: params.userName,
        action: 'cancel_bill',
        record_type: 'bill',
        record_id: bill.id,
        detail: `Bill ${bill.bill_no} cancelled: ${cleanReason}`,
        created_at: now,
      };
      await db.audit_logs.add(auditEntry);
      await enqueueSync(
        params.restaurantId,
        'audit_logs',
        'insert',
        auditEntry.id,
        auditEntry as unknown as Record<string, unknown>
      );
      await enqueueSync(
        params.restaurantId,
        'bills',
        'update',
        bill.id,
        updated as unknown as Record<string, unknown>
      );

      return updated;
    }
  );
}

// ── Khata (Customers) ──────────────────────────────────────────────────────────

export async function addCustomer(params: {
  restaurantId: string;
  name: string;
  phone: string;
}): Promise<Customer> {
  const customer: Customer = {
    id: crypto.randomUUID(),
    restaurant_id: params.restaurantId,
    name: params.name.trim(),
    phone: params.phone.trim(),
    balance_paise: 0,
    created_at: new Date().toISOString(),
  };
  await db.customers.add(customer);
  await enqueueSync(
    params.restaurantId,
    'customers',
    'upsert',
    customer.id,
    customer as unknown as Record<string, unknown>
  );
  return customer;
}

export async function recordKhataEntry(params: {
  restaurantId: string;
  customerId: string;
  type: 'debit' | 'credit';
  amountPaise: number;
  note: string;
}): Promise<void> {
  const amt = Math.max(0, Math.round(params.amountPaise));
  if (amt === 0) return;

  await db.transaction('rw', [db.customers, db.khata_entries, db.sync_queue], async () => {
    const customer = await db.customers.get(params.customerId);
    if (!customer) throw new Error('Customer not found');
    const delta = params.type === 'debit' ? amt : -amt;
    const entry: KhataEntry = {
      id: crypto.randomUUID(),
      restaurant_id: params.restaurantId,
      customer_id: params.customerId,
      type: params.type,
      amount_paise: amt,
      note: params.note.trim(),
      created_at: new Date().toISOString(),
    };
    await db.customers.update(customer.id, { balance_paise: customer.balance_paise + delta });
    await db.khata_entries.add(entry);
    // Sync ledger entry only; server trigger recomputes customers.balance_paise safely across devices
    await enqueueSync(
      params.restaurantId,
      'khata_entries',
      'upsert',
      entry.id,
      entry as unknown as Record<string, unknown>
    );
  });
}

// ── Expenses ───────────────────────────────────────────────────────────────────

export async function addExpense(params: {
  restaurantId: string;
  category: string;
  amountPaise: number;
  note: string;
  date?: string;
  createdBy: string;
}): Promise<Expense> {
  const expense: Expense = {
    id: crypto.randomUUID(),
    restaurant_id: params.restaurantId,
    category: params.category.trim(),
    amount_paise: Math.max(0, Math.round(params.amountPaise)),
    note: params.note.trim(),
    date: params.date ?? getTodayKey(),
    created_by: params.createdBy,
    created_at: new Date().toISOString(),
  };
  await db.expenses.add(expense);
  await enqueueSync(
    params.restaurantId,
    'expenses',
    'upsert',
    expense.id,
    expense as unknown as Record<string, unknown>
  );
  return expense;
}

// ── Stock ──────────────────────────────────────────────────────────────────────

export async function addStockItem(params: {
  restaurantId: string;
  name: string;
  unit: string;
  qty: number;
  lowLimit: number;
}): Promise<StockItem> {
  const now = new Date().toISOString();
  const initialQty = Math.max(0, params.qty);
  const item: StockItem = {
    id: crypto.randomUUID(),
    restaurant_id: params.restaurantId,
    name: params.name.trim(),
    unit: params.unit.trim() || 'kg',
    qty: initialQty,
    low_limit: Math.max(0, params.lowLimit),
    updated_at: now,
  };
  await db.transaction('rw', [db.stock_items, db.stock_moves, db.sync_queue], async () => {
    await db.stock_items.add(item);
    await enqueueSync(
      params.restaurantId,
      'stock_items',
      'upsert',
      item.id,
      { ...item, qty: 0 } as unknown as Record<string, unknown>
    );
    if (initialQty > 0) {
      const openingMove: StockMove = {
        id: crypto.randomUUID(),
        restaurant_id: params.restaurantId,
        stock_item_id: item.id,
        type: 'in',
        qty: initialQty,
        note: 'Opening stock',
        created_at: now,
      };
      await db.stock_moves.add(openingMove);
      await enqueueSync(
        params.restaurantId,
        'stock_moves',
        'upsert',
        openingMove.id,
        openingMove as unknown as Record<string, unknown>
      );
    }
  });
  return item;
}

export async function moveStock(params: {
  restaurantId: string;
  stockItemId: string;
  type: 'in' | 'out';
  qty: number;
  note: string;
}): Promise<void> {
  const qty = Math.max(0, params.qty);
  if (qty === 0) return;

  await db.transaction('rw', [db.stock_items, db.stock_moves, db.sync_queue], async () => {
    const item = await db.stock_items.get(params.stockItemId);
    if (!item) return;
    const nextQty = params.type === 'in' ? item.qty + qty : Math.max(0, item.qty - qty);
    const now = new Date().toISOString();
    const move: StockMove = {
      id: crypto.randomUUID(),
      restaurant_id: params.restaurantId,
      stock_item_id: item.id,
      type: params.type,
      qty,
      note: params.note.trim(),
      created_at: now,
    };
    await db.stock_items.update(item.id, { qty: nextQty, updated_at: now });
    await db.stock_moves.add(move);
    // Sync ledger move only; server trigger recomputes stock_items.qty safely across devices
    await enqueueSync(
      params.restaurantId,
      'stock_moves',
      'upsert',
      move.id,
      move as unknown as Record<string, unknown>
    );
  });
}

// ── Day Closing ────────────────────────────────────────────────────────────────

export async function recordDayClosing(params: {
  restaurantId: string;
  date: string;
  expectedCashPaise: number;
  actualCashPaise: number;
  note: string;
  closedBy: string;
}): Promise<DayClosing> {
  const closing: DayClosing = {
    id: crypto.randomUUID(),
    restaurant_id: params.restaurantId,
    date: params.date,
    expected_cash_paise: Math.round(params.expectedCashPaise),
    actual_cash_paise: Math.round(params.actualCashPaise),
    difference_paise: Math.round(params.actualCashPaise - params.expectedCashPaise),
    note: params.note.trim(),
    closed_by: params.closedBy,
    created_at: new Date().toISOString(),
  };
  await db.day_closings.add(closing);
  await enqueueSync(
    params.restaurantId,
    'day_closings',
    'upsert',
    closing.id,
    closing as unknown as Record<string, unknown>
  );
  return closing;
}

// ── Sync Queue (Offline-first flush, topological order + exponential backoff) ──

export async function getFailedSyncItems(restaurantId: string) {
  return db.sync_queue
    .where('restaurant_id')
    .equals(restaurantId)
    .filter((q) => q.status === 'failed')
    .toArray();
}

export async function flushSyncQueue(
  restaurantId: string,
  options?: { forceRetry?: boolean }
): Promise<number> {
  // Without Supabase configured, NEVER mark items as synced — keep them pending.
  if (!isSupabaseConfigured || !supabase) {
    return 0;
  }

  const nowMs = Date.now();
  const candidates = await db.sync_queue
    .where('restaurant_id')
    .equals(restaurantId)
    .filter((q) => {
      if (q.status === 'pending') return true;
      if (q.status === 'failed') {
        if (options?.forceRetry) return true;
        if (!q.next_retry_at) return true;
        return new Date(q.next_retry_at).getTime() <= nowMs;
      }
      return false;
    })
    .toArray();

  if (candidates.length === 0) return 0;

  // Flush parents before children, preserving created_at order within each table tier
  const pending = candidates.sort((a, b) => {
    const rankDiff = getSyncOrderRank(a.table) - getSyncOrderRank(b.table);
    if (rankDiff !== 0) return rankDiff;
    return a.created_at.localeCompare(b.created_at);
  });

  let syncedCount = 0;

  for (const item of pending) {
    try {
      let errorMessage: string | null = null;
      const mapped = mapRecordForSupabase(item.table, item.payload);

      if (item.operation === 'update') {
        if (mapped.table === 'restaurants') {
          // public.restaurants has primary key `id` (no `restaurant_id` column),
          // and billing fields (plan_id, trial_ends_at) are server-protected by trigger.
          const safeRow = { ...mapped.row };
          delete safeRow.plan_id;
          delete safeRow.trial_ends_at;
          const { error } = await supabase
            .from(mapped.table)
            .update(safeRow)
            .eq('id', item.record_id);
          if (error) errorMessage = error.message;
        } else {
          const { error } = await supabase
            .from(mapped.table)
            .update(mapped.row)
            .eq('id', item.record_id)
            .eq('restaurant_id', item.restaurant_id);
          if (error) errorMessage = error.message;
        }
      } else if (isInsertOnlySyncTable(mapped.table)) {
        // Insert-only tables: DO NOTHING on conflict so retries never attempt a forbidden UPDATE under RLS
        const { error } = await supabase
          .from(mapped.table)
          .upsert(mapped.row, { onConflict: 'id', ignoreDuplicates: true });
        if (error) errorMessage = error.message;
      } else {
        // Idempotent upsert on client-generated UUID so retries never duplicate rows
        const { error } = await supabase
          .from(mapped.table)
          .upsert(mapped.row, { onConflict: 'id' });
        if (error) errorMessage = error.message;
      }

      if (errorMessage) {
        const nextAttempts = item.attempts + 1;
        await db.sync_queue.update(item.id, {
          status: 'failed',
          attempts: nextAttempts,
          last_error: errorMessage,
          next_retry_at: new Date(Date.now() + computeSyncBackoffMs(nextAttempts)).toISOString(),
        });
      } else {
        await db.sync_queue.update(item.id, {
          status: 'synced',
          attempts: item.attempts + 1,
          last_error: undefined,
          next_retry_at: undefined,
        });
        syncedCount++;
      }
    } catch (err) {
      const nextAttempts = item.attempts + 1;
      await db.sync_queue.update(item.id, {
        status: 'failed',
        attempts: nextAttempts,
        last_error: err instanceof Error ? err.message : 'Network error',
        next_retry_at: new Date(Date.now() + computeSyncBackoffMs(nextAttempts)).toISOString(),
      });
    }
  }

  return syncedCount;
}

// ── Safe Local Restaurant UUID Migration (zero data loss) ─────────────────────

export async function migrateLocalRestaurantId(
  oldRestaurantId: string,
  newRestaurantId: string
): Promise<{ movedRecords: number }> {
  if (!oldRestaurantId || !newRestaurantId || oldRestaurantId === newRestaurantId) {
    return { movedRecords: 0 };
  }

  let movedRecords = 0;

  await db.transaction(
    'rw',
    [
      db.restaurants,
      db.users,
      db.categories,
      db.menu_items,
      db.item_variants,
      db.dining_tables,
      db.orders,
      db.order_items,
      db.kots,
      db.bills,
      db.bill_counters,
      db.customers,
      db.khata_entries,
      db.expenses,
      db.stock_items,
      db.stock_moves,
      db.day_closings,
      db.audit_logs,
      db.sync_queue,
    ],
    async () => {
      const oldRest = await db.restaurants.get(oldRestaurantId);
      if (oldRest) {
        const existingNew = await db.restaurants.get(newRestaurantId);
        if (!existingNew) {
          await db.restaurants.put({ ...oldRest, id: newRestaurantId });
          movedRecords++;
        }
        await db.restaurants.delete(oldRestaurantId);
      }

      const tables = [
        db.users,
        db.categories,
        db.menu_items,
        db.item_variants,
        db.dining_tables,
        db.orders,
        db.order_items,
        db.kots,
        db.bills,
        db.customers,
        db.khata_entries,
        db.expenses,
        db.stock_items,
        db.stock_moves,
        db.day_closings,
        db.audit_logs,
      ];

      for (const tbl of tables) {
        const rows = await tbl.where('restaurant_id').equals(oldRestaurantId).toArray();
        if (rows.length > 0) {
          await (tbl as unknown as { bulkPut: (items: unknown[]) => Promise<unknown> }).bulkPut(
            rows.map((r) => ({ ...r, restaurant_id: newRestaurantId }))
          );
          movedRecords += rows.length;
        }
      }

      // Rewrite bill_counters composite key `${restaurant_id}|${fy}|${series}`
      const counters = await db.bill_counters
        .where('restaurant_id')
        .equals(oldRestaurantId)
        .toArray();
      for (const c of counters) {
        const nextId = `${newRestaurantId}|${c.financial_year}|${c.device_series}`;
        await db.bill_counters.put({
          ...c,
          id: nextId,
          restaurant_id: newRestaurantId,
        });
        await db.bill_counters.delete(c.id);
        movedRecords++;
      }

      // Rewrite sync_queue payloads & restaurant_id
      const queueRows = await db.sync_queue
        .where('restaurant_id')
        .equals(oldRestaurantId)
        .toArray();
      for (const q of queueRows) {
        const nextPayload = { ...q.payload };
        if (q.table === 'restaurants') {
          nextPayload.id = newRestaurantId;
        } else {
          nextPayload.restaurant_id = newRestaurantId;
        }
        await db.sync_queue.put({
          ...q,
          restaurant_id: newRestaurantId,
          record_id: q.table === 'restaurants' ? newRestaurantId : q.record_id,
          payload: nextPayload,
        });
        movedRecords++;
      }
    }
  );

  return { movedRecords };
}

// ── Cloud Restore (new device sign-in downloads restaurant data) ───────────────

export async function restoreFromCloud(
  restaurantId: string
): Promise<{ ok: true; restoredCount: number } | { ok: false; error: string }> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: 'Supabase is not configured' };
  }

  try {
    const [
      restRes,
      usersRes,
      catsRes,
      itemsRes,
      variantsRes,
      tablesRes,
      customersRes,
      stockItemsRes,
      ordersRes,
      kotsRes,
      orderItemsRes,
      countersRes,
      billsRes,
      paymentsRes,
      khataRes,
      expensesRes,
      stockMovesRes,
      closingsRes,
      auditsRes,
    ] = await Promise.all([
      supabase.from('restaurants').select('*').eq('id', restaurantId).maybeSingle(),
      supabase.from('users').select('*').eq('restaurant_id', restaurantId),
      supabase.from('categories').select('*').eq('restaurant_id', restaurantId),
      supabase.from('menu_items').select('*').eq('restaurant_id', restaurantId),
      supabase.from('item_variants').select('*').eq('restaurant_id', restaurantId),
      supabase.from('tables').select('*').eq('restaurant_id', restaurantId),
      supabase.from('customers').select('*').eq('restaurant_id', restaurantId),
      supabase.from('stock_items').select('*').eq('restaurant_id', restaurantId),
      supabase.from('orders').select('*').eq('restaurant_id', restaurantId),
      supabase.from('kots').select('*').eq('restaurant_id', restaurantId),
      supabase.from('order_items').select('*').eq('restaurant_id', restaurantId),
      supabase.from('bill_counters').select('*').eq('restaurant_id', restaurantId),
      supabase.from('bills').select('*').eq('restaurant_id', restaurantId),
      supabase.from('payments').select('*').eq('restaurant_id', restaurantId),
      supabase.from('khata_entries').select('*').eq('restaurant_id', restaurantId),
      supabase.from('expenses').select('*').eq('restaurant_id', restaurantId),
      supabase.from('stock_moves').select('*').eq('restaurant_id', restaurantId),
      supabase.from('day_closings').select('*').eq('restaurant_id', restaurantId),
      supabase.from('audit_logs').select('*').eq('restaurant_id', restaurantId),
    ]);

    const firstErr =
      restRes.error ||
      usersRes.error ||
      catsRes.error ||
      itemsRes.error ||
      variantsRes.error ||
      tablesRes.error ||
      customersRes.error ||
      stockItemsRes.error ||
      ordersRes.error ||
      kotsRes.error ||
      orderItemsRes.error ||
      countersRes.error ||
      billsRes.error ||
      paymentsRes.error ||
      khataRes.error ||
      expensesRes.error ||
      stockMovesRes.error ||
      closingsRes.error ||
      auditsRes.error;

    if (firstErr) return { ok: false, error: firstErr.message };

    // Group payments by bill_id so local Bill objects have payments[] embedded
    const paymentsByBill = new Map<string, PaymentLine[]>();
    for (const p of paymentsRes.data ?? []) {
      const k = String(p.bill_id);
      const list = paymentsByBill.get(k) ?? [];
      list.push(p as PaymentLine);
      paymentsByBill.set(k, list);
    }

    let restoredCount = 0;

    await db.transaction(
      'rw',
      [
        db.restaurants,
        db.users,
        db.categories,
        db.menu_items,
        db.item_variants,
        db.dining_tables,
        db.customers,
        db.stock_items,
        db.orders,
        db.kots,
        db.order_items,
        db.bill_counters,
        db.bills,
        db.khata_entries,
        db.expenses,
        db.stock_moves,
        db.day_closings,
        db.audit_logs,
      ],
      async () => {
        if (restRes.data) {
          await db.restaurants.put(restRes.data as Restaurant);
          restoredCount++;
        }
        const putAll = async (tbl: { bulkPut: (rows: never[]) => Promise<unknown> }, rows: unknown[] | null) => {
          if (rows && rows.length > 0) {
            await tbl.bulkPut(rows as never[]);
            restoredCount += rows.length;
          }
        };
        await putAll(db.users, usersRes.data);
        await putAll(db.categories, catsRes.data);
        await putAll(db.menu_items, itemsRes.data);
        await putAll(db.item_variants, variantsRes.data);
        await putAll(db.dining_tables, tablesRes.data);
        await putAll(db.customers, customersRes.data);
        await putAll(db.stock_items, stockItemsRes.data);
        await putAll(
          db.orders,
          (ordersRes.data ?? []).map((o) => ({
            ...o,
            created_by: o.created_by_name || o.created_by || 'Staff',
          }))
        );
        await putAll(db.kots, kotsRes.data);
        await putAll(db.order_items, orderItemsRes.data);
        await putAll(db.bill_counters, countersRes.data);
        await putAll(
          db.bills,
          (billsRes.data ?? []).map((b) => ({
            ...b,
            created_by: b.created_by_name || b.created_by || 'Staff',
            payments: paymentsByBill.get(String(b.id)) ?? [],
          }))
        );
        await putAll(db.khata_entries, khataRes.data);
        await putAll(
          db.expenses,
          (expensesRes.data ?? []).map((e) => ({
            ...e,
            created_by: e.created_by_name || e.created_by || 'Staff',
          }))
        );
        await putAll(db.stock_moves, stockMovesRes.data);
        await putAll(
          db.day_closings,
          (closingsRes.data ?? []).map((d) => ({
            ...d,
            closed_by: d.closed_by_name || d.closed_by || 'Staff',
          }))
        );
        await putAll(db.audit_logs, auditsRes.data);
      }
    );

    return { ok: true, restoredCount };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Restore failed',
    };
  }
}

// ── Cloud Auth & Live Entitlement Sync (Supabase) ─────────────────────────────

export async function getCloudSession(): Promise<{
  email: string;
  userId: string;
  name?: string;
  provider?: string;
} | null> {
  if (!isSupabaseConfigured || !supabase) return null;
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  if (!user) return null;
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const appMeta = (user.app_metadata ?? {}) as Record<string, unknown>;
  return {
    email: user.email ?? '',
    userId: user.id,
    name: typeof meta.full_name === 'string' ? meta.full_name : typeof meta.name === 'string' ? meta.name : undefined,
    provider: typeof appMeta.provider === 'string' ? appMeta.provider : undefined,
  };
}

export function onCloudAuthChange(
  callback: (session: { email: string; userId: string; name?: string; provider?: string } | null) => void
): () => void {
  if (!isSupabaseConfigured || !supabase) return () => {};
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    const user = session?.user;
    if (!user) {
      callback(null);
      return;
    }
    const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
    const appMeta = (user.app_metadata ?? {}) as Record<string, unknown>;
    callback({
      email: user.email ?? '',
      userId: user.id,
      name: typeof meta.full_name === 'string' ? meta.full_name : typeof meta.name === 'string' ? meta.name : undefined,
      provider: typeof appMeta.provider === 'string' ? appMeta.provider : undefined,
    });
  });
  return () => data.subscription.unsubscribe();
}

export async function signInCloudOwner(
  email: string,
  password: string
): Promise<{ ok: true; email: string } | { ok: false; error: string }> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: 'Supabase is not configured in .env' };
  }
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error || !data.user) {
    return { ok: false, error: error?.message ?? 'Sign-in failed' };
  }
  return { ok: true, email: data.user.email ?? email.trim() };
}

export async function signOutCloudOwner(): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  await supabase.auth.signOut();
}

export async function signInWithGoogle(
  redirectPath = '/login'
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: 'Supabase is not configured in .env' };
  }
  const redirectTo = `${window.location.origin}${redirectPath}`;
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo },
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function sendEmailOtp(
  email: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: 'Supabase is not configured in .env' };
  }
  const { error } = await supabase.auth.signInWithOtp({
    email: email.trim().toLowerCase(),
    options: { shouldCreateUser: true },
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function verifyEmailOtp(
  email: string,
  token: string
): Promise<{ ok: true; email: string; userId: string } | { ok: false; error: string }> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: 'Supabase is not configured in .env' };
  }
  const { data, error } = await supabase.auth.verifyOtp({
    email: email.trim().toLowerCase(),
    token: token.trim(),
    type: 'email',
  });
  if (error || !data.user) {
    return { ok: false, error: error?.message ?? 'Invalid OTP' };
  }
  return { ok: true, email: data.user.email ?? email.trim(), userId: data.user.id };
}

export async function saveFirstLoginLead(params: {
  authUserId: string;
  email: string;
  name: string;
  phone: string;
  dhabaName: string;
  city: string;
  source: 'google' | 'email_otp' | 'pricing';
  privacyAccepted: boolean;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!params.privacyAccepted) {
    return { ok: false, error: 'Privacy consent is required' };
  }
  const now = new Date().toISOString();
  if (isSupabaseConfigured && supabase) {
    const { error } = await supabase.from('leads').upsert(
      {
        auth_user_id: params.authUserId,
        email: params.email.trim().toLowerCase(),
        name: params.name.trim(),
        phone: params.phone.trim(),
        dhaba_name: params.dhabaName.trim(),
        city: params.city.trim(),
        source: params.source,
        status: 'signed_up',
        privacy_accepted_at: now,
        last_login_at: now,
        updated_at: now,
      },
      { onConflict: 'auth_user_id' }
    );
    if (error) return { ok: false, error: error.message };
  }
  return { ok: true };
}

export async function fetchServerEntitlement(
  restaurantId: string
): Promise<{ source: 'server' | 'cache' | 'none'; entitlement: Entitlement | null }> {
  if (isSupabaseConfigured && supabase && navigator.onLine) {
    try {
      const { data, error } = await supabase.rpc('get_entitlement', {
        p_restaurant_id: restaurantId,
      });
      if (!error && data && typeof data === 'object') {
        const result = data as Entitlement;
        cacheEntitlement(restaurantId, result);
        return { source: 'server', entitlement: result };
      }
    } catch {
      // Fall through to offline cache safely
    }
  }
  const cached = readCachedEntitlement(restaurantId);
  if (cached) return { source: 'cache', entitlement: cached };
  return { source: 'none', entitlement: null };
}

// ── Manual UPI QR Plan Payment Submissions (Supabase RPC) ─────────────────────

export async function submitManualUpiPayment(params: {
  planId: PlanId;
  billingCycle: 'monthly' | 'yearly';
  utr: string;
  referenceNote?: string;
}): Promise<{ ok: true; payment: SaasPaymentRecord } | { ok: false; code: string; error: string }> {
  const cleanUtr = normalizeUtr(params.utr);
  if (!isValidUtr(cleanUtr)) {
    return { ok: false, code: 'INVALID_UTR', error: 'INVALID_UTR' };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false, code: 'OFFLINE', error: 'OFFLINE' };
  }
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'OFFLINE', error: 'OFFLINE' };
  }

  // Require an active Supabase Auth session
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session?.user) {
    return { ok: false, code: 'AUTH_REQUIRED', error: 'AUTH_REQUIRED' };
  }

  try {
    const { data, error } = await supabase.rpc('submit_manual_upi_payment', {
      p_plan_id: params.planId,
      p_billing_cycle: params.billingCycle,
      p_utr: cleanUtr,
      p_reference_note: (params.referenceNote ?? '').trim(),
    });

    if (error || !data) {
      const msg = error?.message ?? 'Failed to save payment submission';
      return { ok: false, code: error?.code ?? 'RPC_ERROR', error: msg };
    }

    const row = data as SaasPaymentRecord;
    return { ok: true, payment: row };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'OFFLINE';
    return { ok: false, code: 'NETWORK_ERROR', error: msg };
  }
}

export async function listSaasPayments(
  restaurantId: string
): Promise<{ source: 'server' | 'none'; payments: SaasPaymentRecord[]; error?: string }> {
  if (!isSupabaseConfigured || !supabase || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return { source: 'none', payments: [] };
  }
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session?.user) {
    return { source: 'none', payments: [] };
  }
  const { data, error } = await supabase
    .from('saas_payments')
    .select('id, restaurant_id, plan_id, billing_cycle, amount_paise, currency, status, verification_state, utr, reference_note, created_at')
    .eq('restaurant_id', restaurantId)
    .order('created_at', { ascending: false });

  if (error) {
    return { source: 'none', payments: [], error: error.message };
  }
  return { source: 'server', payments: (data ?? []) as SaasPaymentRecord[] };
}

export const PLANS: {
  id: PlanId;
  name: string;
  pricePaise: number;
  target: string;
  features: string[];
}[] = [
  {
    id: 'free',
    name: 'Free',
    pricePaise: 0,
    target: 'Chhoti tapri',
    features: ['1 user', '30 bills / day', 'Basic sales report'],
  },
  {
    id: 'basic',
    name: 'Basic',
    pricePaise: 19900,
    target: 'Dhaba',
    features: ['3 users', 'Unlimited bills', 'KOT & Kitchen screen', 'Udhaar Khata'],
  },
  {
    id: 'pro',
    name: 'Pro',
    pricePaise: 39900,
    target: 'Busy restaurant',
    features: ['10 users', 'Stock & Expenses', 'Day closing & CSV export', 'Priority support'],
  },
  {
    id: 'hotel',
    name: 'Hotel',
    pricePaise: 69900,
    target: 'Rooms wale',
    features: ['Everything in Pro', 'Room check-in/out add-on', 'Configurable room GST slabs'],
  },
];

// ── Human-Readable Hindi / English Error Formatting ────────────────────────────

const ERROR_TEXT: Record<string, { hi: string; en: string }> = {
  OFFLINE: {
    hi: 'इंटरनेट कनेक्शन नहीं है। कृपया ऑनलाइन आकर दोबारा कोशिश करें।',
    en: 'You are offline. Please connect to the internet and try again.',
  },
  AUTH_REQUIRED: {
    hi: 'कृपया पहले मालिक के रूप में साइन इन करें।',
    en: 'Please sign in as the restaurant owner first.',
  },
  RESTAURANT_REQUIRED: {
    hi: 'पेमेंट से पहले अपने ढाबे का सेटअप पूरा करें।',
    en: 'Complete your restaurant setup before submitting payment.',
  },
  OWNER_REQUIRED: {
    hi: 'यह कार्य केवल ढाबे के मालिक (Owner) कर सकते हैं।',
    en: 'Only the restaurant owner can perform this action.',
  },
  INVALID_UTR: {
    hi: 'कृपया सही 8–22 अक्षरों/अंकों का UTR नंबर दर्ज करें।',
    en: 'Enter a valid alphanumeric UTR / reference number (8–22 characters).',
  },
  DUPLICATE_UTR: {
    hi: 'यह UTR नंबर पहले ही जमा किया जा चुका है। कृपया सही UTR जांचें।',
    en: 'This UTR number has already been submitted. Please check your bank statement.',
  },
  INVALID_PLAN: {
    hi: 'चुना गया प्लान उपलब्ध नहीं है।',
    en: 'The selected plan is unavailable or inactive.',
  },
  FREE_PLAN: {
    hi: 'फ्री प्लान के लिए UPI पेमेंट आवश्यक नहीं है।',
    en: 'Free plan does not require a UPI payment submission.',
  },
  NOT_CONFIGURED: {
    hi: 'क्लाउड सर्वर अभी कॉन्फ़िगर नहीं है।',
    en: 'Cloud server is not configured yet.',
  },
  RESTORE_FAILED: {
    hi: 'क्लाउड से आपका डेटा डाउनलोड नहीं हो सका। कृपया इंटरनेट जांचकर "दोबारा कोशिश करें" दबाएं।',
    en: 'Could not restore your restaurant data from the cloud. Check your connection and tap Retry.',
  },
  INVALID_PIN: {
    hi: 'कृपया ठीक 4 अंकों का संख्यात्मक PIN दर्ज करें।',
    en: 'Please enter a valid 4-digit numeric PIN.',
  },
};

export function formatUserFacingError(
  codeOrMessage: string | undefined,
  lang: 'hi' | 'en' = 'en'
): string {
  if (!codeOrMessage) {
    return lang === 'hi'
      ? 'कुछ गलत हो गया। कृपया दोबारा कोशिश करें।'
      : 'Something went wrong. Please try again.';
  }
  const key = codeOrMessage.trim().toUpperCase();
  if (ERROR_TEXT[key]) {
    return ERROR_TEXT[key][lang];
  }
  for (const [errCode, copy] of Object.entries(ERROR_TEXT)) {
    if (codeOrMessage.toUpperCase().includes(errCode)) {
      return copy[lang];
    }
  }
  if (codeOrMessage.toLowerCase().includes('already belongs')) {
    return lang === 'hi'
      ? 'आपका खाता पहले से एक ढाबे से जुड़ा है।'
      : 'Your account is already linked to a restaurant.';
  }
  return codeOrMessage;
}

// ── Owner Restaurant Bootstrap (New User RPC + 2nd Device Restore) ─────────────

export async function bootstrapOwnerRestaurant(params: {
  authUserId: string;
  dhabaName: string;
  ownerName: string;
  phone: string;
  address: string;
  pin?: string;
}): Promise<
  | {
      ok: true;
      mode: 'existing' | 'created';
      restaurantId: string;
      ownerId: string;
      restoredCount?: number;
    }
  | { ok: false; code: string; error: string }
> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false, code: 'OFFLINE', error: 'OFFLINE' };
  }
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'NOT_CONFIGURED', error: 'NOT_CONFIGURED' };
  }

  try {
    // 1. Check if this auth user already owns/belongs to a restaurant in the cloud
    const { data: existingUser, error: findErr } = await supabase
      .from('users')
      .select('id, restaurant_id, role, name, phone, pin_hash, active, created_at')
      .eq('auth_user_id', params.authUserId)
      .eq('active', true)
      .maybeSingle();

    if (findErr) {
      return { ok: false, code: 'SERVER_ERROR', error: findErr.message };
    }

    if (existingUser?.restaurant_id) {
      const restId = String(existingUser.restaurant_id);
      const restoreRes = await restoreFromCloud(restId);
      if (!restoreRes.ok) {
        return {
          ok: false,
          code: 'RESTORE_FAILED',
          error: restoreRes.error,
        };
      }
      return {
        ok: true,
        mode: 'existing',
        restaurantId: restId,
        ownerId: String(existingUser.id),
        restoredCount: restoreRes.restoredCount,
      };
    }

    // 2. New user: atomically create restaurant + owner + 14-day trial via RPC
    const pinHash = params.pin ? await hashPin(params.pin) : '';
    const { data: rpcRes, error: rpcErr } = await supabase.rpc(
      'create_restaurant_with_owner',
      {
        p_name: params.dhabaName.trim() || 'My Dhaba',
        p_owner_name: params.ownerName.trim() || 'Owner',
        p_phone: params.phone.trim(),
        p_address: params.address.trim(),
        p_pin_hash: pinHash,
      }
    );

    if (rpcErr || !rpcRes) {
      return {
        ok: false,
        code: 'RPC_ERROR',
        error: rpcErr?.message ?? 'Could not create restaurant',
      };
    }

    const created = rpcRes as {
      restaurant_id: string;
      owner_id: string;
      plan_id?: PlanId;
      trial_ends_at?: string;
    };

    const now = new Date().toISOString();
    const localRest: Restaurant = {
      id: created.restaurant_id,
      name: params.dhabaName.trim() || 'My Dhaba',
      address: params.address.trim(),
      phone: params.phone.trim(),
      gstin: '',
      gst_mode: 'off',
      gst_rate_bps: 500,
      upi_id: '',
      upi_payee_name: params.dhabaName.trim() || 'My Dhaba',
      device_series: 'A',
      cashier_max_discount_pct: 10,
      // Always start on server-assigned free plan; never set paid plan from client
      plan_id: 'free',
      trial_ends_at: created.trial_ends_at ?? now,
      onboarded: false,
      created_at: now,
      updated_at: now,
    };
    const localOwner: StaffUser = {
      id: created.owner_id,
      restaurant_id: created.restaurant_id,
      name: params.ownerName.trim() || 'Owner',
      phone: params.phone.trim(),
      role: 'owner',
      pin_hash: pinHash || (await hashPin(crypto.randomUUID().slice(0, 8))),
      active: true,
      failed_attempts: 0,
      locked_until: null,
      created_at: now,
    };

    await db.transaction('rw', [db.restaurants, db.users], async () => {
      await db.restaurants.put(localRest);
      await db.users.put(localOwner);
    });

    return {
      ok: true,
      mode: 'created',
      restaurantId: created.restaurant_id,
      ownerId: created.owner_id,
    };
  } catch (err) {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: err instanceof Error ? err.message : 'Network error',
    };
  }
}

/**
 * Sets or resets an owner's shared-device 4-digit PIN using per-user salted PBKDF2.
 * Never stores plaintext PINs; clears lockout state and queues a `users` sync update.
 */
export async function setOwnerPin(params: {
  restaurantId: string;
  userId: string;
  newPin: string;
}): Promise<{ ok: true } | { ok: false; code: string; error: string }> {
  const cleanPin = params.newPin.trim();
  if (!/^\d{4}$/.test(cleanPin)) {
    return { ok: false, code: 'INVALID_PIN', error: 'INVALID_PIN' };
  }

  const existing = await db.users.get(params.userId);
  if (!existing || existing.restaurant_id !== params.restaurantId) {
    return {
      ok: false,
      code: 'NOT_FOUND',
      error: 'Owner profile not found on this device.',
    };
  }

  const pinHash = await hashPin(cleanPin);
  const updated: StaffUser = {
    ...existing,
    pin_hash: pinHash,
    failed_attempts: 0,
    locked_until: null,
  };

  await db.users.put(updated);
  await enqueueSync(
    params.restaurantId,
    'users',
    'update',
    existing.id,
    updated as unknown as Record<string, unknown>
  );

  return { ok: true };
}

// ── Dodo Payments Checkout Session (TEST MODE ONLY) ────────────────────────────

export async function startDodoCheckout(params: {
  restaurantId: string;
  planId: PlanId;
  billingCycle: 'monthly' | 'yearly';
  customerEmail: string;
  customerName: string;
  returnUrl?: string;
}): Promise<
  | { ok: true; checkoutUrl: string; sessionId: string; environment: string }
  | { ok: false; error: string }
> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false, error: 'OFFLINE' };
  }
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: 'NOT_CONFIGURED' };
  }

  try {
    const { data, error } = await supabase.functions.invoke('dodo-create-checkout', {
      body: {
        restaurant_id: params.restaurantId,
        plan_id: params.planId,
        billing_cycle: params.billingCycle,
        customer_email: params.customerEmail,
        customer_name: params.customerName,
        return_url:
          params.returnUrl || `${window.location.origin}/payment-status`,
      },
    });

    if (error) {
      return { ok: false, error: error.message || 'Checkout creation failed' };
    }

    const payload = (data ?? {}) as {
      checkout_url?: string;
      session_id?: string;
      environment?: string;
      error?: string;
    };
    if (payload.error) {
      return { ok: false, error: payload.error };
    }
    if (!payload.checkout_url) {
      return { ok: false, error: 'Missing checkout_url from Dodo Payments' };
    }

    return {
      ok: true,
      checkoutUrl: payload.checkout_url,
      sessionId: payload.session_id ?? '',
      environment: payload.environment ?? 'test_mode',
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Checkout creation failed',
    };
  }
}

// ── Public Contact Messages (insert-only via RLS) ─────────────────────────────

export async function submitContactMessage(params: {
  name: string;
  phone: string;
  message: string;
  honeypot?: string;
}): Promise<
  | { ok: true }
  | { ok: false; code: 'SPAM' | 'NOT_CONFIGURED' | 'OFFLINE' | 'SERVER_ERROR'; error: string }
> {
  if ((params.honeypot ?? '').trim()) {
    return { ok: false, code: 'SPAM', error: 'Submission rejected.' };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false, code: 'OFFLINE', error: 'OFFLINE' };
  }
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'NOT_CONFIGURED', error: 'NOT_CONFIGURED' };
  }

  try {
    // Do NOT chain .select() — anon & authenticated users only have INSERT privilege under RLS.
    const { error } = await supabase.from('contact_messages').insert({
      name: params.name.trim(),
      phone: params.phone.replace(/\D/g, ''),
      message: params.message.trim(),
    });
    if (error) {
      return { ok: false, code: 'SERVER_ERROR', error: error.message };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      code: 'SERVER_ERROR',
      error: err instanceof Error ? err.message : 'Network error',
    };
  }
}
