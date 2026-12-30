import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockCalls = {
  upserts: [] as Array<{ table: string; options?: Record<string, unknown> }>,
  updates: [] as Array<{ table: string }>,
  restoreError: null as string | null,
  existingUser: null as null | {
    id: string;
    restaurant_id: string;
    role: string;
    name: string;
    phone: string;
    pin_hash: string;
    active: boolean;
    created_at: string;
  },
};

vi.mock('../supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    from: (table: string) => ({
      select: () => ({
        eq: () => {
          const chain = {
            eq: () => chain,
            maybeSingle: async () => {
              if (table === 'users') {
                return { data: mockCalls.existingUser, error: null };
              }
              if (mockCalls.restoreError) {
                return { data: null, error: { message: mockCalls.restoreError } };
              }
              return { data: null, error: null };
            },
            then: (resolve: (v: { data: unknown[]; error: { message: string } | null }) => void) =>
              resolve({
                data: [],
                error: mockCalls.restoreError ? { message: mockCalls.restoreError } : null,
              }),
          };
          return chain;
        },
      }),
      upsert: async (_row: Record<string, unknown>, options?: Record<string, unknown>) => {
        mockCalls.upserts.push({ table, options });
        return { error: null };
      },
      update: () => ({
        eq: () => ({
          eq: async () => {
            mockCalls.updates.push({ table });
            return { error: null };
          },
        }),
      }),
    }),
  },
}));

import { db } from '../db';
import {
  bootstrapOwnerRestaurant,
  flushSyncQueue,
  setOwnerPin,
} from '../dataLayer';
import { isInsertOnlySyncTable } from '../syncMapper';

beforeEach(async () => {
  mockCalls.upserts = [];
  mockCalls.updates = [];
  mockCalls.restoreError = null;
  mockCalls.existingUser = null;
  await Promise.all([db.sync_queue.clear(), db.users.clear(), db.restaurants.clear()]);
});

describe('insert-only sync retries (ignoreDuplicates)', () => {
  it('marks bills, payments, audit_logs, and khata_entries as insert-only', () => {
    expect(isInsertOnlySyncTable('bills')).toBe(true);
    expect(isInsertOnlySyncTable('payments')).toBe(true);
    expect(isInsertOnlySyncTable('audit_logs')).toBe(true);
    expect(isInsertOnlySyncTable('khata_entries')).toBe(true);
    expect(isInsertOnlySyncTable('orders')).toBe(false);
    expect(isInsertOnlySyncTable('menu_items')).toBe(false);
    expect(isInsertOnlySyncTable('dining_tables')).toBe(false);
  });

  it('uses ignoreDuplicates=true for insert-only tables and explicit update for bill cancellation', async () => {
    const restId = 'rest-rls-sync';
    const now = new Date().toISOString();
    await db.sync_queue.bulkAdd([
      {
        id: 'q-bill-ins',
        restaurant_id: restId,
        table: 'bills',
        operation: 'insert',
        record_id: 'b-1',
        payload: { id: 'b-1', restaurant_id: restId, bill_no: 'A/26-27/00001' },
        status: 'pending',
        attempts: 0,
        created_at: now,
      },
      {
        id: 'q-pay-ins',
        restaurant_id: restId,
        table: 'payments',
        operation: 'upsert',
        record_id: 'p-1',
        payload: { id: 'p-1', restaurant_id: restId, bill_id: 'b-1', mode: 'cash', amount_paise: 10000 },
        status: 'pending',
        attempts: 0,
        created_at: now,
      },
      {
        id: 'q-audit-ins',
        restaurant_id: restId,
        table: 'audit_logs',
        operation: 'insert',
        record_id: 'a-1',
        payload: { id: 'a-1', restaurant_id: restId, action: 'cancel_bill' },
        status: 'pending',
        attempts: 0,
        created_at: now,
      },
      {
        id: 'q-khata-ins',
        restaurant_id: restId,
        table: 'khata_entries',
        operation: 'upsert',
        record_id: 'k-1',
        payload: { id: 'k-1', restaurant_id: restId, type: 'debit', amount_paise: 5000 },
        status: 'pending',
        attempts: 0,
        created_at: now,
      },
      {
        id: 'q-bill-cancel',
        restaurant_id: restId,
        table: 'bills',
        operation: 'update',
        record_id: 'b-1',
        payload: { id: 'b-1', restaurant_id: restId, status: 'cancelled', cancel_reason: 'Mistake' },
        status: 'pending',
        attempts: 0,
        created_at: now,
      },
    ]);

    const synced = await flushSyncQueue(restId);
    expect(synced).toBe(5);

    // Every insert-only upsert MUST pass ignoreDuplicates: true
    for (const tbl of ['bills', 'payments', 'audit_logs', 'khata_entries']) {
      const call = mockCalls.upserts.find((u) => u.table === tbl);
      expect(call, `Expected upsert for ${tbl}`).toBeDefined();
      expect(call?.options).toEqual({ onConflict: 'id', ignoreDuplicates: true });
    }

    // Bill cancellation MUST stay an explicit update
    expect(mockCalls.updates.some((u) => u.table === 'bills')).toBe(true);
  });
});

describe('restoreFromCloud failure guard & setOwnerPin', () => {
  it('returns RESTORE_FAILED instead of ok=true when restoreFromCloud fails', async () => {
    mockCalls.existingUser = {
      id: 'owner-2',
      restaurant_id: 'rest-2',
      role: 'owner',
      name: 'Existing Owner',
      phone: '9876543210',
      pin_hash: 'pbkdf2$100000$aa$bb',
      active: true,
      created_at: '2026-12-01T00:00:00.000Z',
    };
    mockCalls.restoreError = 'Network timeout';

    const res = await bootstrapOwnerRestaurant({
      authUserId: 'auth-existing-2',
      dhabaName: 'Test',
      ownerName: 'Existing Owner',
      phone: '9876543210',
      address: 'Jaipur',
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('RESTORE_FAILED');
      expect(res.error).toContain('Network timeout');
    }
  });

  it('setOwnerPin validates 4 digits, stores PBKDF2 hash, resets lockout, and queues sync', async () => {
    const restId = 'rest-pin-1';
    const userId = 'owner-pin-1';
    await db.users.add({
      id: userId,
      restaurant_id: restId,
      name: 'Owner',
      phone: '9876543210',
      role: 'owner',
      pin_hash: 'old-random-hash',
      active: true,
      failed_attempts: 5,
      locked_until: new Date(Date.now() + 60_000).toISOString(),
      created_at: new Date().toISOString(),
    });

    const bad = await setOwnerPin({ restaurantId: restId, userId, newPin: '12a4' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.code).toBe('INVALID_PIN');

    const ok = await setOwnerPin({ restaurantId: restId, userId, newPin: '2468' });
    expect(ok.ok).toBe(true);

    const saved = await db.users.get(userId);
    expect(saved?.pin_hash.startsWith('pbkdf2$')).toBe(true);
    expect(saved?.pin_hash).not.toContain('2468');
    expect(saved?.failed_attempts).toBe(0);
    expect(saved?.locked_until).toBeNull();

    const q = await db.sync_queue.where('restaurant_id').equals(restId).toArray();
    expect(q).toHaveLength(1);
    expect(q[0].table).toBe('users');
    expect(q[0].operation).toBe('update');
  });
});
