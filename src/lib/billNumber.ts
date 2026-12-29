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

const PBKDF2_ITERATIONS = 100_000;
const LEGACY_FIXED_SALT = 'dhaba-dost-v1';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Legacy fixed-salt SHA-256 PIN hash (kept ONLY for verifying & upgrading old hashes on login).
 */
export async function legacyHashPin(pin: string, salt = LEGACY_FIXED_SALT): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${pin.trim()}`);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', data);
    return bytesToHex(new Uint8Array(digest));
  }
  let hash = 2166136261;
  for (let i = 0; i < data.length; i++) {
    hash ^= data[i];
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function isLegacyPinHash(storedHash: string): boolean {
  return !storedHash.startsWith('pbkdf2$');
}

/**
 * Per-user salted PBKDF2-HMAC-SHA256 PIN hash.
 * Format: `pbkdf2$<iterations>$<saltHex>$<hashHex>`
 */
export async function hashPin(
  pin: string,
  saltHex?: string,
  iterations = PBKDF2_ITERATIONS
): Promise<string> {
  const cleanPin = pin.trim();
  const saltBytes = saltHex
    ? hexToBytes(saltHex)
    : (() => {
        const buf = new Uint8Array(16);
        crypto.getRandomValues(buf);
        return buf;
      })();

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(cleanPin),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: saltBytes.buffer.slice(
          saltBytes.byteOffset,
          saltBytes.byteOffset + saltBytes.byteLength
        ) as ArrayBuffer,
        iterations,
        hash: 'SHA-256',
      },
      keyMaterial,
      256
    );
    return `pbkdf2$${iterations}$${bytesToHex(saltBytes)}$${bytesToHex(new Uint8Array(bits))}`;
  }

  // Fallback for environments without Web Crypto subtle
  return legacyHashPin(cleanPin, bytesToHex(saltBytes));
}

/**
 * Verifies a plaintext PIN against either a new PBKDF2 hash or a legacy fixed-salt SHA-256 hash.
 */
export async function verifyPinHash(
  pin: string,
  storedHash: string
): Promise<{ valid: boolean; needsUpgrade: boolean }> {
  if (!storedHash) return { valid: false, needsUpgrade: false };

  if (storedHash.startsWith('pbkdf2$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 4) return { valid: false, needsUpgrade: false };
    const iterations = Number.parseInt(parts[1], 10);
    const saltHex = parts[2];
    if (!Number.isFinite(iterations) || iterations <= 0 || !saltHex) {
      return { valid: false, needsUpgrade: false };
    }
    const candidate = await hashPin(pin, saltHex, iterations);
    return { valid: timingSafeEqual(candidate, storedHash), needsUpgrade: false };
  }

  // Legacy fixed-salt SHA-256 check
  const legacyCandidate = await legacyHashPin(pin);
  if (timingSafeEqual(legacyCandidate, storedHash)) {
    return { valid: true, needsUpgrade: true };
  }
  return { valid: false, needsUpgrade: false };
}
