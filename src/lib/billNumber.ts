/**
 * Returns Indian Financial Year label (Apr–Mar), e.g., 2026-12-27 -> "26-27", 2026-02-10 -> "25-26".
 */
export function getFinancialYear(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = date.getMonth(); // 0-indexed: 0 = Jan, 3 = Apr
  const startYear = month >= 3 ? year : year - 1;
  const endYear = startYear + 1;
  return `${String(startYear).slice(-2)}-${String(endYear).slice(-2)}`;
}

/**
 * Formats unique bill number per financial year and device series (e.g. A/26-27/00001).
 */
export function formatBillNumber(
  series: string,
  financialYear: string,
  sequenceNumber: number
): string {
  const cleanSeries = (series || 'A').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'A';
  const padded = String(Math.max(1, Math.floor(sequenceNumber))).padStart(5, '0');
  return `${cleanSeries}/${financialYear}/${padded}`;
}

/**
 * Today's date in YYYY-MM-DD local timezone.
 */
export function getTodayKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Deterministic SHA-256 PIN hash using Web Crypto (falls back safely if unavailable in older test envs).
 */
export async function hashPin(pin: string, salt = 'dhaba-dost-v1'): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${pin.trim()}`);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic hash for environments without subtle crypto
  let hash = 2166136261;
  for (let i = 0; i < data.length; i++) {
    hash ^= data[i];
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
