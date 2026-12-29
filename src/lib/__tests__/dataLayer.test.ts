import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { formatBillNumber, getFinancialYear } from '../billNumber';
import { db } from '../db';
import {
  addCustomer,
  addDiningTable,
  addOrIncrementOrderItem,
  cancelBillWithReason,
  createCategory,
  createMenuItem,
  createParcelOrder,
  createStaff,
  finaliseBill,
  listStaff,
  recordKhataEntry,
  sendKotForOrder,
} from '../dataLayer';
import type { Restaurant } from '@/types/domain';

function makeRestaurant(id: string, name: string, series = 'A'): Restaurant {
  const now = new Date().toISOString();
  return {
    id,
    name,
    address: 'NH-48 Highway',
    phone: '9876543210',
    gstin: '',
    gst_mode: 'exclusive',
    gst_rate_bps: 500,
    upi_id: `${id}@upi`,
    device_series: series,
    cashier_max_discount_pct: 10,
    plan_id: 'pro',
    trial_ends_at: now,
    onboarded: true,
    created_at: now,
    updated_at: now,
  };
}

async function seedRestaurantMenu(restaurantId: string) {
  const category = await createCategory({
    restaurantId,
    name: 'Main Course',
    name_hi: 'मुख्य व्यंजन',
  });
  const item = await createMenuItem({
    restaurantId,
    categoryId: category.id,
    name: 'Dal Tadka',
    name_hi: 'दाल तड़का',
    veg: true,
    variants: [{ label: 'Full', price_paise: 14000 }],
  });
  const variant = (await db.item_variants.where('item_id').equals(item.id).first())!;
  return { category, item, variant };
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

describe('billNumber helpers', () => {
  it('computes Indian financial year across the March/April boundary', () => {
    expect(getFinancialYear(new Date(2026, 0, 15))).toBe('25-26'); // Jan 2026
    expect(getFinancialYear(new Date(2026, 2, 31))).toBe('25-26'); // Mar 31, 2026
    expect(getFinancialYear(new Date(2026, 3, 1))).toBe('26-27'); // Apr 1, 2026
    expect(getFinancialYear(new Date(2026, 11, 27))).toBe('26-27'); // Dec 27, 2026
    expect(getFinancialYear(new Date(2027, 2, 31))).toBe('26-27'); // Mar 31, 2027
    expect(getFinancialYear(new Date(2027, 3, 1))).toBe('27-28'); // Apr 1, 2027
  });

  it('formats bill numbers with uppercase series, FY, and 5-digit padded sequence', () => {
    expect(formatBillNumber('A', '26-27', 1)).toBe('A/26-27/00001');
    expect(formatBillNumber('b', '26-27', 42)).toBe('B/26-27/00042');
    expect(formatBillNumber('c-1', '26-27', 12345)).toBe('C1/26-27/12345');
    expect(formatBillNumber('', '26-27', 7)).toBe('A/26-27/00007');
    expect(formatBillNumber('A', '26-27', 0)).toBe('A/26-27/00001');
  });
});

describe('tenant isolation', () => {
  it('never leaks Restaurant A records when querying by Restaurant B restaurant_id', async () => {
    const restA = makeRestaurant('rest-a', 'Sharma Dhaba A', 'A');
    const restB = makeRestaurant('rest-b', 'Verma Dhaba B', 'B');
    await db.restaurants.bulkAdd([restA, restB]);

    await createStaff({
      restaurantId: restA.id,
      name: 'Ramesh',
      phone: '9000000001',
      role: 'cashier',
      pin: '1234',
    });
    await addDiningTable({ restaurantId: restA.id, name: 'T1', area: 'Hall', seats: 4 });
    const menuA = await seedRestaurantMenu(restA.id);
    const customerA = await addCustomer({
      restaurantId: restA.id,
      name: 'Raju Truck',
      phone: '9111111111',
    });
    const orderA = await createParcelOrder({ restaurantId: restA.id, createdBy: 'Ramesh' });
    await addOrIncrementOrderItem({
      restaurantId: restA.id,
      orderId: orderA.id,
      item: menuA.item,
      variant: menuA.variant,
      deltaQty: 1,
    });
    await finaliseBill({
      restaurantId: restA.id,
      orderId: orderA.id,
      discountPaise: 0,
      payments: [{ mode: 'cash', amount_paise: 14700 }],
      createdBy: 'Ramesh',
    });

    // Restaurant B should see zero records from Restaurant A
    expect(await listStaff(restB.id)).toEqual([]);
    expect(await db.categories.where('restaurant_id').equals(restB.id).toArray()).toEqual([]);
    expect(await db.menu_items.where('restaurant_id').equals(restB.id).toArray()).toEqual([]);
    expect(await db.dining_tables.where('restaurant_id').equals(restB.id).toArray()).toEqual([]);
    expect(await db.orders.where('restaurant_id').equals(restB.id).toArray()).toEqual([]);
    expect(await db.bills.where('restaurant_id').equals(restB.id).toArray()).toEqual([]);
    expect(await db.customers.where('restaurant_id').equals(restB.id).toArray()).toEqual([]);
    expect(await db.sync_queue.where('restaurant_id').equals(restB.id).toArray()).toEqual([]);

    // Confirm Restaurant A actually has its records
    expect(await listStaff(restA.id)).toHaveLength(1);
    expect(await db.bills.where('restaurant_id').equals(restA.id).toArray()).toHaveLength(1);
    expect((await db.customers.where('restaurant_id').equals(restA.id).toArray())[0].id).toBe(
      customerA.id
    );
  });
});

describe('offline bill creation', () => {
  it('creates 20 orders & finalises 20 bills with unique bill_no, unique UUIDs, and 20 pending sync items', async () => {
    const rest = makeRestaurant('rest-offline', 'Highway Dhaba', 'A');
    await db.restaurants.add(rest);
    const { item, variant } = await seedRestaurantMenu(rest.id);

    const bills = [];
    for (let i = 0; i < 20; i++) {
      const order = await createParcelOrder({ restaurantId: rest.id, createdBy: 'Owner' });
      await addOrIncrementOrderItem({
        restaurantId: rest.id,
        orderId: order.id,
        item,
        variant,
        deltaQty: 1,
      });
      const bill = await finaliseBill({
        restaurantId: rest.id,
        orderId: order.id,
        discountPaise: 0,
        payments: [{ mode: 'cash', amount_paise: 14700 }], // 14000 + 5% (700)
        createdBy: 'Owner',
      });
      bills.push(bill);
    }

    const billNos = new Set(bills.map((b) => b.bill_no));
    const billIds = new Set(bills.map((b) => b.id));
    expect(billNos.size).toBe(20);
    expect(billIds.size).toBe(20);

    const fy = getFinancialYear();
    expect(bills[0].bill_no).toBe(`A/${fy}/00001`);
    expect(bills[19].bill_no).toBe(`A/${fy}/00020`);

    const syncItems = await db.sync_queue
      .where('restaurant_id')
      .equals(rest.id)
      .filter((q) => q.status === 'pending' && q.table === 'bills' && q.operation === 'insert')
      .toArray();
    expect(syncItems).toHaveLength(20);
    // Orders, order_items, bill_counters, bills, and payments are ALL queued too
    const allQueuedTables = new Set(
      (await db.sync_queue.where('restaurant_id').equals(rest.id).toArray()).map((q) => q.table)
    );
    expect(allQueuedTables.has('orders')).toBe(true);
    expect(allQueuedTables.has('order_items')).toBe(true);
    expect(allQueuedTables.has('bill_counters')).toBe(true);
    expect(allQueuedTables.has('payments')).toBe(true);
  });
});

describe('finalised bill immutability & cancellation audit trail', () => {
  it('prevents re-billing an already billed order', async () => {
    const rest = makeRestaurant('rest-immut', 'Kisan Dhaba', 'A');
    await db.restaurants.add(rest);
    const { item, variant } = await seedRestaurantMenu(rest.id);

    const order = await createParcelOrder({ restaurantId: rest.id, createdBy: 'Owner' });
    await addOrIncrementOrderItem({
      restaurantId: rest.id,
      orderId: order.id,
      item,
      variant,
      deltaQty: 1,
    });
    await finaliseBill({
      restaurantId: rest.id,
      orderId: order.id,
      discountPaise: 0,
      payments: [{ mode: 'cash', amount_paise: 14700 }],
      createdBy: 'Owner',
    });

    await expect(
      finaliseBill({
        restaurantId: rest.id,
        orderId: order.id,
        discountPaise: 0,
        payments: [{ mode: 'cash', amount_paise: 14700 }],
        createdBy: 'Owner',
      })
    ).rejects.toThrow('Order is already billed');
  });

  it('requires a reason to cancel a bill and writes an audit_logs entry', async () => {
    const rest = makeRestaurant('rest-cancel', 'Apna Dhaba', 'A');
    await db.restaurants.add(rest);
    const { item, variant } = await seedRestaurantMenu(rest.id);

    const order = await createParcelOrder({ restaurantId: rest.id, createdBy: 'Owner' });
    await addOrIncrementOrderItem({
      restaurantId: rest.id,
      orderId: order.id,
      item,
      variant,
      deltaQty: 1,
    });
    const bill = await finaliseBill({
      restaurantId: rest.id,
      orderId: order.id,
      discountPaise: 0,
      payments: [{ mode: 'upi', amount_paise: 14700 }],
      createdBy: 'Owner',
    });

    await expect(
      cancelBillWithReason({
        restaurantId: rest.id,
        billId: bill.id,
        reason: '   ',
        userId: 'owner-1',
        userName: 'Sharma Ji',
      })
    ).rejects.toThrow('Cancel reason is required');

    const cancelled = await cancelBillWithReason({
      restaurantId: rest.id,
      billId: bill.id,
      reason: 'Wrong table entered',
      userId: 'owner-1',
      userName: 'Sharma Ji',
    });

    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.cancel_reason).toBe('Wrong table entered');
    expect(cancelled.cancelled_by).toBe('Sharma Ji');
    expect(cancelled.cancelled_at).toBeTruthy();

    const logs = await db.audit_logs
      .where('restaurant_id')
      .equals(rest.id)
      .filter((l) => l.record_id === bill.id)
      .toArray();
    expect(logs).toHaveLength(1);
    expect(logs[0].action).toBe('cancel_bill');
    expect(logs[0].record_type).toBe('bill');
    expect(logs[0].detail).toContain(bill.bill_no);
    expect(logs[0].detail).toContain('Wrong table entered');

    // Calling cancel again is a no-op and does not add duplicate audit logs
    const again = await cancelBillWithReason({
      restaurantId: rest.id,
      billId: bill.id,
      reason: 'Second attempt',
      userId: 'owner-1',
      userName: 'Sharma Ji',
    });
    expect(again.cancel_reason).toBe('Wrong table entered');
    expect(
      await db.audit_logs.where('restaurant_id').equals(rest.id).count()
    ).toBe(1);
  });
});

describe('udhaar & khata entries', () => {
  it('updates customer balance and creates khata_entries on udhaar bill and repayment', async () => {
    const rest = makeRestaurant('rest-khata', 'Punjabi Dhaba', 'A');
    await db.restaurants.add(rest);
    const { item, variant } = await seedRestaurantMenu(rest.id);

    const customer = await addCustomer({
      restaurantId: rest.id,
      name: 'Mahesh Driver',
      phone: '9988776655',
    });
    expect(customer.balance_paise).toBe(0);

    const order = await createParcelOrder({ restaurantId: rest.id, createdBy: 'Owner' });
    await addOrIncrementOrderItem({
      restaurantId: rest.id,
      orderId: order.id,
      item,
      variant,
      deltaQty: 2, // 28000 + 5% (1400) = 29400
    });

    const bill = await finaliseBill({
      restaurantId: rest.id,
      orderId: order.id,
      discountPaise: 0,
      payments: [
        {
          mode: 'udhaar',
          amount_paise: 29400,
          customer_id: customer.id,
          customer_name: customer.name,
        },
      ],
      createdBy: 'Owner',
    });

    const afterBill = await db.customers.get(customer.id);
    expect(afterBill?.balance_paise).toBe(29400);

    let entries = await db.khata_entries
      .where('customer_id')
      .equals(customer.id)
      .toArray();
    expect(entries).toHaveLength(1);
    expect(entries[0].type).toBe('debit');
    expect(entries[0].amount_paise).toBe(29400);
    expect(entries[0].bill_id).toBe(bill.id);
    expect(entries[0].note).toBe(`Bill ${bill.bill_no}`);

    // Partial repayment (credit) reduces customer balance
    await recordKhataEntry({
      restaurantId: rest.id,
      customerId: customer.id,
      type: 'credit',
      amountPaise: 10000,
      note: 'Cash received',
    });

    const afterPayment = await db.customers.get(customer.id);
    expect(afterPayment?.balance_paise).toBe(19400);

    entries = await db.khata_entries
      .where('customer_id')
      .equals(customer.id)
      .toArray();
    expect(entries).toHaveLength(2);
    const credit = entries.find((e) => e.type === 'credit');
    expect(credit?.amount_paise).toBe(10000);
    expect(credit?.note).toBe('Cash received');
  });

  it('reverses udhaar balance and adds credit khata entry when cancelling a full or split-payment bill, only once', async () => {
    const rest = makeRestaurant('rest-cancel-udhaar', 'Sher-e-Punjab', 'A');
    await db.restaurants.add(rest);
    const { item, variant } = await seedRestaurantMenu(rest.id);

    const customer = await addCustomer({
      restaurantId: rest.id,
      name: 'Balwant Singh',
      phone: '9988001122',
    });

    // Bill 1: Split payment (₹100 cash + ₹47 udhaar = ₹147)
    const order1 = await createParcelOrder({ restaurantId: rest.id, createdBy: 'Owner' });
    await addOrIncrementOrderItem({
      restaurantId: rest.id,
      orderId: order1.id,
      item,
      variant,
      deltaQty: 1, // 14000 + 5% (700) = 14700
    });
    const bill1 = await finaliseBill({
      restaurantId: rest.id,
      orderId: order1.id,
      discountPaise: 0,
      payments: [
        { mode: 'cash', amount_paise: 10000 },
        {
          mode: 'udhaar',
          amount_paise: 4700,
          customer_id: customer.id,
          customer_name: customer.name,
        },
      ],
      createdBy: 'Owner',
    });

    expect((await db.customers.get(customer.id))?.balance_paise).toBe(4700);

    // Cancel bill1 concurrently twice — MUST reverse only ONCE
    await Promise.all([
      cancelBillWithReason({
        restaurantId: rest.id,
        billId: bill1.id,
        reason: 'Customer cancelled order',
        userId: 'owner-1',
        userName: 'Owner',
      }),
      cancelBillWithReason({
        restaurantId: rest.id,
        billId: bill1.id,
        reason: 'Double tap cancel',
        userId: 'owner-1',
        userName: 'Owner',
      }),
    ]);

    expect((await db.customers.get(customer.id))?.balance_paise).toBe(0);
    const khataAfterCancel = await db.khata_entries
      .where('customer_id')
      .equals(customer.id)
      .toArray();
    const credits = khataAfterCancel.filter((e) => e.type === 'credit');
    expect(credits).toHaveLength(1);
    expect(credits[0].amount_paise).toBe(4700); // Only udhaar portion reversed, NOT cash
    expect(credits[0].bill_id).toBe(bill1.id);
    expect(credits[0].note).toContain(bill1.bill_no);
  });
});

describe('atomic per-device bill counter & no renumbering', () => {
  it('uses independent sequential counters per (restaurant, FY, device_series) and never reuses cancelled numbers', async () => {
    const restA = makeRestaurant('rest-counter', 'Highway Rasoi', 'A');
    await db.restaurants.add(restA);
    const { item, variant } = await seedRestaurantMenu(restA.id);

    const makeOrderWithItem = async () => {
      const o = await createParcelOrder({ restaurantId: restA.id, createdBy: 'Owner' });
      await addOrIncrementOrderItem({
        restaurantId: restA.id,
        orderId: o.id,
        item,
        variant,
        deltaQty: 1,
      });
      return o;
    };

    const o1 = await makeOrderWithItem();
    const o2 = await makeOrderWithItem();
    const o3 = await makeOrderWithItem();

    const [b1, b2] = await Promise.all([
      finaliseBill({
        restaurantId: restA.id,
        orderId: o1.id,
        discountPaise: 0,
        payments: [{ mode: 'cash', amount_paise: 14700 }],
        createdBy: 'Owner',
      }),
      finaliseBill({
        restaurantId: restA.id,
        orderId: o2.id,
        discountPaise: 0,
        payments: [{ mode: 'cash', amount_paise: 14700 }],
        createdBy: 'Owner',
      }),
    ]);

    const fy = getFinancialYear();
    expect(new Set([b1.bill_no, b2.bill_no])).toEqual(
      new Set([`A/${fy}/00001`, `A/${fy}/00002`])
    );

    // Cancel bill 1 — bill 1 keeps its original bill_no, and bill 3 gets 00003 (never reused)
    const originalB1No = b1.bill_no;
    const cancelled = await cancelBillWithReason({
      restaurantId: restA.id,
      billId: b1.id,
      reason: 'Mistake',
      userId: 'owner-1',
      userName: 'Owner',
    });
    expect(cancelled.bill_no).toBe(originalB1No);

    const b3 = await finaliseBill({
      restaurantId: restA.id,
      orderId: o3.id,
      discountPaise: 0,
      payments: [{ mode: 'cash', amount_paise: 14700 }],
      createdBy: 'Owner',
    });
    expect(b3.bill_no).toBe(`A/${fy}/00003`);

    // Switching device_series to B starts its own counter at 00001
    await db.restaurants.update(restA.id, { device_series: 'B' });
    const o4 = await makeOrderWithItem();
    const b4 = await finaliseBill({
      restaurantId: restA.id,
      orderId: o4.id,
      discountPaise: 0,
      payments: [{ mode: 'cash', amount_paise: 14700 }],
      createdBy: 'Owner',
    });
    expect(b4.bill_no).toBe(`B/${fy}/00001`);

    // No bill was deleted or renumbered
    const allBills = await db.bills.where('restaurant_id').equals(restA.id).toArray();
    expect(allBills).toHaveLength(4);
    expect(allBills.find((b) => b.id === b1.id)?.bill_no).toBe(originalB1No);
  });
});

describe('double-tap & two-tab concurrency safety', () => {
  it('allows only one finaliseBill call to succeed when invoked twice concurrently on the same order', async () => {
    const rest = makeRestaurant('rest-race-bill', 'Race Dhaba', 'A');
    await db.restaurants.add(rest);
    const { item, variant } = await seedRestaurantMenu(rest.id);

    const order = await createParcelOrder({ restaurantId: rest.id, createdBy: 'Owner' });
    await addOrIncrementOrderItem({
      restaurantId: rest.id,
      orderId: order.id,
      item,
      variant,
      deltaQty: 1,
    });

    const results = await Promise.allSettled([
      finaliseBill({
        restaurantId: rest.id,
        orderId: order.id,
        discountPaise: 0,
        payments: [{ mode: 'cash', amount_paise: 14700 }],
        createdBy: 'Owner',
      }),
      finaliseBill({
        restaurantId: rest.id,
        orderId: order.id,
        discountPaise: 0,
        payments: [{ mode: 'cash', amount_paise: 14700 }],
        createdBy: 'Owner',
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(await db.bills.where('restaurant_id').equals(rest.id).count()).toBe(1);
  });

  it('creates only one KOT when sendKotForOrder is invoked twice concurrently', async () => {
    const rest = makeRestaurant('rest-race-kot', 'Kitchen Race Dhaba', 'A');
    await db.restaurants.add(rest);
    const { item, variant } = await seedRestaurantMenu(rest.id);

    const order = await createParcelOrder({ restaurantId: rest.id, createdBy: 'Waiter' });
    await addOrIncrementOrderItem({
      restaurantId: rest.id,
      orderId: order.id,
      item,
      variant,
      deltaQty: 2,
    });

    const [k1, k2] = await Promise.all([
      sendKotForOrder(order.id),
      sendKotForOrder(order.id),
    ]);

    const created = [k1, k2].filter(Boolean);
    expect(created).toHaveLength(1);
    expect(await db.kots.where('order_id').equals(order.id).count()).toBe(1);
  });
});

describe('payment sum validation & cash change separation', () => {
  it('rejects underpayments, overpayments, and negative amounts, and keeps cash change separate', async () => {
    const rest = makeRestaurant('rest-pay-val', 'Exact Pay Dhaba', 'A');
    await db.restaurants.add(rest);
    const { item, variant } = await seedRestaurantMenu(rest.id);

    const order = await createParcelOrder({ restaurantId: rest.id, createdBy: 'Cashier' });
    await addOrIncrementOrderItem({
      restaurantId: rest.id,
      orderId: order.id,
      item,
      variant,
      deltaQty: 1, // total = 14700
    });

    // Underpayment rejected
    await expect(
      finaliseBill({
        restaurantId: rest.id,
        orderId: order.id,
        discountPaise: 0,
        payments: [{ mode: 'cash', amount_paise: 14600 }],
        createdBy: 'Cashier',
      })
    ).rejects.toThrow(/match|less|exact/i);

    // Overpayment in payments[] rejected
    await expect(
      finaliseBill({
        restaurantId: rest.id,
        orderId: order.id,
        discountPaise: 0,
        payments: [{ mode: 'cash', amount_paise: 20000 }],
        createdBy: 'Cashier',
      })
    ).rejects.toThrow(/match|exceed|exact/i);

    // Negative payment rejected
    await expect(
      finaliseBill({
        restaurantId: rest.id,
        orderId: order.id,
        discountPaise: 0,
        payments: [
          { mode: 'cash', amount_paise: 20000 },
          { mode: 'upi', amount_paise: -5300 },
        ],
        createdBy: 'Cashier',
      })
    ).rejects.toThrow(/positive|invalid|negative/i);

    // Valid exact payment with separate cashTenderedPaise (₹200 given for ₹147 bill -> ₹53 change)
    const bill = await finaliseBill({
      restaurantId: rest.id,
      orderId: order.id,
      discountPaise: 0,
      payments: [{ mode: 'cash', amount_paise: 14700 }],
      cashTenderedPaise: 20000,
      createdBy: 'Cashier',
    });

    const recordedSum = bill.payments.reduce((s, p) => s + p.amount_paise, 0);
    expect(recordedSum).toBe(14700);
    expect(bill.cash_tendered_paise).toBe(20000);
    expect(bill.change_paise).toBe(5300);
  });
});
