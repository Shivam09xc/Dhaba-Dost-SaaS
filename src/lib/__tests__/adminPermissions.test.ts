import { describe, expect, it } from 'vitest';
import {
  canPerformAdminAction,
  normalizeAdminRole,
  type AdminActionName,
} from '../../../admin/src/lib/permissions';

describe('admin role permissions matrix', () => {
  it('normalizes legacy admin role to support and unknown roles to viewer', () => {
    expect(normalizeAdminRole('super_admin')).toBe('super_admin');
    expect(normalizeAdminRole('support')).toBe('support');
    expect(normalizeAdminRole('admin')).toBe('support');
    expect(normalizeAdminRole('viewer')).toBe('viewer');
    expect(normalizeAdminRole(null)).toBe('viewer');
    expect(normalizeAdminRole('unknown')).toBe('viewer');
  });

  it('denies every mutating action to viewer (read-only)', () => {
    const actions: AdminActionName[] = [
      'approve_payment',
      'reject_payment',
      'grant_free',
      'extend_trial',
      'change_plan',
      'cancel',
      'reactivate',
      'suspend',
      'manual_payment',
      'update_plan',
      'update_lead_status',
      'update_lead_notes',
      'update_lead_followup',
      'manage_admin',
      'invite_admin',
    ];
    for (const action of actions) {
      expect(canPerformAdminAction('viewer', action)).toBe(false);
    }
  });

  it('allows only limited lead/trial/reactivate/cancel actions to support', () => {
    expect(canPerformAdminAction('support', 'update_lead_status')).toBe(true);
    expect(canPerformAdminAction('support', 'update_lead_notes')).toBe(true);
    expect(canPerformAdminAction('support', 'update_lead_followup')).toBe(true);
    expect(canPerformAdminAction('support', 'extend_trial')).toBe(true);
    expect(canPerformAdminAction('support', 'reactivate')).toBe(true);
    expect(canPerformAdminAction('support', 'cancel')).toBe(true);

    // Restricted actions MUST be blocked for support
    expect(canPerformAdminAction('support', 'approve_payment')).toBe(false);
    expect(canPerformAdminAction('support', 'reject_payment')).toBe(false);
    expect(canPerformAdminAction('support', 'grant_free')).toBe(false);
    expect(canPerformAdminAction('support', 'change_plan')).toBe(false);
    expect(canPerformAdminAction('support', 'suspend')).toBe(false);
    expect(canPerformAdminAction('support', 'manual_payment')).toBe(false);
    expect(canPerformAdminAction('support', 'update_plan')).toBe(false);
    expect(canPerformAdminAction('support', 'manage_admin')).toBe(false);
    expect(canPerformAdminAction('support', 'invite_admin')).toBe(false);
  });

  it('allows legacy admin the same limited set as support', () => {
    expect(canPerformAdminAction('admin', 'extend_trial')).toBe(true);
    expect(canPerformAdminAction('admin', 'approve_payment')).toBe(false);
    expect(canPerformAdminAction('admin', 'manage_admin')).toBe(false);
  });

  it('allows every action to super_admin', () => {
    expect(canPerformAdminAction('super_admin', 'approve_payment')).toBe(true);
    expect(canPerformAdminAction('super_admin', 'reject_payment')).toBe(true);
    expect(canPerformAdminAction('super_admin', 'grant_free')).toBe(true);
    expect(canPerformAdminAction('super_admin', 'update_plan')).toBe(true);
    expect(canPerformAdminAction('super_admin', 'manage_admin')).toBe(true);
    expect(canPerformAdminAction('super_admin', 'invite_admin')).toBe(true);
  });
});
