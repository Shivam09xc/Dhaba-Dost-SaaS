import { describe, expect, it } from 'vitest';
import { isValidUtr, mapUtrSubmissionError, normalizeUtr } from '@/lib/manualUpi';

describe('manualUpi helpers', () => {
  it('normalizes UTR by trimming, removing spaces, and uppercasing', () => {
    expect(normalizeUtr('  abc 1234 5678  ')).toBe('ABC12345678');
  });

  it('validates alphanumeric UTR length (8 to 22 chars)', () => {
    expect(isValidUtr('436123456789')).toBe(true);
    expect(isValidUtr('UTR12345')).toBe(true);
    expect(isValidUtr('abc123456789xyz')).toBe(true);
    expect(isValidUtr('1234567')).toBe(false);
    expect(isValidUtr('bad-utr-1234')).toBe(false);
    expect(isValidUtr('')).toBe(false);
  });

  it('maps DUPLICATE_UTR to clear Hindi and English messages', () => {
    const hi = mapUtrSubmissionError('DUPLICATE_UTR: This UTR already exists', 'hi');
    const en = mapUtrSubmissionError('DUPLICATE_UTR: This UTR already exists', 'en');
    expect(hi).toContain('UTR');
    expect(hi).toContain('पहले ही');
    expect(en.toLowerCase()).toContain('already been submitted');
  });

  it('maps auth, restaurant, owner, and offline errors cleanly', () => {
    expect(mapUtrSubmissionError('AUTH_REQUIRED', 'en').toLowerCase()).toContain('sign in');
    expect(mapUtrSubmissionError('RESTAURANT_REQUIRED', 'hi')).toContain('सेटअप');
    expect(mapUtrSubmissionError('OWNER_REQUIRED', 'en').toLowerCase()).toContain('owner');
    expect(mapUtrSubmissionError('Failed to fetch', 'hi')).toContain('ऑफलाइन');
    expect(mapUtrSubmissionError('OFFLINE', 'en').toLowerCase()).toContain('retry');
  });
});
