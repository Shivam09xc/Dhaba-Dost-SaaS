import { describe, expect, it } from 'vitest';
import {
  buildContactFallbackWhatsAppUrl,
  buildSupportWhatsAppUrl,
  CONTACT_COOLDOWN_MS,
  getCooldownRemainingMs,
  validateContactForm,
} from '../contact';

describe('contact helpers', () => {
  it('validates name (2-80 chars), Indian mobile (10 digits, 6-9), and message (5-1000 chars)', () => {
    const valid = validateContactForm({
      name: 'Ramesh Sharma',
      phone: '9876543210',
      message: 'Need help with GST settings.',
    });
    expect(valid.valid).toBe(true);
    expect(valid.isSpam).toBe(false);
    expect(valid.errors).toEqual({});

    const bad = validateContactForm({
      name: 'A',
      phone: '1234567890',
      message: 'Hi',
    });
    expect(bad.valid).toBe(false);
    expect(bad.errors.name).toBe('NAME_LENGTH');
    expect(bad.errors.phone).toBe('INVALID_PHONE');
    expect(bad.errors.message).toBe('MESSAGE_LENGTH');

    const tooShortPhone = validateContactForm({
      name: 'Ramesh',
      phone: '98765',
      message: 'Valid message here',
    });
    expect(tooShortPhone.errors.phone).toBe('INVALID_PHONE');

    const startsWithFive = validateContactForm({
      name: 'Ramesh',
      phone: '5876543210',
      message: 'Valid message here',
    });
    expect(startsWithFive.errors.phone).toBe('INVALID_PHONE');
  });

  it('flags honeypot submissions as spam', () => {
    const spam = validateContactForm({
      name: 'Bot Name',
      phone: '9876543210',
      message: 'Buy spam links now',
      honeypot: 'http://spam.example',
    });
    expect(spam.isSpam).toBe(true);
    expect(spam.valid).toBe(false);
  });

  it('enforces submit cooldown accurately', () => {
    const now = 1_000_000;
    expect(getCooldownRemainingMs(null, now)).toBe(0);
    expect(getCooldownRemainingMs(now - 5_000, now)).toBe(CONTACT_COOLDOWN_MS - 5_000);
    expect(getCooldownRemainingMs(now - CONTACT_COOLDOWN_MS, now)).toBe(0);
  });

  it('builds the exact URL-encoded WhatsApp support link', () => {
    const url = buildSupportWhatsAppUrl('917974292642');
    expect(url.startsWith('https://wa.me/917974292642?text=')).toBe(true);
    const decoded = decodeURIComponent(url.split('?text=')[1]);
    expect(decoded).toBe(
      'Namaste Dhaba Dost Support, mujhe madad chahiye.\nMera naam:\nDhabe ka naam:\nProblem:'
    );
  });

  it('builds fallback WhatsApp link prefilled with typed name, phone, and message', () => {
    const url = buildContactFallbackWhatsAppUrl(
      {
        name: 'Suresh Verma',
        phone: '9829001122',
        message: 'KOT sound band hai',
      },
      '917974292642'
    );
    expect(url.startsWith('https://wa.me/917974292642?text=')).toBe(true);
    const decoded = decodeURIComponent(url.split('?text=')[1]);
    expect(decoded).toContain('Mera naam: Suresh Verma');
    expect(decoded).toContain('Phone: 9829001122');
    expect(decoded).toContain('Problem: KOT sound band hai');
  });
});
