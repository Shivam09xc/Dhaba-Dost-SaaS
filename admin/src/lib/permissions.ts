import type { AdminRole } from '../types';

export type NormalizedAdminRole = 'super_admin' | 'support' | 'viewer';

export type AdminActionName =
  | 'approve_payment'
  | 'reject_payment'
  | 'grant_free'
  | 'extend_trial'
  | 'change_plan'
  | 'cancel'
  | 'reactivate'
  | 'suspend'
  | 'manual_payment'
  | 'update_plan'
  | 'update_lead_status'
  | 'update_lead_notes'
  | 'update_lead_followup'
  | 'manage_admin'
  | 'invite_admin';

// Mirrors supabase/functions/admin-action/index.ts.
// UI uses this ONLY as a UX hint; the Edge Function is the source of truth.
export function normalizeAdminRole(rawRole: string | null | undefined): NormalizedAdminRole {
  if (rawRole === 'super_admin') return 'super_admin';
  if (rawRole === 'support' || rawRole === 'admin') return 'support';
  return 'viewer';
}

const SUPPORT_ALLOWED: ReadonlySet<AdminActionName> = new Set([
  'update_lead_status',
  'update_lead_notes',
  'update_lead_followup',
  'extend_trial',
  'reactivate',
  'cancel',
]);

export function canPerformAdminAction(
  role: AdminRole | string | null | undefined,
  action: AdminActionName,
): boolean {
  const normalized = normalizeAdminRole(role);
  if (normalized === 'super_admin') return true;
  if (normalized === 'support') return SUPPORT_ALLOWED.has(action);
  return false;
}
