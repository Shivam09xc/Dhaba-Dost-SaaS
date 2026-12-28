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
      .filter((q) => q.status === 'pending')
      .toArray();
    expect(syncItems).toHaveLength(20);
    expect(syncItems.every((s) => s.table === 'bills' && s.operation === 'insert')).toBe(true);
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
});
