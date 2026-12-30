import { describe, expect, it } from 'vitest';
import { resolveBillPayee, resolveSubscriptionPayee } from '../appConfig';

describe('UPI payee routing (subscription vs customer food bill)', () => {
  it('routes SaaS subscription payments ONLY to APP_CONFIG billing UPI ID', () => {
    const res = resolveSubscriptionPayee({
      billingUpiId: 'dhabadost.billing@okaxis',
      billingPayeeName: 'Dhaba Dost SaaS',
    });
    expect(res).toEqual({
      available: true,
      upiId: 'dhabadost.billing@okaxis',
      payeeName: 'Dhaba Dost SaaS',
    });
  });

  it('disables SaaS subscription QR when VITE_BILLING_UPI_ID is missing or invalid (no dummy fallback)', () => {
    expect(
      resolveSubscriptionPayee({ billingUpiId: '', billingPayeeName: 'Dhaba Dost' })
    ).toEqual({ available: false, reason: 'MISSING_BILLING_UPI' });

    expect(
      resolveSubscriptionPayee({ billingUpiId: 'invalid-upi', billingPayeeName: 'Dhaba Dost' })
    ).toEqual({ available: false, reason: 'MISSING_BILLING_UPI' });
  });

  it('routes customer food bills ONLY to the restaurant own UPI ID', () => {
    const res = resolveBillPayee({
      upi_id: 'apnadhaba@ybl',
      upi_payee_name: 'Apna Dhaba',
      name: 'Apna Highway Dhaba',
    });
    expect(res).toEqual({
      available: true,
      upiId: 'apnadhaba@ybl',
      payeeName: 'Apna Dhaba',
    });
  });

  it('disables customer bill QR when restaurant has no UPI ID (never falls back to billing UPI)', () => {
    expect(
      resolveBillPayee({ upi_id: '', name: 'New Dhaba' })
    ).toEqual({ available: false, reason: 'MISSING_RESTAURANT_UPI' });

    expect(resolveBillPayee(null)).toEqual({
      available: false,
      reason: 'MISSING_RESTAURANT_UPI',
    });
  });
});
