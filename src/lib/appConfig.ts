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
  billingUpiId: (import.meta.env.VITE_BILLING_UPI_ID as string | undefined)?.trim() || 'sharmadhaba@upi',
  billingPayeeName: (import.meta.env.VITE_BILLING_PAYEE_NAME as string | undefined)?.trim() || 'Dhaba Dost',
} as const;
