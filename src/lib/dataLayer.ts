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
import { formatBillNumber, getFinancialYear, getTodayKey, hashPin } from './billNumber';
import { NORTH_INDIAN_DHABA_TEMPLATE } from './seed';
import { isSupabaseConfigured, supabase } from './supabase';
import { validatePayeeName, validateUpiId } from './paymentProvider';
import { mapRecordForSupabase } from './syncMapper';
import {
  cacheEntitlement,
  readCachedEntitlement,
  type Entitlement,
} from './entitlement';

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

  const candidateHash = await hashPin(pin);
  if (candidateHash === user.pin_hash) {
    const reset: StaffUser = { ...user, failed_attempts: 0, locked_until: null };
    await db.users.put(reset);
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
  await db.transaction('rw', [db.menu_items, db.item_variants], async () => {
    await db.menu_items.add(item);
    await db.item_variants.bulkAdd(variantRows);
  });
  return item;
}

export async function toggleMenuItemAvailability(itemId: string, available: boolean): Promise<void> {
  await db.menu_items.update(itemId, { available });
}

export async function updateVariantPrice(variantId: string, pricePaise: number): Promise<void> {
  await db.item_variants.update(variantId, { price_paise: Math.max(0, Math.round(pricePaise)) });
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
  await db.transaction('rw', [db.orders, db.dining_tables], async () => {
    await db.orders.add(order);
    await db.dining_tables.update(table.id, { status: 'occupied', active_order_id: order.id });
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
    } else {
      await db.order_items.update(match.id, { qty: nextQty });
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
}

export async function updateOrderItemQty(orderItemId: string, qty: number): Promise<void> {
  if (qty <= 0) {
    await db.order_items.delete(orderItemId);
  } else {
    await db.order_items.update(orderItemId, { qty: Math.round(qty) });
  }
}

export async function updateOrderItemNote(orderItemId: string, note: string): Promise<void> {
  await db.order_items.update(orderItemId, { note: note.trim() });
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
  await db.order_items.update(row.id, {
    cancelled: true,
    cancel_reason: params.reason.trim(),
  });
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

  await db.transaction('rw', [db.kots, db.order_items, db.orders], async () => {
    await db.kots.add(kot);
    for (const oi of unsent) {
      await db.order_items.update(oi.id, { kot_id: kot.id });
    }
    await db.orders.update(order.id, { updated_at: now });
  });

  await enqueueSync(order.restaurant_id, 'kots', 'insert', kot.id, kot as unknown as Record<string, unknown>);
  return kot;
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
  createdBy: string;
  gstModeOverride?: GstMode;
}): Promise<Bill> {
  const restaurant = await db.restaurants.get(params.restaurantId);
  if (!restaurant) throw new Error('Restaurant not found');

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

  const paidTotal = params.payments.reduce((s, p) => s + Math.round(p.amount_paise), 0);
  if (paidTotal < calc.totalPaise) {
    throw new Error('Payment amount is less than bill total');
  }

  const fy = getFinancialYear();
  const fyCount = await db.bills
    .where('restaurant_id')
    .equals(params.restaurantId)
    .filter((b) => b.financial_year === fy)
    .count();
  const billNo = formatBillNumber(restaurant.device_series, fy, fyCount + 1);
  const billId = crypto.randomUUID();
  const now = new Date().toISOString();

  const paymentLines: PaymentLine[] = params.payments
    .filter((p) => p.amount_paise > 0)
    .map((p) => ({
      id: crypto.randomUUID(),
      restaurant_id: params.restaurantId,
      bill_id: billId,
      mode: p.mode,
      amount_paise: Math.round(p.amount_paise),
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
    status: 'final',
    payments: paymentLines,
    created_by: params.createdBy,
    created_at: now,
  };

  await db.transaction(
    'rw',
    [db.bills, db.orders, db.dining_tables, db.customers, db.khata_entries, db.sync_queue],
    async () => {
      await db.bills.add(bill);
      await db.orders.update(order.id, { status: 'billed', updated_at: now });
      if (order.table_id) {
        await db.dining_tables.update(order.table_id, { status: 'free', active_order_id: null });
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
          }
        }
      }
      await enqueueSync(
        params.restaurantId,
        'bills',
        'insert',
        bill.id,
        bill as unknown as Record<string, unknown>
      );
    }
  );

  return bill;
}

export async function cancelBillWithReason(params: {
  restaurantId: string;
  billId: string;
  reason: string;
  userId: string;
  userName: string;
}): Promise<Bill> {
  const bill = await db.bills.get(params.billId);
  if (!bill) throw new Error('Bill not found');
  if (bill.status === 'cancelled') return bill;
  if (!params.reason.trim()) throw new Error('Cancel reason is required');

  const now = new Date().toISOString();
  const updated: Bill = {
    ...bill,
    status: 'cancelled',
    cancel_reason: params.reason.trim(),
    cancelled_by: params.userName,
    cancelled_at: now,
  };
  await db.bills.put(updated);
  await logAudit({
    restaurantId: params.restaurantId,
    userId: params.userId,
    userName: params.userName,
    action: 'cancel_bill',
    recordType: 'bill',
    recordId: bill.id,
    detail: `Bill ${bill.bill_no} cancelled: ${params.reason.trim()}`,
  });
  await enqueueSync(params.restaurantId, 'bills', 'update', bill.id, updated as unknown as Record<string, unknown>);
  return updated;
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
  return customer;
}

export async function recordKhataEntry(params: {
  restaurantId: string;
  customerId: string;
  type: 'debit' | 'credit';
  amountPaise: number;
  note: string;
}): Promise<void> {
  const customer = await db.customers.get(params.customerId);
  if (!customer) throw new Error('Customer not found');
  const amt = Math.max(0, Math.round(params.amountPaise));
  if (amt === 0) return;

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
  await db.transaction('rw', [db.customers, db.khata_entries], async () => {
    await db.customers.update(customer.id, { balance_paise: customer.balance_paise + delta });
    await db.khata_entries.add(entry);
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
  const item: StockItem = {
    id: crypto.randomUUID(),
    restaurant_id: params.restaurantId,
    name: params.name.trim(),
    unit: params.unit.trim() || 'kg',
    qty: Math.max(0, params.qty),
    low_limit: Math.max(0, params.lowLimit),
    updated_at: new Date().toISOString(),
  };
  await db.stock_items.add(item);
  return item;
}

export async function moveStock(params: {
  restaurantId: string;
  stockItemId: string;
  type: 'in' | 'out';
  qty: number;
  note: string;
}): Promise<void> {
  const item = await db.stock_items.get(params.stockItemId);
  if (!item) return;
  const qty = Math.max(0, params.qty);
  const nextQty = params.type === 'in' ? item.qty + qty : Math.max(0, item.qty - qty);
  const move: StockMove = {
    id: crypto.randomUUID(),
    restaurant_id: params.restaurantId,
    stock_item_id: item.id,
    type: params.type,
    qty,
    note: params.note.trim(),
    created_at: new Date().toISOString(),
  };
  await db.transaction('rw', [db.stock_items, db.stock_moves], async () => {
    await db.stock_items.update(item.id, { qty: nextQty, updated_at: new Date().toISOString() });
    await db.stock_moves.add(move);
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
  return closing;
}

// ── Sync Queue (Offline-first flush) ───────────────────────────────────────────

export async function flushSyncQueue(restaurantId: string): Promise<number> {
  const pending = await db.sync_queue
    .where('restaurant_id')
    .equals(restaurantId)
    .filter((q) => q.status === 'pending' || q.status === 'failed')
    .toArray();

  if (pending.length === 0) return 0;

  // Offline/local-only mode (no Supabase credentials configured): mark synced locally
  if (!isSupabaseConfigured || !supabase) {
    await db.sync_queue.bulkUpdate(
      pending.map((item) => ({
        key: item.id,
        changes: { status: 'synced' as const, attempts: item.attempts + 1 },
      }))
    );
    return pending.length;
  }

  let syncedCount = 0;

  for (const item of pending) {
    try {
      let errorMessage: string | null = null;

      const mapped = mapRecordForSupabase(item.table, item.payload);

      if (item.operation === 'update') {
        const { error } = await supabase
          .from(mapped.table)
          .update(mapped.row)
          .eq('id', item.record_id)
          .eq('restaurant_id', item.restaurant_id);
        if (error) errorMessage = error.message;
      } else {
        // Use idempotent upsert on client-generated UUID so retries never duplicate rows
        const { error } = await supabase
          .from(mapped.table)
          .upsert(mapped.row, { onConflict: 'id' });
        if (error) errorMessage = error.message;
      }

      if (errorMessage) {
        await db.sync_queue.update(item.id, {
          status: 'failed',
          attempts: item.attempts + 1,
          last_error: errorMessage,
        });
      } else {
        await db.sync_queue.update(item.id, {
          status: 'synced',
          attempts: item.attempts + 1,
          last_error: undefined,
        });
        syncedCount++;
      }
    } catch (err) {
      await db.sync_queue.update(item.id, {
        status: 'failed',
        attempts: item.attempts + 1,
        last_error: err instanceof Error ? err.message : 'Network error',
      });
    }
  }

  return syncedCount;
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
