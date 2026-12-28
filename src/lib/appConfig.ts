/**
 * Centralized public app configuration.
 * Override any value via `.env` (`VITE_*`) without editing UI pages.
 * Never store private keys or secrets here.
 */
export const APP_CONFIG = {
  supportPhone: (import.meta.env.VITE_SUPPORT_PHONE as string | undefined)?.trim() || '919876543210',
  billingUpiId: (import.meta.env.VITE_BILLING_UPI_ID as string | undefined)?.trim() || 'sharmadhaba@upi',
  billingPayeeName: (import.meta.env.VITE_BILLING_PAYEE_NAME as string | undefined)?.trim() || 'Dhaba Dost',
} as const;
