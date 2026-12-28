/**
 * PaymentProvider abstraction for Dhaba Dost.
 * Keeps on-device UPI QR manual confirmation cleanly decoupled so an
 * automated payment gateway with webhooks (e.g. Razorpay/PhonePe) can be
 * plugged in later without rewriting checkout screens.
 */

export interface CreatePaymentIntentRequest {
  upiId: string;
  payeeName: string;
  /** Exact payable amount in integer paise (100 paise = ₹1). */
  amountPaise: number;
  note?: string;
  /** Optional explicit alphanumeric ref (auto-generated if omitted). */
  transactionRef?: string;
}

export interface PaymentIntent {
  providerId: string;
  transactionRef: string;
  upiId: string;
  payeeName: string;
  amountPaise: number;
  amountFormatted: string; // e.g. "200.00"
  qrUri: string;
  note: string;
  createdAt: string;
  status: 'pending' | 'confirmed' | 'cancelled';
}

export interface PaymentConfirmation {
  transactionRef: string;
  confirmedBy: string;
  confirmedAt: string;
  providerId: string;
}

export interface PaymentProvider {
  readonly id: string;
  readonly supportsAutoVerification: boolean;
  createIntent(req: CreatePaymentIntentRequest): PaymentIntent;
  confirmManual(intent: PaymentIntent, confirmedBy: string, nowIso?: string): PaymentConfirmation;
}

const UPI_ID_REGEX = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z0-9.-]{2,64}$/;

export function validateUpiId(upiId: string): { valid: boolean; error?: string } {
  const trimmed = upiId.trim();
  if (!trimmed) {
    return { valid: false, error: 'UPI ID is required' };
  }
  if (/\s/.test(trimmed)) {
    return { valid: false, error: 'UPI ID cannot contain spaces' };
  }
  if (!UPI_ID_REGEX.test(trimmed)) {
    return { valid: false, error: 'Enter a valid UPI ID (e.g. sharmadhaba@upi)' };
  }
  return { valid: true };
}

export function validatePayeeName(name: string): { valid: boolean; error?: string } {
  const trimmed = name.trim();
  if (!trimmed) {
    return { valid: false, error: 'Payee / shop name is required' };
  }
  if (trimmed.length < 2) {
    return { valid: false, error: 'Payee name must be at least 2 characters' };
  }
  if (trimmed.length > 60) {
    return { valid: false, error: 'Payee name must be 60 characters or fewer' };
  }
  return { valid: true };
}

/**
 * Pure integer-paise to decimal rupee string (e.g. 19950 -> "199.50").
 * Never uses floating point division.
 */
export function formatPaiseToRupeeDecimal(amountPaise: number): string {
  if (!Number.isInteger(amountPaise) || amountPaise < 0) {
    throw new Error('amountPaise must be a non-negative integer');
  }
  const rupees = Math.floor(amountPaise / 100);
  const paise = amountPaise % 100;
  return `${rupees}.${String(paise).padStart(2, '0')}`;
}

/**
 * Generates a unique alphanumeric transaction reference (tr) for each UPI attempt.
 * Output contains only A-Z and 0-9, max length 32 chars.
 */
export function generatePaymentRef(prefix = 'DD'): string {
  const cleanPrefix = (prefix.toUpperCase().replace(/[^A-Z0-9]/g, '') || 'DD').slice(0, 6);
  const ts = Date.now().toString(36).toUpperCase();
  const randBytes =
    typeof crypto !== 'undefined' && crypto.getRandomValues
      ? crypto.getRandomValues(new Uint32Array(1))[0].toString(36).toUpperCase()
      : Math.floor(Math.random() * 0xffffffff)
          .toString(36)
          .toUpperCase();
  return `${cleanPrefix}${ts}${randBytes}`.replace(/[^A-Z0-9]/g, '').slice(0, 32);
}

/**
 * Builds a standards-compliant `upi://pay` URI from integer paise.
 */
export function buildUpiPaymentLink(req: CreatePaymentIntentRequest): string {
  const upiCheck = validateUpiId(req.upiId);
  if (!upiCheck.valid) throw new Error(upiCheck.error);

  const nameCheck = validatePayeeName(req.payeeName);
  if (!nameCheck.valid) throw new Error(nameCheck.error);

  if (!Number.isInteger(req.amountPaise) || req.amountPaise <= 0) {
    throw new Error('Payable amount must be a positive integer in paise');
  }

  const ref = (req.transactionRef ?? generatePaymentRef())
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 32);

  if (!ref) {
    throw new Error('Transaction reference must be alphanumeric');
  }

  const params = new URLSearchParams({
    pa: req.upiId.trim(),
    pn: req.payeeName.trim(),
    am: formatPaiseToRupeeDecimal(req.amountPaise),
    cu: 'INR',
    tr: ref,
  });

  const cleanNote = (req.note ?? '').trim().slice(0, 60);
  if (cleanNote) {
    params.set('tn', cleanNote);
  }

  return `upi://pay?${params.toString()}`;
}

export class LocalUpiQrProvider implements PaymentProvider {
  readonly id = 'local_upi_qr';
  readonly supportsAutoVerification = false;

  createIntent(req: CreatePaymentIntentRequest): PaymentIntent {
    const transactionRef = (req.transactionRef ?? generatePaymentRef('DD'))
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 32);

    const qrUri = buildUpiPaymentLink({
      ...req,
      transactionRef,
    });

    return {
      providerId: this.id,
      transactionRef,
      upiId: req.upiId.trim(),
      payeeName: req.payeeName.trim(),
      amountPaise: req.amountPaise,
      amountFormatted: formatPaiseToRupeeDecimal(req.amountPaise),
      qrUri,
      note: (req.note ?? '').trim().slice(0, 60),
      createdAt: new Date().toISOString(),
      status: 'pending',
    };
  }

  confirmManual(
    intent: PaymentIntent,
    confirmedBy: string,
    nowIso: string = new Date().toISOString()
  ): PaymentConfirmation {
    if (!confirmedBy.trim()) {
      throw new Error('Confirmer name is required');
    }
    return {
      transactionRef: intent.transactionRef,
      confirmedBy: confirmedBy.trim(),
      confirmedAt: nowIso,
      providerId: this.id,
    };
  }
}

export const localUpiQrProvider: PaymentProvider = new LocalUpiQrProvider();
