import type { GstMode } from '@/types/domain';

export interface BillCalcLine {
  qty: number;
  unitPricePaise: number;
}

export interface BillCalcInput {
  lines: BillCalcLine[];
  discountPaise?: number;
  gstMode: GstMode;
  /** Basis points: 500 = 5%, 1800 = 18%, 0 = 0% */
  gstRateBps: number;
  roundToNearestRupee?: boolean;
}

export interface BillCalcResult {
  subtotalPaise: number;
  discountPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  totalTaxPaise: number;
  roundOffPaise: number;
  totalPaise: number;
}

/**
 * Single source of truth for all Dhaba Dost billing math.
 * All monetary values are integer paise (100 paise = ₹1).
 * Never uses floating point for money storage.
 */
export function calculateBillTotals(input: BillCalcInput): BillCalcResult {
  const subtotalPaise = input.lines.reduce((sum, line) => {
    const qty = Math.max(0, Math.round(line.qty));
    const unit = Math.max(0, Math.round(line.unitPricePaise));
    return sum + qty * unit;
  }, 0);

  const rawDiscount = Math.max(0, Math.round(input.discountPaise ?? 0));
  const discountPaise = Math.min(rawDiscount, subtotalPaise);
  const netAfterDiscount = subtotalPaise - discountPaise;
  const rateBps = Math.max(0, Math.round(input.gstRateBps));

  let taxablePaise = netAfterDiscount;
  let totalTaxPaise = 0;
  let preRoundTotalPaise = netAfterDiscount;

  if (input.gstMode === 'exclusive' && rateBps > 0) {
    totalTaxPaise = Math.round((netAfterDiscount * rateBps) / 10000);
    taxablePaise = netAfterDiscount;
    preRoundTotalPaise = netAfterDiscount + totalTaxPaise;
  } else if (input.gstMode === 'inclusive' && rateBps > 0) {
    taxablePaise = Math.round((netAfterDiscount * 10000) / (10000 + rateBps));
    totalTaxPaise = netAfterDiscount - taxablePaise;
    preRoundTotalPaise = netAfterDiscount;
  }

  // Split tax evenly into CGST + SGST; assign odd 1 paisa remainder to CGST
  const sgstPaise = Math.floor(totalTaxPaise / 2);
  const cgstPaise = totalTaxPaise - sgstPaise;

  const shouldRound = input.roundToNearestRupee ?? true;
  let totalPaise = preRoundTotalPaise;
  let roundOffPaise = 0;

  if (shouldRound) {
    totalPaise = Math.round(preRoundTotalPaise / 100) * 100;
    roundOffPaise = totalPaise - preRoundTotalPaise;
  }

  return {
    subtotalPaise,
    discountPaise,
    taxablePaise,
    cgstPaise,
    sgstPaise,
    totalTaxPaise,
    roundOffPaise,
    totalPaise,
  };
}

/**
 * Format integer paise into Indian rupee string (e.g., 12550 -> "₹125.50", 12500 -> "₹125").
 */
export function formatRupees(paise: number, showDecimalsWhenZero = false): string {
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const rupees = Math.floor(abs / 100);
  const rem = abs % 100;
  const formattedRupees = rupees.toLocaleString('en-IN');

  if (rem === 0 && !showDecimalsWhenZero) {
    return `${negative ? '-' : ''}₹${formattedRupees}`;
  }
  return `${negative ? '-' : ''}₹${formattedRupees}.${String(rem).padStart(2, '0')}`;
}

/**
 * Parse a rupee input string (e.g. "120.5") safely into integer paise.
 */
export function parseRupeesToPaise(input: string): number {
  const cleaned = input.replace(/[^\d.]/g, '');
  if (!cleaned) return 0;
  const num = Number.parseFloat(cleaned);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100);
}

/**
 * Compute discount paise from a percentage (e.g. 10% of subtotal).
 */
export function discountFromPercent(subtotalPaise: number, percent: number): number {
  const clamped = Math.max(0, Math.min(100, percent));
  return Math.round((subtotalPaise * clamped) / 100);
}

/**
 * Build standard Indian UPI payment URI for QR generation.
 */
export function buildUpiUri(params: {
  upiId: string;
  payeeName: string;
  amountPaise: number;
  note: string;
}): string {
  const amount = (Math.max(0, params.amountPaise) / 100).toFixed(2);
  const query = new URLSearchParams({
    pa: params.upiId.trim(),
    pn: params.payeeName.trim(),
    am: amount,
    cu: 'INR',
    tn: params.note.trim().slice(0, 60),
  });
  return `upi://pay?${query.toString()}`;
}

/**
 * Build WhatsApp share link with formatted Hindi/English receipt text.
 */
export function buildWhatsAppBillUrl(params: {
  phone?: string;
  restaurantName: string;
  billNo: string;
  totalPaise: number;
  itemsSummary: string;
}): string {
  const text = [
    `*${params.restaurantName}*`,
    `Bill No: ${params.billNo}`,
    params.itemsSummary,
    `*Total: ${formatRupees(params.totalPaise)}*`,
    `Dhanyavaad! Fir aaiyega 🙏`,
  ]
    .filter(Boolean)
    .join('\n');

  const cleanPhone = (params.phone ?? '').replace(/\D/g, '');
  const prefix = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
  const base = prefix ? `https://wa.me/${prefix}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(text)}`;
}
