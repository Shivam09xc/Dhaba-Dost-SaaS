import { APP_CONFIG } from './appConfig';

export const CONTACT_COOLDOWN_MS = 30_000;
export const CONTACT_COOLDOWN_STORAGE_KEY = 'dd_contact_last_submit_at';

export interface ContactFormInput {
  name: string;
  phone: string;
  message: string;
  honeypot?: string;
}

export interface ContactValidationResult {
  valid: boolean;
  isSpam: boolean;
  errors: {
    name?: 'NAME_LENGTH';
    phone?: 'INVALID_PHONE';
    message?: 'MESSAGE_LENGTH';
  };
  normalized: {
    name: string;
    phone: string;
    message: string;
  };
}

export function normalizeIndianPhone(raw: string): string {
  return raw.replace(/\D/g, '');
}

export function validateContactForm(input: ContactFormInput): ContactValidationResult {
  const name = input.name.trim();
  const phone = normalizeIndianPhone(input.phone);
  const message = input.message.trim();
  const isSpam = Boolean((input.honeypot ?? '').trim());

  const errors: ContactValidationResult['errors'] = {};
  if (name.length < 2 || name.length > 80) {
    errors.name = 'NAME_LENGTH';
  }
  if (!/^[6-9]\d{9}$/.test(phone)) {
    errors.phone = 'INVALID_PHONE';
  }
  if (message.length < 5 || message.length > 1000) {
    errors.message = 'MESSAGE_LENGTH';
  }

  return {
    valid: !isSpam && Object.keys(errors).length === 0,
    isSpam,
    errors,
    normalized: { name, phone, message },
  };
}

export function getCooldownRemainingMs(
  lastSubmitAtMs: number | null | undefined,
  nowMs = Date.now(),
  cooldownMs = CONTACT_COOLDOWN_MS
): number {
  if (!lastSubmitAtMs || !Number.isFinite(lastSubmitAtMs)) return 0;
  const remaining = lastSubmitAtMs + cooldownMs - nowMs;
  return remaining > 0 ? remaining : 0;
}

export function readLastContactSubmitAt(): number | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(CONTACT_COOLDOWN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveLastContactSubmitAt(timestampMs = Date.now()): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(CONTACT_COOLDOWN_STORAGE_KEY, String(timestampMs));
  } catch {
    // ignore storage errors
  }
}

/**
 * Exact prefilled WhatsApp support link using the centralized APP_CONFIG.supportPhone.
 */
export function buildSupportWhatsAppUrl(phoneOverride?: string): string {
  const digits = (phoneOverride ?? APP_CONFIG.supportPhone).replace(/\D/g, '');
  const text =
    'Namaste Dhaba Dost Support, mujhe madad chahiye.\n' +
    'Mera naam:\n' +
    'Dhabe ka naam:\n' +
    'Problem:';
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

/**
 * Fallback WhatsApp link prefilled with the user's typed contact form values
 * when Supabase save fails or is not configured.
 */
export function buildContactFallbackWhatsAppUrl(
  input: { name: string; phone: string; message: string },
  phoneOverride?: string
): string {
  const digits = (phoneOverride ?? APP_CONFIG.supportPhone).replace(/\D/g, '');
  const text =
    'Namaste Dhaba Dost Support, mujhe madad chahiye.\n' +
    `Mera naam: ${input.name.trim()}\n` +
    `Phone: ${input.phone.trim()}\n` +
    `Problem: ${input.message.trim()}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
