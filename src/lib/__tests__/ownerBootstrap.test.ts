import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockState = {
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
  rpcCalls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  rpcReturn: {
    restaurant_id: 'rest-server-new-001',
    owner_id: 'owner-server-new-001',
    plan_id: 'free',
    trial_ends_at: '2027-01-12T00:00:00.000Z',
  },
};

vi.mock('../supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    from: (table: string) => ({
      select: () => ({
        eq: (col: string, val: unknown) => {
          const chain = {
            eq: () => chain,
            maybeSingle: async () => {
              if (table === 'users' && col === 'auth_user_id') {
                return { data: mockState.existingUser, error: null };
              }
              if (table === 'restaurants' && val === 'rest-existing-002') {
                return {
                  data: {
                    id: 'rest-existing-002',
                    name: 'Restored Highway Dhaba',
                    address: 'NH-48',
                    phone: '9876543210',
                    gstin: '',
                    gst_mode: 'off',
                    gst_rate_bps: 500,
                    upi_id: 'restored@upi',
                    device_series: 'A',
                    cashier_max_discount_pct: 10,
                    plan_id: 'pro',
                    trial_ends_at: '2027-01-12T00:00:00.000Z',
                    onboarded: true,
                    created_at: '2026-12-01T00:00:00.000Z',
                    updated_at: '2026-12-01T00:00:00.000Z',
                  },
                  error: null,
                };
              }
              return { data: null, error: null };
            },
            then: (resolve: (v: { data: unknown[]; error: null }) => void) =>
              resolve({ data: [], error: null }),
          };
          return chain;
        },
      }),
    }),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      mockState.rpcCalls.push({ fn, args });
      return { data: mockState.rpcReturn, error: null };
    },
  },
}));

import { db } from '../db';
import { bootstrapOwnerRestaurant, formatUserFacingError } from '../dataLayer';

beforeEach(async () => {
  mockState.existingUser = null;
  mockState.rpcCalls = [];
  await Promise.all([db.restaurants.clear(), db.users.clear()]);
});

describe('bootstrapOwnerRestaurant', () => {
  it('new user calls create_restaurant_with_owner RPC and saves returned IDs locally with free plan', async () => {
    const res = await bootstrapOwnerRestaurant({
      authUserId: 'auth-new-1',
      dhabaName: 'Apna Highway Dhaba',
      ownerName: 'Ramesh',
      phone: '9876543210',
      address: 'Jaipur',
      pin: '4321',
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.mode).toBe('created');
      expect(res.restaurantId).toBe('rest-server-new-001');
      expect(res.ownerId).toBe('owner-server-new-001');
    }

    expect(mockState.rpcCalls).toHaveLength(1);
    expect(mockState.rpcCalls[0].fn).toBe('create_restaurant_with_owner');

    const localRest = await db.restaurants.get('rest-server-new-001');
    expect(localRest?.name).toBe('Apna Highway Dhaba');
    expect(localRest?.plan_id).toBe('free'); // Never set paid plan from client!

    const localOwner = await db.users.get('owner-server-new-001');
    expect(localOwner?.role).toBe('owner');
    expect(localOwner?.pin_hash.startsWith('pbkdf2$')).toBe(true);
  });

  it('second device / returning user skips RPC and restores existing restaurant via restoreFromCloud', async () => {
    mockState.existingUser = {
      id: 'owner-existing-002',
      restaurant_id: 'rest-existing-002',
      role: 'owner',
      name: 'Suresh',
      phone: '9988776655',
      pin_hash: 'pbkdf2$100000$aa$bb',
      active: true,
      created_at: '2026-12-01T00:00:00.000Z',
    };

    const res = await bootstrapOwnerRestaurant({
      authUserId: 'auth-existing-2',
      dhabaName: 'Ignored Name',
      ownerName: 'Suresh',
      phone: '9988776655',
      address: 'Ajmer',
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.mode).toBe('existing');
      expect(res.restaurantId).toBe('rest-existing-002');
      expect(res.ownerId).toBe('owner-existing-002');
    }

    // MUST NOT call create_restaurant_with_owner on a 2nd device!
    expect(mockState.rpcCalls).toHaveLength(0);

    const restoredRest = await db.restaurants.get('rest-existing-002');
    expect(restoredRest?.name).toBe('Restored Highway Dhaba');
  });

  it('formats error codes into readable Hindi and English messages', () => {
    expect(formatUserFacingError('DUPLICATE_UTR', 'en')).toContain('already been submitted');
    expect(formatUserFacingError('DUPLICATE_UTR', 'hi')).toContain('UTR');
    expect(formatUserFacingError('OFFLINE', 'en')).toContain('offline');
    expect(formatUserFacingError('OFFLINE', 'hi')).toContain('इंटरनेट');
    expect(formatUserFacingError('OWNER_REQUIRED', 'en')).toContain('owner');
  });
});
