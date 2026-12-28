import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { updateRestaurantUpiSettings } from '@/lib/dataLayer';
import {
  buildUpiPaymentLink,
  formatPaiseToRupeeDecimal,
  generatePaymentRef,
  LocalUpiQrProvider,
  validatePayeeName,
  validateUpiId,
} from '@/lib/paymentProvider';
import type { Restaurant } from '@/types/domain';

describe('validateUpiId & validatePayeeName', () => {
  it('accepts valid UPI IDs', () => {
    expect(validateUpiId('sharmadhaba@upi').valid).toBe(true);
    expect(validateUpiId('9876543210@ybl').valid).toBe(true);
    expect(validateUpiId('dhaba.dost_1@okicici').valid).toBe(true);
  });

  it('rejects invalid UPI IDs', () => {
    expect(validateUpiId('').valid).toBe(false);
    expect(validateUpiId('invalid').valid).toBe(false);
    expect(validateUpiId('has space@upi').valid).toBe(false);
    expect(validateUpiId('@bank').valid).toBe(false);
    expect(validateUpiId('user@').valid).toBe(false);
  });

  it('validates payee names', () => {
    expect(validatePayeeName('Sharma Highway Dhaba').valid).toBe(true);
    expect(validatePayeeName('').valid).toBe(false);
    expect(validatePayeeName('A').valid).toBe(false);
    expect(validatePayeeName('X'.repeat(61)).valid).toBe(false);
  });
});

describe('formatPaiseToRupeeDecimal', () => {
  it('converts integer paise without floating point inaccuracy', () => {
    expect(formatPaiseToRupeeDecimal(0)).toBe('0.00');
    expect(formatPaiseToRupeeDecimal(5)).toBe('0.05');
    expect(formatPaiseToRupeeDecimal(50)).toBe('0.50');
    expect(formatPaiseToRupeeDecimal(19950)).toBe('199.50');
    expect(formatPaiseToRupeeDecimal(20000)).toBe('200.00');
    expect(formatPaiseToRupeeDecimal(1234567)).toBe('12345.67');
  });

  it('rejects negative or non-integer paise', () => {
    expect(() => formatPaiseToRupeeDecimal(-1)).toThrow();
    expect(() => formatPaiseToRupeeDecimal(10.5)).toThrow();
  });
});

describe('generatePaymentRef', () => {
  it('produces unique alphanumeric-only references', () => {
    const refs = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const ref = generatePaymentRef('DD');
      expect(ref).toMatch(/^[A-Z0-9]+$/);
      expect(ref.length).toBeLessThanOrEqual(32);
      refs.add(ref);
    }
    expect(refs.size).toBe(100);
  });
});

describe('buildUpiPaymentLink', () => {
  it('builds a valid upi://pay link with exact amount, INR currency, and alphanumeric tr', () => {
    const uri = buildUpiPaymentLink({
      upiId: 'sharmadhaba@upi',
      payeeName: 'Sharma Highway Dhaba',
      amountPaise: 25075,
      transactionRef: 'DD261227ABC1',
      note: 'Table T1',
    });

    expect(uri.startsWith('upi://pay?')).toBe(true);
    const parsed = new URL(uri);
    expect(parsed.searchParams.get('pa')).toBe('sharmadhaba@upi');
    expect(parsed.searchParams.get('pn')).toBe('Sharma Highway Dhaba');
    expect(parsed.searchParams.get('am')).toBe('250.75');
    expect(parsed.searchParams.get('cu')).toBe('INR');
    expect(parsed.searchParams.get('tr')).toBe('DD261227ABC1');
    expect(parsed.searchParams.get('tn')).toBe('Table T1');
  });

  it('strips non-alphanumeric chars from transactionRef', () => {
    const uri = buildUpiPaymentLink({
      upiId: 'dhaba@ybl',
      payeeName: 'Apna Dhaba',
      amountPaise: 10000,
      transactionRef: 'dd-2026/001!',
    });
    const parsed = new URL(uri);
    expect(parsed.searchParams.get('tr')).toBe('DD2026001');
  });

  it('throws on invalid UPI ID, empty name, or zero/negative amount', () => {
    expect(() =>
      buildUpiPaymentLink({
        upiId: 'bad-upi',
        payeeName: 'Dhaba',
        amountPaise: 10000,
      })
    ).toThrow();
    expect(() =>
      buildUpiPaymentLink({
        upiId: 'dhaba@upi',
        payeeName: '',
        amountPaise: 10000,
      })
    ).toThrow();
    expect(() =>
      buildUpiPaymentLink({
        upiId: 'dhaba@upi',
        payeeName: 'Dhaba',
        amountPaise: 0,
      })
    ).toThrow();
  });
});

describe('LocalUpiQrProvider', () => {
  it('creates an intent and records manual confirmation', () => {
    const provider = new LocalUpiQrProvider();
    expect(provider.supportsAutoVerification).toBe(false);

    const intent = provider.createIntent({
      upiId: 'dhaba@upi',
      payeeName: 'Highway Dhaba',
      amountPaise: 15000,
      note: 'T2',
    });

    expect(intent.providerId).toBe('local_upi_qr');
    expect(intent.amountFormatted).toBe('150.00');
    expect(intent.status).toBe('pending');
    expect(intent.transactionRef).toMatch(/^[A-Z0-9]+$/);
    expect(intent.qrUri).toContain('upi://pay?');

    const confirmation = provider.confirmManual(intent, 'Amit Verma', '2026-12-27T09:00:00.000Z');
    expect(confirmation.transactionRef).toBe(intent.transactionRef);
    expect(confirmation.confirmedBy).toBe('Amit Verma');
    expect(confirmation.confirmedAt).toBe('2026-12-27T09:00:00.000Z');
  });
});

describe('updateRestaurantUpiSettings (Owner-only + audit_logs)', () => {
  const restId = '00000000-0000-4000-8000-000000000999';

  beforeEach(async () => {
    await db.restaurants.clear();
    await db.audit_logs.clear();
    await db.sync_queue.clear();

    const now = new Date().toISOString();
    const rest: Restaurant = {
      id: restId,
      name: 'Test Dhaba',
      address: 'NH-8',
      phone: '9999999999',
      gstin: '',
      gst_mode: 'off',
      gst_rate_bps: 500,
      upi_id: 'old@upi',
      upi_payee_name: 'Old Name',
      device_series: 'A',
      cashier_max_discount_pct: 10,
      plan_id: 'pro',
      trial_ends_at: now,
      onboarded: true,
      created_at: now,
      updated_at: now,
    };
    await db.restaurants.add(rest);
  });

  it('rejects non-owner roles', async () => {
    await expect(
      updateRestaurantUpiSettings({
        restaurantId: restId,
        upiId: 'new@upi',
        payeeName: 'New Dhaba',
        userId: 'u2',
        userName: 'Amit',
        userRole: 'cashier',
      })
    ).rejects.toThrow(/Owner/);
  });

  it('allows owner to update valid UPI settings and writes an audit_logs entry', async () => {
    const updated = await updateRestaurantUpiSettings({
      restaurantId: restId,
      upiId: 'newdhaba@okaxis',
      payeeName: 'New Highway Dhaba',
      userId: 'u1',
      userName: 'Rajesh Sharma',
      userRole: 'owner',
    });

    expect(updated.upi_id).toBe('newdhaba@okaxis');
    expect(updated.upi_payee_name).toBe('New Highway Dhaba');

    const logs = await db.audit_logs.where('restaurant_id').equals(restId).toArray();
    expect(logs).toHaveLength(1);
    expect(logs[0].action).toBe('update_upi_settings');
    expect(logs[0].user_name).toBe('Rajesh Sharma');
    expect(logs[0].detail).toContain('old@upi');
    expect(logs[0].detail).toContain('newdhaba@okaxis');
  });
});
