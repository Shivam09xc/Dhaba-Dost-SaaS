export const IDLE_TIMEOUT_OPTIONS = [2, 5, 15, 30] as const;
export type IdleTimeoutMinutes = (typeof IDLE_TIMEOUT_OPTIONS)[number];

export interface PinLockRecord {
  pinHash: string;
  failedAttempts: number;
  lockedUntil: number | null;
}

export interface PinAttemptResult {
  ok: boolean;
  nextRecord: PinLockRecord;
  reason?: 'locked' | 'invalid';
}

export async function hashLockPin(pin: string, salt: string): Promise<string> {
  if (!pin || pin.trim().length === 0) {
    throw new Error('PIN cannot be empty');
  }
  if (!salt || salt.trim().length === 0) {
    throw new Error('Salt cannot be empty');
  }

  const encoder = new TextEncoder();
  const data = encoder.encode(`${salt}:${pin}`);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hashesEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function evaluatePinAttempt(
  record: PinLockRecord,
  candidateHash: string,
  nowMs: number,
  maxAttempts = 5,
  lockDurationMs = 60_000
): PinAttemptResult {
  if (record.lockedUntil !== null && nowMs < record.lockedUntil) {
    return {
      ok: false,
      nextRecord: record,
      reason: 'locked',
    };
  }

  const cooldownExpired = record.lockedUntil !== null && nowMs >= record.lockedUntil;
  const baseAttempts = cooldownExpired ? 0 : record.failedAttempts;

  if (hashesEqual(record.pinHash, candidateHash)) {
    return {
      ok: true,
      nextRecord: {
        ...record,
        failedAttempts: 0,
        lockedUntil: null,
      },
    };
  }

  const nextAttempts = baseAttempts + 1;
  const shouldLock = nextAttempts >= maxAttempts;

  return {
    ok: false,
    nextRecord: {
      ...record,
      failedAttempts: nextAttempts,
      lockedUntil: shouldLock ? nowMs + lockDurationMs : null,
    },
    reason: shouldLock ? 'locked' : 'invalid',
  };
}

export function shouldAutoLock(
  lastActiveMs: number,
  nowMs: number,
  idleMinutes: IdleTimeoutMinutes
): boolean {
  if (nowMs <= lastActiveMs) return false;
  return nowMs - lastActiveMs >= idleMinutes * 60_000;
}

export function isPasskeySupported(): { supported: boolean; experimental: true } {
  const supported =
    typeof globalThis !== 'undefined' &&
    typeof globalThis.PublicKeyCredential !== 'undefined';
  return {
    supported,
    experimental: true,
  };
}
