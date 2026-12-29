import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../supabase', () => ({
  isSupabaseConfigured: false,
  supabase: null,
}));

import { db } from '../db';
import {
  addCustomer,
  addDiningTable,
  addExpense,
  addOrIncrementOrderItem,
  addStockItem,
  cancelBillWithReason,
  createCategory,
  createMenuItem,
  createParcelOrder,
  finaliseBill,
  flushSyncQueue,
  migrateLocalRestaurantId,
  moveStock,
  recordDayClosing,
  recordKhataEntry,
  sendKotForOrder,
} from '../dataLayer';
import {
  computeSyncBackoffMs,
  getSyncOrderRank,
  mapRecordForSupabase,
} from '../syncMapper';
import type { Restaurant } from '@/types/domain';

function makeRestaurant(id: string): Restaurant {
  const now = new Date().toISOString();
  return {
    id,
    name: 'Sync Test Dhaba',
    address: 'NH-48',
    phone: '9876543210',
    gstin: '',
    gst_mode: 'exclusive',
    gst_rate_bps: 500,
    upi_id: 'sync@upi',
    upi_payee_name: 'Sync Dhaba',
    device_series: 'A',
    cashier_max_discount_pct: 10,
    plan_id: 'pro',
    trial_ends_at: now,
    onboarded: true,
    created_at: now,
    updated_at: now,
  };
}

beforeEach(async () => {
  await Promise.all([
    db.restaurants.clear(),
    db.users.clear(),
    db.categories.clear(),
    db.menu_items.clear(),
    db.item_variants.clear(),
    db.dining_tables.clear(),
    db.orders.clear(),
    db.order_items.clear(),
    db.kots.clear(),
    db.bills.clear(),
    db.bill_counters.clear(),
    db.customers.clear(),
    db.khata_entries.clear(),
    db.expenses.clear(),
    db.stock_items.clear(),
    db.stock_moves.clear(),
    db.day_closings.clear(),
    db.audit_logs.clear(),
    db.sync_queue.clear(),
  ]);
});

describe('syncMapper schema alignment (0001 + 0013)', () => {
  it('preserves bill items, discount_label, cancel details, gst fields and cash change', () => {
    const mapped = mapRecordForSupabase('bills', {
      id: '11111111-1111-4111-8111-111111111111',
      restaurant_id: '22222222-2222-4222-8222-222222222222',
      order_id: '33333333-3333-4333-8333-333333333333',
      financial_year: '26-27',
      bill_no: 'A/26-27/00001',
      table_label: 'T1',
      order_type: 'dine_in',
      items: [{ name: 'Dal Tadka', qty: 1, unit_price_paise: 14000, line_total_paise: 14000 }],
      subtotal_paise: 14000,
      discount_paise: 1000,
      discount_label: 'VIP ₹10',
      taxable_paise: 13000,
      cgst_paise: 325,
      sgst_paise: 325,
      gst_rate_bps: 500,
      gst_mode: 'exclusive',
      round_off_paise: 0,
      total_paise: 13650,
      cash_tendered_paise: 20000,
      change_paise: 6350,
      status: 'cancelled',
      cancel_reason: 'Wrong table',
      cancelled_by: 'Owner',
      cancelled_at: '2026-12-29T00:00:00.000Z',
      created_by: 'Cashier',
    });

    expect(mapped.table).toBe('bills');
    expect(mapped.row.discount_label).toBe('VIP ₹10');
    expect(mapped.row.items).toHaveLength(1);
    expect(mapped.row.cancelled_by).toBe('Owner');
    expect(mapped.row.cash_tendered_paise).toBe(20000);
    expect(mapped.row.change_paise).toBe(6350);
    expect(mapped.row.created_by_name).toBe('Cashier');
  });

  it('preserves payment customer links and routes non-UUID actor names safely', () => {
    const payment = mapRecordForSupabase('payments', {
      id: 'p1',
      restaurant_id: 'r1',
      bill_id: 'b1',
      mode: 'udhaar',
      amount_paise: 5000,
      customer_id: 'c1',
      customer_name: 'Raju Truck',
      reference_id: 'UPIREF123',
      confirmed_by: 'Cashier',
      confirmed_at: '2026-12-29T00:00:00.000Z',
    });
    expect(payment.row.customer_id).toBe('c1');
    expect(payment.row.customer_name).toBe('Raju Truck');
    expect(payment.row.reference_id).toBe('UPIREF123');

    const order = mapRecordForSupabase('orders', {
      id: 'o1',
      restaurant_id: 'r1',
      table_label: 'Parcel #1',
      type: 'parcel',
      status: 'open',
      created_by: 'Owner',
    });
    expect(order.row.created_by).toBeUndefined();
    expect(order.row.created_by_name).toBe('Owner');
  });

  it('orders parent tables strictly before child tables', () => {
    expect(getSyncOrderRank('restaurants')).toBeLessThan(getSyncOrderRank('users'));
    expect(getSyncOrderRank('categories')).toBeLessThan(getSyncOrderRank('menu_items'));
    expect(getSyncOrderRank('menu_items')).toBeLessThan(getSyncOrderRank('item_variants'));
    expect(getSyncOrderRank('dining_tables')).toBeLessThan(getSyncOrderRank('orders'));
    expect(getSyncOrderRank('orders')).toBeLessThan(getSyncOrderRank('bills'));
    expect(getSyncOrderRank('bills')).toBeLessThan(getSyncOrderRank('payments'));
    expect(getSyncOrderRank('customers')).toBeLessThan(getSyncOrderRank('khata_entries'));
    expect(getSyncOrderRank('stock_items')).toBeLessThan(getSyncOrderRank('stock_moves'));
  });

  it('computes capped exponential backoff', () => {
    expect(computeSyncBackoffMs(1)).toBe(2000);
    expect(computeSyncBackoffMs(2)).toBe(4000);
    expect(computeSyncBackoffMs(3)).toBe(8000);
    expect(computeSyncBackoffMs(20)).toBe(300000);
  });
});

describe('complete sync queue coverage & offline safety', () => {
  it('enqueues every business table write including payments, khata, stock, expenses and day closings', async () => {
    const restId = 'rest-full-sync';
    await db.restaurants.add(makeRestaurant(restId));

    const cat = await createCategory({ restaurantId: restId, name: 'Dal', name_hi: 'दाल' });
    const item = await createMenuItem({
      restaurantId: restId,
      categoryId: cat.id,
      name: 'Dal Fry',
      name_hi: 'दाल फ्राई',
      veg: true,
      variants: [{ label: 'Full', price_paise: 14000 }],
    });
    const variant = (await db.item_variants.where('item_id').equals(item.id).first())!;
    await addDiningTable({ restaurantId: restId, name: 'T1', area: 'Hall', seats: 4 });
    const customer = await addCustomer({ restaurantId: restId, name: 'Mohan', phone: '9999999999' });
    const stockItem = await addStockItem({ restaurantId: restId, name: 'Paneer', unit: 'kg', qty: 5, lowLimit: 1 });
    await moveStock({ restaurantId: restId, stockItemId: stockItem.id, type: 'out', qty: 1, note: 'Lunch' });
    const order = await createParcelOrder({ restaurantId: restId, createdBy: 'Owner' });
    await addOrIncrementOrderItem({ restaurantId: restId, orderId: order.id, item, variant, deltaQty: 1 });
    await sendKotForOrder(order.id);
    const bill = await finaliseBill({
      restaurantId: restId,
      orderId: order.id,
      discountPaise: 0,
      payments: [
        { mode: 'cash', amount_paise: 10000 },
        { mode: 'udhaar', amount_paise: 4700, customer_id: customer.id, customer_name: customer.name },
      ],
      createdBy: 'Owner',
    });
    await cancelBillWithReason({
      restaurantId: restId,
      billId: bill.id,
      reason: 'Customer changed mind',
      userId: 'owner-1',
      userName: 'Owner',
    });
    await recordKhataEntry({
      restaurantId: restId,
      customerId: customer.id,
      type: 'credit',
      amountPaise: 500,
      note: 'Advance',
    });
    await addExpense({
      restaurantId: restId,
      category: 'Milk',
      amountPaise: 25000,
      note: 'Morning milk',
      createdBy: 'Owner',
    });
    await recordDayClosing({
      restaurantId: restId,
      date: '2026-12-29',
      expectedCashPaise: 10000,
      actualCashPaise: 10000,
      note: 'Matched',
      closedBy: 'Owner',
    });

    const queuedTables = new Set(
      (await db.sync_queue.where('restaurant_id').equals(restId).toArray()).map((q) => q.table)
    );

    for (const expected of [
      'categories',
      'menu_items',
      'item_variants',
      'dining_tables',
      'customers',
      'stock_items',
      'stock_moves',
      'orders',
      'order_items',
      'kots',
      'bill_counters',
      'bills',
      'payments',
      'khata_entries',
      'expenses',
      'day_closings',
      'audit_logs',
    ]) {
      expect(queuedTables.has(expected), `Missing sync_queue entry for ${expected}`).toBe(true);
    }

    // Without Supabase configured, flushSyncQueue MUST return 0 and NEVER mark items synced
    const flushed = await flushSyncQueue(restId);
    expect(flushed).toBe(0);
    const statuses = (await db.sync_queue.where('restaurant_id').equals(restId).toArray()).map(
      (q) => q.status
    );
    expect(statuses.every((s) => s === 'pending')).toBe(true);
  });
});

describe('migrateLocalRestaurantId', () => {
  it('moves all local records including bill_counters and sync_queue with zero data loss', async () => {
    const oldId = '00000000-0000-4000-8000-000000000001';
    const newId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

    await db.restaurants.add(makeRestaurant(oldId));
    const cat = await createCategory({ restaurantId: oldId, name: 'Roti', name_hi: 'रोटी' });
    const item = await createMenuItem({
      restaurantId: oldId,
      categoryId: cat.id,
      name: 'Tandoori Roti',
      name_hi: 'तंदूरी रोटी',
      veg: true,
      variants: [{ label: 'Pc', price_paise: 2000 }],
    });
    const variant = (await db.item_variants.where('item_id').equals(item.id).first())!;
    const order = await createParcelOrder({ restaurantId: oldId, createdBy: 'Owner' });
    await addOrIncrementOrderItem({ restaurantId: oldId, orderId: order.id, item, variant, deltaQty: 5 });
    await finaliseBill({
      restaurantId: oldId,
      orderId: order.id,
      discountPaise: 0,
      payments: [{ mode: 'cash', amount_paise: 10500 }],
      createdBy: 'Owner',
    });

    const billCountBefore = await db.bills.where('restaurant_id').equals(oldId).count();
    const queueCountBefore = await db.sync_queue.where('restaurant_id').equals(oldId).count();

    await migrateLocalRestaurantId(oldId, newId);

    expect(await db.restaurants.get(oldId)).toBeUndefined();
    expect(await db.restaurants.get(newId)).toBeDefined();
    expect(await db.bills.where('restaurant_id').equals(newId).count()).toBe(billCountBefore);
    expect(await db.sync_queue.where('restaurant_id').equals(newId).count()).toBe(queueCountBefore);
    expect(await db.bill_counters.where('restaurant_id').equals(newId).count()).toBe(1);
    expect(await db.bills.where('restaurant_id').equals(oldId).count()).toBe(0);
    expect(await db.sync_queue.where('restaurant_id').equals(oldId).count()).toBe(0);
  });
});
