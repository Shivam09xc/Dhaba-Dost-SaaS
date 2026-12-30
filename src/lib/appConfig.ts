import { validateUpiId } from './paymentProvider';

/**
 * Centralized public app configuration.
 * Override any value via `.env` (`VITE_*`) without editing UI pages.
 * Never store private keys or secrets here.
 */
function normalizeDigits(value: string | undefined, fallback: string): string {
  const digits = (value ?? '').replace(/\D/g, '');
  return digits || fallback;
}

export const APP_CONFIG = {
  supportPhone: normalizeDigits(
    import.meta.env.VITE_SUPPORT_PHONE as string | undefined,
    '917974292642'
  ),
  // No dummy fallback — if VITE_BILLING_UPI_ID is missing, subscription QR payment is disabled.
  billingUpiId: (import.meta.env.VITE_BILLING_UPI_ID as string | undefined)?.trim() || '',
  billingPayeeName:
    (import.meta.env.VITE_BILLING_PAYEE_NAME as string | undefined)?.trim() || 'Dhaba Dost',
  enableDodo: (import.meta.env.VITE_ENABLE_DODO as string | undefined)?.trim() === 'true',
} as const;

export type PayeeResolution =
  | { available: true; upiId: string; payeeName: string }
  | { available: false; reason: 'MISSING_BILLING_UPI' | 'MISSING_RESTAURANT_UPI' };

/**
 * Resolves the payee for **SaaS subscription** payments.
 * ALWAYS uses APP_CONFIG.billingUpiId / billingPayeeName — NEVER restaurant.upi_id.
 */
export function resolveSubscriptionPayee(
  config: { billingUpiId: string; billingPayeeName: string } = APP_CONFIG
): PayeeResolution {
  const upiId = config.billingUpiId.trim();
  if (!upiId || !validateUpiId(upiId).valid) {
    return { available: false, reason: 'MISSING_BILLING_UPI' };
  }
  return {
    available: true,
    upiId,
    payeeName: config.billingPayeeName.trim() || 'Dhaba Dost',
  };
}

/**
 * Resolves the payee for **customer food bill** QR payments.
 * ALWAYS uses the restaurant's own UPI ID — NEVER APP_CONFIG.billingUpiId.
 */
export function resolveBillPayee(restaurant?: {
  upi_id?: string | null;
  upi_payee_name?: string | null;
  name?: string | null;
} | null): PayeeResolution {
  const upiId = (restaurant?.upi_id ?? '').trim();
  if (!upiId || !validateUpiId(upiId).valid) {
    return { available: false, reason: 'MISSING_RESTAURANT_UPI' };
  }
  return {
    available: true,
    upiId,
    payeeName: (restaurant?.upi_payee_name || restaurant?.name || 'Restaurant').trim(),
  };
}
