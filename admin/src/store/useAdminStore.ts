import { create } from 'zustand';
import type {
  AdminRole,
  AdminUser,
  AuditEntry,
  CustomerEvent,
  CustomerRecord,
  FreeGrant,
  LeadRecord,
  LeadSource,
  LeadStatus,
  PaymentMethod,
  PaymentRecord,
  PaymentStatus,
  PaymentVerificationState,
  PendingInvite,
  Plan,
  PlanCode,
  SubscriptionStatus,
} from '../types';
import { adminSupabase } from '../lib/supabase';
import { normalizeAdminRole } from '../lib/permissions';

export interface AdminActionResult {
  ok: boolean;
  error?: string;
  alreadyProcessed?: boolean;
  mode?: 'assigned_existing' | 'pending_invite';
}

function asPlanCode(value: unknown): PlanCode {
  if (value === 'basic' || value === 'pro' || value === 'hotel') return value;
  return 'free';
}

function asSubStatus(value: unknown, hasActiveGrant: boolean): SubscriptionStatus {
  if (hasActiveGrant) return 'free_grant';
  if (
    value === 'active' ||
    value === 'trial' ||
    value === 'past_due' ||
    value === 'cancelled' ||
    value === 'suspended' ||
    value === 'read_only'
  ) {
    return value;
  }
  return 'trial';
}

function asPaymentStatus(value: unknown, verificationState: unknown): PaymentStatus {
  if (verificationState === 'verification_pending' || verificationState === 'pending') {
    return 'pending';
  }
  if (verificationState === 'rejected' || value === 'failed') return 'failed';
  if (value === 'refunded' || verificationState === 'revoked') return 'refunded';
  if (value === 'captured' || verificationState === 'approved' || verificationState === 'confirmed') {
    return 'verified';
  }
  return 'pending';
}

function asPaymentMethod(value: unknown): PaymentMethod {
  return value === 'razorpay' ? 'razorpay' : 'manual_upi';
}

function asLeadSource(value: unknown): LeadSource {
  if (value === 'email_otp' || value === 'pricing') return value;
  return 'google';
}

function asLeadStatus(value: unknown): LeadStatus {
  if (
    value === 'viewed_plans' ||
    value === 'payment_pending' ||
    value === 'paid' ||
    value === 'expired'
  ) {
    return value;
  }
  return 'signed_up';
}

function asAuditTargetType(value: unknown): AuditEntry['targetType'] {
  if (value === 'plan') return 'plan';
  if (value === 'saas_payment' || value === 'payment') return 'payment';
  if (value === 'admin') return 'admin';
  if (value === 'lead') return 'lead';
  return 'customer';
}

function computeDaysBetween(startIso: string, endIso: string): number {
  const diff = new Date(endIso).getTime() - new Date(startIso).getTime();
  return Math.max(1, Math.ceil(diff / 86_400_000));
}

async function invokeAdminAction(
  body: Record<string, unknown>,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
  if (!adminSupabase) {
    return { ok: false, error: 'Supabase client is not configured.' };
  }
  const { data, error } = await adminSupabase.functions.invoke('admin-action', {
    body,
  });

  if (error) {
    // Try extracting JSON error body from FunctionsHttpError
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      try {
        const parsed = (await ctx.json()) as { error?: string };
        if (parsed?.error) {
          return { ok: false, error: parsed.error };
        }
      } catch {
        // fallback below
      }
    }
    return { ok: false, error: error.message || 'Admin action failed.' };
  }

  const payload = (data ?? {}) as Record<string, unknown>;
  if (payload.error && typeof payload.error === 'string') {
    return { ok: false, error: payload.error };
  }
  return { ok: true, data: payload };
}

interface AdminState {
  currentAdminId: string;
  currentAdmin: AdminUser | null;
  plans: Plan[];
  customers: CustomerRecord[];
  leads: LeadRecord[];
  payments: PaymentRecord[];
  auditLogs: AuditEntry[];
  admins: AdminUser[];
  pendingInvites: PendingInvite[];
  loading: boolean;
  mutating: boolean;
  error: string | null;
  lastLoadedAt: string | null;

  setCurrentAdminProfile: (admin: AdminUser | null) => void;
  setCurrentAdmin: (adminId: string) => void;
  clearError: () => void;
  reset: () => void;

  fetchAllData: () => Promise<void>;

  updateLeadStatus: (
    leadId: string,
    status: LeadStatus,
    reason?: string,
  ) => Promise<AdminActionResult>;
  updateLeadNotes: (leadId: string, notes: string) => Promise<AdminActionResult>;
  updateLeadFollowUp: (
    leadId: string,
    followUpDate: string,
  ) => Promise<AdminActionResult>;

  grantFreeMembership: (
    customerId: string,
    planCode: PlanCode,
    endsAtIso: string,
    reason: string,
  ) => Promise<AdminActionResult>;
  extendTrial: (
    customerId: string,
    extraDays: number,
    reason: string,
  ) => Promise<AdminActionResult>;
  changePlan: (
    customerId: string,
    newPlanCode: PlanCode,
    reason: string,
  ) => Promise<AdminActionResult>;
  cancelSubscription: (
    customerId: string,
    immediate: boolean,
    reason: string,
  ) => Promise<AdminActionResult>;
  reactivateCustomer: (
    customerId: string,
    reason: string,
  ) => Promise<AdminActionResult>;
  suspendCustomer: (
    customerId: string,
    reason: string,
  ) => Promise<AdminActionResult>;
  recordManualUpiPayment: (
    customerId: string,
    planCode: PlanCode,
    amountPaise: number,
    reference: string,
    note: string,
    status: PaymentStatus,
    reason: string,
  ) => Promise<AdminActionResult>;

  approvePendingPayment: (
    paymentId: string,
    reason: string,
  ) => Promise<AdminActionResult>;
  rejectPendingPayment: (
    paymentId: string,
    reason: string,
  ) => Promise<AdminActionResult>;

  updatePlan: (
    planId: string,
    patch: {
      pricePaise?: number;
      maxUsers?: number;
      maxBillsPerDay?: number;
      active?: boolean;
    },
    reason: string,
  ) => Promise<AdminActionResult>;

  toggleAdminActive: (adminId: string, reason: string) => Promise<AdminActionResult>;
  changeAdminRole: (
    adminId: string,
    nextRole: AdminRole,
    reason: string,
  ) => Promise<AdminActionResult>;
  removeAdmin: (adminId: string, reason: string) => Promise<AdminActionResult>;
  inviteAdminByEmail: (
    email: string,
    role: AdminRole,
    reason: string,
  ) => Promise<AdminActionResult>;
}

const EMPTY_DATA = {
  plans: [] as Plan[],
  customers: [] as CustomerRecord[],
  leads: [] as LeadRecord[],
  payments: [] as PaymentRecord[],
  auditLogs: [] as AuditEntry[],
  admins: [] as AdminUser[],
  pendingInvites: [] as PendingInvite[],
};

export const useAdminStore = create<AdminState>((set, get) => {
  const runMutation = async (
    body: Record<string, unknown>,
  ): Promise<AdminActionResult> => {
    set({ mutating: true, error: null });
    const res = await invokeAdminAction(body);
    if (!res.ok) {
      set({ mutating: false, error: res.error });
      return { ok: false, error: res.error };
    }
    await get().fetchAllData();
    set({ mutating: false });
    const inner = (res.data.result ?? res.data.after_state) as Record<string, unknown> | undefined;
    return {
      ok: true,
      alreadyProcessed: inner?.already_processed === true,
      mode:
        inner?.mode === 'assigned_existing' || inner?.mode === 'pending_invite'
          ? inner.mode
          : undefined,
    };
  };

  return {
    currentAdminId: '',
    currentAdmin: null,
    ...EMPTY_DATA,
    loading: false,
    mutating: false,
    error: null,
    lastLoadedAt: null,

    setCurrentAdminProfile: (admin) =>
      set({ currentAdmin: admin, currentAdminId: admin?.id ?? '' }),

    setCurrentAdmin: (adminId) => set({ currentAdminId: adminId }),

    clearError: () => set({ error: null }),

    reset: () =>
      set({
        ...EMPTY_DATA,
        currentAdmin: null,
        currentAdminId: '',
        loading: false,
        mutating: false,
        error: null,
        lastLoadedAt: null,
      }),

    fetchAllData: async () => {
      if (!adminSupabase) {
        set({ error: 'Supabase is not configured.', loading: false });
        return;
      }

      set({ loading: true, error: null });
      try {
        const [
          plansRes,
          restaurantsRes,
          subsRes,
          grantsRes,
          eventsRes,
          paymentsRes,
          leadsRes,
          adminsRes,
          invitesRes,
          auditRes,
          usersRes,
        ] = await Promise.all([
          adminSupabase.from('plans').select('*').order('sort_order', { ascending: true }),
          adminSupabase.from('restaurants').select('*').order('created_at', { ascending: false }),
          adminSupabase.from('subscriptions').select('*'),
          adminSupabase.from('free_grants').select('*').is('revoked_at', null),
          adminSupabase
            .from('subscription_events')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(300),
          adminSupabase
            .from('saas_payments')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(500),
          adminSupabase.from('leads').select('*').order('created_at', { ascending: false }),
          adminSupabase.from('platform_admins').select('*').order('created_at', { ascending: true }),
          adminSupabase
            .from('pending_role_invites')
            .select('*')
            .eq('scope', 'platform')
            .order('created_at', { ascending: false }),
          adminSupabase
            .from('admin_audit_logs')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(300),
          adminSupabase.from('users').select('restaurant_id, name, role, active'),
        ]);

        const firstErr =
          plansRes.error ||
          restaurantsRes.error ||
          subsRes.error ||
          grantsRes.error ||
          eventsRes.error ||
          paymentsRes.error ||
          leadsRes.error ||
          adminsRes.error ||
          invitesRes.error ||
          auditRes.error;

        if (firstErr) {
          set({ loading: false, error: firstErr.message });
          return;
        }

        const plans: Plan[] = (plansRes.data ?? []).map((p) => {
          const limits = (p.limits ?? {}) as Record<string, unknown>;
          const features = Array.isArray(p.features)
            ? p.features.map((f: unknown) => String(f))
            : [];
          const maxUsers =
            typeof limits.staff === 'number'
              ? limits.staff
              : typeof limits.devices === 'number'
                ? limits.devices
                : 1;
          const maxBills =
            typeof limits.bills_per_month === 'number'
              ? limits.bills_per_month === -1
                ? 2000
                : Math.max(1, Math.round(limits.bills_per_month / 30))
              : 100;
          return {
            id: String(p.id),
            code: asPlanCode(p.id),
            name: String(p.name ?? p.id),
            pricePaise: Number(p.monthly_price_paise ?? 0),
            maxUsers: maxUsers === -1 ? 99 : maxUsers,
            maxBillsPerDay: maxBills,
            features,
            active: Boolean(p.active),
            updatedAt: String(p.updated_at ?? p.created_at ?? new Date().toISOString()),
          };
        });

        const adminByAuthUid = new Map<string, AdminUser>();
        const admins: AdminUser[] = (adminsRes.data ?? []).map((a) => {
          const mapped: AdminUser = {
            id: String(a.id),
            name: String(a.name ?? a.email ?? 'Admin'),
            email: String(a.email ?? ''),
            role: normalizeAdminRole(a.role) as AdminRole,
            mfaEnabled: true,
            active: Boolean(a.active),
            lastActiveAt: String(a.updated_at ?? a.created_at ?? new Date().toISOString()),
          };
          if (a.auth_user_id) {
            adminByAuthUid.set(String(a.auth_user_id), mapped);
          }
          return mapped;
        });

        const subByRestId = new Map<string, Record<string, unknown>>();
        for (const s of subsRes.data ?? []) {
          subByRestId.set(String(s.restaurant_id), s as Record<string, unknown>);
        }

        const nowMs = Date.now();
        const grantByRestId = new Map<string, FreeGrant>();
        for (const g of grantsRes.data ?? []) {
          const endsAt = String(g.ends_at ?? '');
          if (endsAt && new Date(endsAt).getTime() > nowMs) {
            const granter = g.granted_by
              ? adminByAuthUid.get(String(g.granted_by))?.name ?? 'Admin'
              : 'Admin';
            grantByRestId.set(String(g.restaurant_id), {
              id: String(g.id),
              planCode: asPlanCode(g.plan_id),
              startsAt: String(g.starts_at ?? ''),
              endsAt,
              reason: String(g.reason ?? ''),
              grantedBy: granter,
            });
          }
        }

        const eventsByRestId = new Map<string, CustomerEvent[]>();
        for (const ev of eventsRes.data ?? []) {
          const restId = String(ev.restaurant_id);
          const list = eventsByRestId.get(restId) ?? [];
          const actorName = ev.actor_id
            ? adminByAuthUid.get(String(ev.actor_id))?.name ?? 'System'
            : 'System';
          const evType = String(ev.event_type ?? 'event');
          const tone: CustomerEvent['tone'] = evType.includes('suspend') || evType.includes('cancel')
            ? 'danger'
            : evType.includes('approve') || evType.includes('grant') || evType.includes('reactivate')
              ? 'success'
              : evType.includes('fail') || evType.includes('past_due')
                ? 'warning'
                : 'neutral';
          const payload = (ev.payload ?? {}) as Record<string, unknown>;
          list.push({
            id: String(ev.id),
            timestamp: String(ev.created_at ?? new Date().toISOString()),
            title: evType.replace(/^admin\./, '').replace(/_/g, ' '),
            detail:
              typeof payload.reason === 'string' && payload.reason
                ? payload.reason
                : `${String(ev.from_status ?? 'none')} → ${String(ev.to_status ?? 'same')}`,
            actor: actorName,
            tone,
          });
          eventsByRestId.set(restId, list);
        }

        const activeStaffCount = new Map<string, number>();
        const ownerNameByRestId = new Map<string, string>();
        for (const u of usersRes.data ?? []) {
          if (u.restaurant_id) {
            const k = String(u.restaurant_id);
            if (u.active) {
              activeStaffCount.set(k, (activeStaffCount.get(k) ?? 0) + 1);
            }
            if (u.role === 'owner' && u.name && !ownerNameByRestId.has(k)) {
              ownerNameByRestId.set(k, String(u.name));
            }
          }
        }

        const restNameById = new Map<string, string>();
        const customers: CustomerRecord[] = (restaurantsRes.data ?? []).map((r) => {
          const id = String(r.id);
          const dhabaName = String(r.name ?? 'Unnamed Dhaba');
          restNameById.set(id, dhabaName);
          const sub = subByRestId.get(id);
          const grant = grantByRestId.get(id) ?? null;
          const planCode = asPlanCode(sub?.plan_id ?? r.plan_id);
          const planObj = plans.find((p) => p.code === planCode);
          const status = asSubStatus(sub?.status, Boolean(grant));
          const createdAt = String(r.created_at ?? new Date().toISOString());
          const periodEnd = String(sub?.valid_till ?? r.trial_ends_at ?? createdAt);

          return {
            id,
            dhabaName,
            ownerName: ownerNameByRestId.get(id) ?? String(r.owner_name ?? 'Owner'),
            phone: String(r.phone ?? ''),
            city: String(r.city ?? r.address ?? ''),
            state: String(r.state ?? ''),
            planCode,
            status,
            periodStart: String(sub?.current_period_start ?? createdAt),
            periodEnd,
            cancelAtPeriodEnd: Boolean(sub?.cancel_at_period_end),
            monthlyPricePaise: status === 'active' ? (planObj?.pricePaise ?? 0) : 0,
            activeDevices: activeStaffCount.get(id) ?? 1,
            billsLast30Days: 0,
            freeGrant: grant,
            createdAt,
            timeline: eventsByRestId.get(id) ?? [],
          };
        });

        const payments: PaymentRecord[] = (paymentsRes.data ?? []).map((p) => {
          const restId = String(p.restaurant_id);
          const verificationState = p.verification_state
            ? (String(p.verification_state) as PaymentVerificationState)
            : undefined;
          const approver = p.approved_by
            ? adminByAuthUid.get(String(p.approved_by))?.name ?? 'Admin'
            : p.method === 'razorpay'
              ? 'Razorpay'
              : 'Owner (UPI QR)';
          return {
            id: String(p.id),
            customerId: restId,
            dhabaName: restNameById.get(restId) ?? restId,
            planCode: asPlanCode(p.plan_id),
            billingCycle: p.billing_cycle === 'yearly' ? 'yearly' : 'monthly',
            amountPaise: Number(p.amount_paise ?? 0),
            method: asPaymentMethod(p.method),
            status: asPaymentStatus(p.status, verificationState),
            verificationState,
            utr: p.utr ? String(p.utr) : null,
            reference: String(p.utr ?? p.provider_payment_id ?? p.provider_order_id ?? p.id),
            note: String(p.review_reason ?? p.reference_note ?? ''),
            reviewReason: p.review_reason ? String(p.review_reason) : null,
            approvedAt: p.approved_at ? String(p.approved_at) : null,
            approvedBy: p.approved_by ? String(p.approved_by) : null,
            paidAt: String(p.paid_at ?? p.created_at ?? new Date().toISOString()),
            createdAt: String(p.created_at ?? new Date().toISOString()),
            recordedBy: approver,
          };
        });

        const leads: LeadRecord[] = (leadsRes.data ?? []).map((l) => ({
          id: String(l.id),
          name: String(l.name ?? ''),
          email: String(l.email ?? ''),
          phone: String(l.phone ?? ''),
          dhabaName: String(l.dhaba_name ?? ''),
          city: String(l.city ?? ''),
          source: asLeadSource(l.source),
          status: asLeadStatus(l.status),
          signedUpAt: String(l.created_at ?? new Date().toISOString()),
          lastLoginAt: String(l.last_login_at ?? l.created_at ?? new Date().toISOString()),
          followUpDate: l.follow_up_date ? String(l.follow_up_date) : '',
          notes: String(l.notes ?? ''),
        }));

        const pendingInvites: PendingInvite[] = (invitesRes.data ?? []).map((inv) => ({
          id: String(inv.id),
          email: String(inv.email ?? ''),
          role: normalizeAdminRole(inv.role) as AdminRole,
          addedBy: inv.assigned_by
            ? adminByAuthUid.get(String(inv.assigned_by))?.name ?? 'Admin'
            : 'Admin',
          createdAt: String(inv.created_at ?? new Date().toISOString()),
          claimed: Boolean(inv.claimed_at),
        }));

        const auditLogs: AuditEntry[] = (auditRes.data ?? []).map((a) => {
          const actor = a.admin_user_id
            ? adminByAuthUid.get(String(a.admin_user_id))
            : undefined;
          const restId = a.restaurant_id ? String(a.restaurant_id) : '';
          return {
            id: String(a.id),
            timestamp: String(a.created_at ?? new Date().toISOString()),
            actorId: String(a.admin_user_id ?? ''),
            actorName: actor?.name ?? 'Platform Admin',
            actorRole: actor?.role ?? 'super_admin',
            action: String(a.action ?? ''),
            targetType: asAuditTargetType(a.target_type),
            targetId: String(a.target_id ?? ''),
            targetLabel: restNameById.get(restId) ?? String(a.target_id ?? ''),
            oldValue: a.before_state ? JSON.stringify(a.before_state) : '—',
            newValue: a.after_state ? JSON.stringify(a.after_state) : '—',
            reason: String(a.reason ?? ''),
          };
        });

        set({
          plans,
          customers,
          leads,
          payments,
          auditLogs,
          admins,
          pendingInvites,
          loading: false,
          lastLoadedAt: new Date().toISOString(),
        });
      } catch (err) {
        set({
          loading: false,
          error: err instanceof Error ? err.message : 'Failed to load admin data.',
        });
      }
    },

    updateLeadStatus: (leadId, status, reason) =>
      runMutation({
        action: 'update_lead_status',
        lead_id: leadId,
        status,
        reason: reason?.trim() || `Updated lead status to ${status}`,
      }),

    updateLeadNotes: (leadId, notes) =>
      runMutation({
        action: 'update_lead_notes',
        lead_id: leadId,
        notes,
        reason: 'Updated follow-up notes from Leads CRM',
      }),

    updateLeadFollowUp: (leadId, followUpDate) =>
      runMutation({
        action: 'update_lead_followup',
        lead_id: leadId,
        follow_up_date: followUpDate,
        reason: 'Updated follow-up date from Leads CRM',
      }),

    grantFreeMembership: (customerId, planCode, endsAtIso, reason) =>
      runMutation({
        action: 'grant_free',
        restaurant_id: customerId,
        plan_id: planCode,
        days: computeDaysBetween(new Date().toISOString(), endsAtIso),
        ends_at: endsAtIso,
        reason,
      }),

    extendTrial: (customerId, extraDays, reason) =>
      runMutation({
        action: 'extend_trial',
        restaurant_id: customerId,
        days: extraDays,
        reason,
      }),

    changePlan: (customerId, newPlanCode, reason) =>
      runMutation({
        action: 'change_plan',
        restaurant_id: customerId,
        plan_id: newPlanCode,
        reason,
      }),

    cancelSubscription: (customerId, immediate, reason) =>
      runMutation({
        action: 'cancel',
        restaurant_id: customerId,
        immediate,
        reason,
      }),

    reactivateCustomer: (customerId, reason) =>
      runMutation({
        action: 'reactivate',
        restaurant_id: customerId,
        reason,
      }),

    suspendCustomer: (customerId, reason) =>
      runMutation({
        action: 'suspend',
        restaurant_id: customerId,
        reason,
      }),

    recordManualUpiPayment: (
      customerId,
      planCode,
      amountPaise,
      reference,
      note,
      status,
      reason,
    ) =>
      runMutation({
        action: 'manual_payment',
        restaurant_id: customerId,
        plan_id: planCode,
        amount_paise: amountPaise,
        method: 'manual_upi',
        utr: reference,
        reference_note: note,
        status,
        reason,
      }),

    approvePendingPayment: (paymentId, reason) =>
      runMutation({
        action: 'approve_payment',
        payment_id: paymentId,
        reason,
      }),

    rejectPendingPayment: (paymentId, reason) =>
      runMutation({
        action: 'reject_payment',
        payment_id: paymentId,
        reason,
      }),

    updatePlan: (planId, patch, reason) =>
      runMutation({
        action: 'update_plan',
        plan_id: planId,
        ...(patch.pricePaise !== undefined ? { monthly_price_paise: patch.pricePaise } : {}),
        ...(patch.maxUsers !== undefined || patch.maxBillsPerDay !== undefined
          ? {
              limits: {
                ...(patch.maxUsers !== undefined ? { staff: patch.maxUsers, devices: patch.maxUsers } : {}),
                ...(patch.maxBillsPerDay !== undefined
                  ? { bills_per_month: patch.maxBillsPerDay * 30 }
                  : {}),
              },
            }
          : {}),
        ...(patch.active !== undefined ? { active: patch.active } : {}),
        reason,
      }),

    toggleAdminActive: (adminId, reason) =>
      runMutation({
        action: 'manage_admin',
        admin_id: adminId,
        operation: 'toggle_active',
        reason,
      }),

    changeAdminRole: (adminId, nextRole, reason) =>
      runMutation({
        action: 'manage_admin',
        admin_id: adminId,
        operation: 'set_role',
        role: nextRole,
        reason,
      }),

    removeAdmin: (adminId, reason) =>
      runMutation({
        action: 'manage_admin',
        admin_id: adminId,
        operation: 'remove',
        reason,
      }),

    inviteAdminByEmail: (email, role, reason) =>
      runMutation({
        action: 'invite_admin',
        email,
        role,
        reason,
      }),
  };
});
