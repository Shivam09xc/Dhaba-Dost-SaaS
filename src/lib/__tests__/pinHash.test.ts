import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  hashPin,
  isLegacyPinHash,
  legacyHashPin,
  verifyPinHash,
} from '../billNumber';
import { db } from '../db';
import { verifyStaffPin } from '../dataLayer';

beforeEach(async () => {
  await Promise.all([db.users.clear(), db.sync_queue.clear()]);
});

describe('PBKDF2 per-user salted PIN hashing', () => {
  it('generates unique salted PBKDF2 hashes for identical PINs', async () => {
    const h1 = await hashPin('1234');
    const h2 = await hashPin('1234');

    expect(h1.startsWith('pbkdf2$')).toBe(true);
    expect(h2.startsWith('pbkdf2$')).toBe(true);
    expect(h1).not.toBe(h2);
    expect(isLegacyPinHash(h1)).toBe(false);

    expect(await verifyPinHash('1234', h1)).toEqual({ valid: true, needsUpgrade: false });
    expect(await verifyPinHash('1234', h2)).toEqual({ valid: true, needsUpgrade: false });
    expect(await verifyPinHash('9999', h1)).toEqual({ valid: false, needsUpgrade: false });
  });

  it('recognizes legacy fixed-salt SHA-256 hashes and flags them for upgrade', async () => {
    const oldHash = await legacyHashPin('4321');
    expect(isLegacyPinHash(oldHash)).toBe(true);
    expect(await verifyPinHash('4321', oldHash)).toEqual({ valid: true, needsUpgrade: true });
    expect(await verifyPinHash('0000', oldHash)).toEqual({ valid: false, needsUpgrade: false });
  });

  it('upgrades legacy staff PIN hash automatically on successful login and queues sync', async () => {
    const staffId = 'staff-legacy-1';
    const restId = 'rest-legacy-1';
    const oldHash = await legacyHashPin('5678');

    await db.users.add({
      id: staffId,
      restaurant_id: restId,
      name: 'Legacy Owner',
      phone: '9876543210',
      role: 'owner',
      pin_hash: oldHash,
      active: true,
      failed_attempts: 0,
      locked_until: null,
      created_at: new Date().toISOString(),
    });

    const wrong = await verifyStaffPin(staffId, '1111');
    expect(wrong.ok).toBe(false);
    expect((await db.users.get(staffId))?.pin_hash).toBe(oldHash);

    const ok = await verifyStaffPin(staffId, '5678');
    expect(ok.ok).toBe(true);

    const updated = await db.users.get(staffId);
    expect(updated?.pin_hash.startsWith('pbkdf2$')).toBe(true);
    expect(updated?.pin_hash).not.toBe(oldHash);
    expect(updated?.failed_attempts).toBe(0);

    const syncItems = await db.sync_queue.where('restaurant_id').equals(restId).toArray();
    expect(syncItems).toHaveLength(1);
    expect(syncItems[0].table).toBe('users');
    expect(syncItems[0].record_id).toBe(staffId);
  });
});
