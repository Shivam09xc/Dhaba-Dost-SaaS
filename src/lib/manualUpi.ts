import type { Language } from '@/types/domain';

export interface SaasPaymentRecord {
  id: string;
  restaurant_id: string;
  plan_id: string;
  billing_cycle: 'monthly' | 'yearly';
  amount_paise: number;
  currency: string;
  status: 'created' | 'captured' | 'failed' | 'refunded';
  verification_state:
    | 'pending'
    | 'verification_pending'
    | 'provisional'
    | 'confirmed'
    | 'approved'
    | 'manual_review'
    | 'rejected'
    | 'revoked';
  utr: string | null;
  reference_note: string | null;
  created_at: string;
}

export function normalizeUtr(raw: string): string {
  return raw.trim().replace(/\s+/g, '').toUpperCase();
}

export function isValidUtr(raw: string): boolean {
  return /^[A-Z0-9]{8,22}$/.test(normalizeUtr(raw));
}

export function mapUtrSubmissionError(message: string, lang: Language): string {
  const m = message.toUpperCase();
  if (m.includes('DUPLICATE_UTR') || m.includes('23505') || m.includes('ALREADY BEEN SUBMITTED')) {
    return lang === 'hi'
      ? 'यह UTR नंबर पहले ही सबमिट हो चुका है। कृपया सही/नया UTR जांचें।'
      : 'This UTR number has already been submitted. Please check your transaction reference.';
  }
  if (m.includes('AUTH_REQUIRED')) {
    return lang === 'hi'
      ? 'पेमेंट सबमिट करने से पहले मालिक (Owner) अकाउंट से लॉगिन करें।'
      : 'Please sign in with your Owner account before submitting payment.';
  }
  if (m.includes('RESTAURANT_REQUIRED')) {
    return lang === 'hi'
      ? 'पहले अपना ढाबा सेटअप पूरा करें, फिर पेमेंट सबमिट करें।'
      : 'Please complete your restaurant setup before submitting payment.';
  }
  if (m.includes('OWNER_REQUIRED')) {
    return lang === 'hi'
      ? 'केवल ढाबा मालिक (Owner) ही प्लान पेमेंट सबमिट कर सकते हैं।'
      : 'Only the restaurant Owner can submit subscription payments.';
  }
  if (m.includes('INVALID_UTR')) {
    return lang === 'hi'
      ? 'सही 8 से 22 अक्षरों/अंकों का UTR / रेफरेंस नंबर डालें।'
      : 'Enter a valid alphanumeric UTR / reference number (8–22 characters).';
  }
  if (m.includes('OFFLINE') || m.includes('NETWORK') || m.includes('FAILED TO FETCH')) {
    return lang === 'hi'
      ? 'आप अभी ऑफलाइन हैं। इंटरनेट चालू करके दोबारा कोशिश करें — डेटा सेव नहीं हुआ है।'
      : 'You are offline or unreachable. Reconnect and retry — your payment was not saved yet.';
  }
  return message;
}
