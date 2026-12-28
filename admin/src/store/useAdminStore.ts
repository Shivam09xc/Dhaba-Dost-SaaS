import { create } from 'zustand';
import type {
  AdminRole,
  AdminUser,
  AuditEntry,
  CustomerRecord,
  LeadRecord,
  LeadStatus,
  PaymentRecord,
  PaymentStatus,
  PendingInvite,
  Plan,
  PlanCode,
} from '../types';
import { LEAD_STATUS_META, formatDate, formatRupees } from '../lib/format';

function daysFromNowIso(days: number): string {
  const d = new Date();
  d.setUTCHours(12, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

function makeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${rand}`;
}

const initialPlans: Plan[] = [
  {
    id: 'plan-free',
    code: 'free',
    name: 'Free',
    pricePaise: 0,
    maxUsers: 1,
    maxBillsPerDay: 25,
    features: ['Single device billing', 'Local offline storage', 'Basic day summary'],
    active: true,
    updatedAt: daysFromNowIso(-45),
  },
  {
    id: 'plan-basic',
    code: 'basic',
    name: 'Basic',
    pricePaise: 19900,
    maxUsers: 2,
    maxBillsPerDay: 150,
    features: ['GST bills & printing', 'Cloud backup & sync', 'Hindi + English UI'],
    active: true,
    updatedAt: daysFromNowIso(-30),
  },
  {
    id: 'plan-pro',
    code: 'pro',
    name: 'Pro',
    pricePaise: 39900,
    maxUsers: 5,
    maxBillsPerDay: 500,
    features: ['Multi-device KOT', 'Staff roles & audit log', 'Daily WhatsApp summary'],
    active: true,
    updatedAt: daysFromNowIso(-20),
  },
  {
    id: 'plan-hotel',
    code: 'hotel',
    name: 'Hotel',
    pricePaise: 69900,
    maxUsers: 15,
    maxBillsPerDay: 2000,
    features: ['Unlimited tables & rooms', 'Priority phone support', 'Custom bill series'],
    active: true,
    updatedAt: daysFromNowIso(-12),
  },
];

const initialAdmins: AdminUser[] = [
  {
    id: 'adm-01',
    name: 'Raghavendra Joshi',
    email: 'raghav@dhabadost.in',
    role: 'super_admin',
    mfaEnabled: true,
    active: true,
    lastActiveAt: daysFromNowIso(0),
  },
  {
    id: 'adm-02',
    name: 'Meera Nair',
    email: 'meera.support@dhabadost.in',
    role: 'support',
    mfaEnabled: true,
    active: true,
    lastActiveAt: daysFromNowIso(-1),
  },
  {
    id: 'adm-03',
    name: 'Ankit Verma',
    email: 'ankit.viewer@dhabadost.in',
    role: 'viewer',
    mfaEnabled: true,
    active: true,
    lastActiveAt: daysFromNowIso(-2),
  },
];

function dateInputFromNow(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const initialLeads: LeadRecord[] = [
  {
    id: 'LD-201',
    name: 'Vikram Rathore',
    email: 'vikram.rathore@gmail.com',
    phone: '+91 98291 33410',
    dhabaName: 'Highway Royal Tandoor',
    city: 'Ajmer',
    source: 'pricing',
    status: 'payment_pending',
    signedUpAt: daysFromNowIso(-5),
    lastLoginAt: daysFromNowIso(0),
    followUpDate: dateInputFromNow(0),
    notes: 'Opened Razorpay Pro checkout twice; asked for GST invoice format on WhatsApp.',
  },
  {
    id: 'LD-202',
    name: 'Harpreet Kaur',
    email: 'harpreet.bhatti@gmail.com',
    phone: '+91 98765 21908',
    dhabaName: 'Sher-e-Punjab Rasoi',
    city: 'Amritsar',
    source: 'google',
    status: 'viewed_plans',
    signedUpAt: daysFromNowIso(-3),
    lastLoginAt: daysFromNowIso(-1),
    followUpDate: dateInputFromNow(1),
    notes: 'Compared Basic vs Pro plans. Needs 3 waiter phones for KOT.',
  },
  {
    id: 'LD-203',
    name: 'Dinesh Saini',
    email: 'dinesh.saini88@yahoo.in',
    phone: '+91 94140 77812',
    dhabaName: 'Saini Pure Veg Bhojnalaya',
    city: 'Alwar',
    source: 'email_otp',
    status: 'signed_up',
    signedUpAt: daysFromNowIso(-1),
    lastLoginAt: daysFromNowIso(-1),
    followUpDate: dateInputFromNow(2),
    notes: 'Completed onboarding; send quick Hindi demo video.',
  },
  {
    id: 'LD-204',
    name: 'Farhan Siddiqui',
    email: 'farhan.nh24@gmail.com',
    phone: '+91 98370 66219',
    dhabaName: 'Lucknowi Dastarkhwan Dhaba',
    city: 'Bareilly',
    source: 'pricing',
    status: 'paid',
    signedUpAt: daysFromNowIso(-18),
    lastLoginAt: daysFromNowIso(0),
    followUpDate: dateInputFromNow(14),
    notes: 'Converted to Pro ₹399/mo via UPI. Onboarding call completed.',
  },
  {
    id: 'LD-205',
    name: 'Nitin Kulkarni',
    email: 'nitin.kulkarni@gmail.com',
    phone: '+91 98230 51094',
    dhabaName: 'Sahyadri Misal & Thali',
    city: 'Kolhapur',
    source: 'google',
    status: 'expired',
    signedUpAt: daysFromNowIso(-29),
    lastLoginAt: daysFromNowIso(-12),
    followUpDate: dateInputFromNow(3),
    notes: '14-day trial expired. Owner busy with renovation; call next week.',
  },
  {
    id: 'LD-206',
    name: 'Ramesh Chaudhary',
    email: 'ramesh.chaudhary@gmail.com',
    phone: '+91 97170 40921',
    dhabaName: 'Kisan Highway Chulha',
    city: 'Panipat',
    source: 'email_otp',
    status: 'viewed_plans',
    signedUpAt: daysFromNowIso(-4),
    lastLoginAt: daysFromNowIso(0),
    followUpDate: dateInputFromNow(1),
    notes: 'Asked about offline billing when highway 4G drops.',
  },
];

const initialPendingInvites: PendingInvite[] = [
  {
    id: 'INV-101',
    email: 'priya.kulkarni@dhabadost.in',
    role: 'support',
    addedBy: 'Raghavendra Joshi',
    createdAt: daysFromNowIso(-2),
    claimed: false,
  },
];

const initialCustomers: CustomerRecord[] = [
  {
    id: 'DD-1001',
    dhabaName: 'Shree Ganesh Highway Dhaba',
    ownerName: 'Mahesh Patel',
    phone: '+91 98250 44120',
    city: 'Vadodara',
    state: 'Gujarat',
    planCode: 'pro',
    status: 'active',
    periodStart: daysFromNowIso(-24),
    periodEnd: daysFromNowIso(6),
    cancelAtPeriodEnd: false,
    monthlyPricePaise: 39900,
    activeDevices: 3,
    billsLast30Days: 4120,
    freeGrant: null,
    createdAt: daysFromNowIso(-190),
    timeline: [
      {
        id: 'ev-1001-2',
        timestamp: daysFromNowIso(-24),
        title: 'Razorpay payment verified',
        detail: '₹399 received for Pro monthly renewal (pay_Pq8K1z9A).',
        actor: 'System (Razorpay)',
        tone: 'success',
      },
      {
        id: 'ev-1001-1',
        timestamp: daysFromNowIso(-190),
        title: 'Account created',
        detail: 'Onboarded on 14-day Pro trial.',
        actor: 'Meera Nair',
        tone: 'neutral',
      },
    ],
  },
  {
    id: 'DD-1002',
    dhabaName: 'Punjabi Tadka Family Rasoi',
    ownerName: 'Gurpreet Singh Gill',
    phone: '+91 98140 77305',
    city: 'Ludhiana',
    state: 'Punjab',
    planCode: 'hotel',
    status: 'active',
    periodStart: daysFromNowIso(-10),
    periodEnd: daysFromNowIso(20),
    cancelAtPeriodEnd: false,
    monthlyPricePaise: 69900,
    activeDevices: 6,
    billsLast30Days: 6840,
    freeGrant: null,
    createdAt: daysFromNowIso(-320),
    timeline: [
      {
        id: 'ev-1002-1',
        timestamp: daysFromNowIso(-10),
        title: 'Razorpay payment verified',
        detail: '₹699 received for Hotel monthly renewal.',
        actor: 'System (Razorpay)',
        tone: 'success',
      },
    ],
  },
  {
    id: 'DD-1003',
    dhabaName: 'Bholenath Chai & Parathe',
    ownerName: 'Suresh Yadav',
    phone: '+91 94150 61288',
    city: 'Kanpur',
    state: 'Uttar Pradesh',
    planCode: 'basic',
    status: 'trial',
    periodStart: daysFromNowIso(-11),
    periodEnd: daysFromNowIso(3),
    cancelAtPeriodEnd: false,
    monthlyPricePaise: 0,
    activeDevices: 1,
    billsLast30Days: 390,
    freeGrant: null,
    createdAt: daysFromNowIso(-11),
    timeline: [
      {
        id: 'ev-1003-1',
        timestamp: daysFromNowIso(-11),
        title: 'Trial started',
        detail: '14-day Basic trial activated via self-signup.',
        actor: 'System',
        tone: 'neutral',
      },
    ],
  },
  {
    id: 'DD-1004',
    dhabaName: 'Rajasthani Dal Baati Junction',
    ownerName: 'Kailash Sharma',
    phone: '+91 98290 55431',
    city: 'Jaipur',
    state: 'Rajasthan',
    planCode: 'pro',
    status: 'past_due',
    periodStart: daysFromNowIso(-34),
    periodEnd: daysFromNowIso(-4),
    cancelAtPeriodEnd: false,
    monthlyPricePaise: 39900,
    activeDevices: 2,
    billsLast30Days: 2150,
    freeGrant: null,
    createdAt: daysFromNowIso(-140),
    timeline: [
      {
        id: 'ev-1004-2',
        timestamp: daysFromNowIso(-4),
        title: 'Renewal payment failed',
        detail: 'Razorpay auto-debit failed (insufficient funds). Grace period started.',
        actor: 'System (Razorpay)',
        tone: 'warning',
      },
      {
        id: 'ev-1004-1',
        timestamp: daysFromNowIso(-34),
        title: 'Plan renewed',
        detail: 'Manual UPI payment ₹399 verified.',
        actor: 'Ankit Verma',
        tone: 'success',
      },
    ],
  },
  {
    id: 'DD-1005',
    dhabaName: 'Maa Annapurna Bhojnalaya',
    ownerName: 'Sunita Devi',
    phone: '+91 99340 12874',
    city: 'Patna',
    state: 'Bihar',
    planCode: 'basic',
    status: 'free_grant',
    periodStart: daysFromNowIso(-8),
    periodEnd: daysFromNowIso(22),
    cancelAtPeriodEnd: false,
    monthlyPricePaise: 0,
    activeDevices: 2,
    billsLast30Days: 980,
    freeGrant: {
      id: 'fg-1005',
      planCode: 'basic',
      startsAt: daysFromNowIso(-8),
      endsAt: daysFromNowIso(22),
      reason: 'Early pilot partner referral bonus (30 days)',
      grantedBy: 'Raghavendra Joshi',
    },
    createdAt: daysFromNowIso(-95),
    timeline: [
      {
        id: 'ev-1005-1',
        timestamp: daysFromNowIso(-8),
        title: 'Free grant applied',
        detail: 'Complimentary Basic access granted for 30 days.',
        actor: 'Raghavendra Joshi',
        tone: 'success',
      },
    ],
  },
  {
    id: 'DD-1006',
    dhabaName: 'Kaveri South Tiffin Centre',
    ownerName: 'Venkatesh Iyer',
    phone: '+91 98401 30219',
    city: 'Salem',
    state: 'Tamil Nadu',
    planCode: 'basic',
    status: 'cancelled',
    periodStart: daysFromNowIso(-62),
    periodEnd: daysFromNowIso(-32),
    cancelAtPeriodEnd: false,
    monthlyPricePaise: 0,
    activeDevices: 1,
    billsLast30Days: 0,
    freeGrant: null,
    createdAt: daysFromNowIso(-210),
    timeline: [
      {
        id: 'ev-1006-1',
        timestamp: daysFromNowIso(-32),
        title: 'Subscription cancelled',
        detail: 'Shop closed temporarily for highway expansion.',
        actor: 'Meera Nair',
        tone: 'danger',
      },
    ],
  },
  {
    id: 'DD-1007',
    dhabaName: 'NH-48 Express Dhaba',
    ownerName: 'Imran Qureshi',
    phone: '+91 97640 88210',
    city: 'Nashik',
    state: 'Maharashtra',
    planCode: 'pro',
    status: 'suspended',
    periodStart: daysFromNowIso(-18),
    periodEnd: daysFromNowIso(12),
    cancelAtPeriodEnd: false,
    monthlyPricePaise: 0,
    activeDevices: 4,
    billsLast30Days: 0,
    freeGrant: null,
    createdAt: daysFromNowIso(-160),
    timeline: [
      {
        id: 'ev-1007-1',
        timestamp: daysFromNowIso(-3),
        title: 'Account suspended',
        detail: 'Chargeback dispute opened on Razorpay; awaiting owner verification.',
        actor: 'Raghavendra Joshi',
        tone: 'danger',
      },
    ],
  },
  {
    id: 'DD-1008',
    dhabaName: 'Maratha Spice & Thali House',
    ownerName: 'Prakash Deshmukh',
    phone: '+91 98220 49012',
    city: 'Pune',
    state: 'Maharashtra',
    planCode: 'free',
    status: 'read_only',
    periodStart: daysFromNowIso(-45),
    periodEnd: daysFromNowIso(-15),
    cancelAtPeriodEnd: false,
    monthlyPricePaise: 0,
    activeDevices: 1,
    billsLast30Days: 0,
    freeGrant: null,
    createdAt: daysFromNowIso(-120),
    timeline: [
      {
        id: 'ev-1008-1',
        timestamp: daysFromNowIso(-15),
        title: 'Moved to read-only mode',
        detail: 'Basic plan expired with no renewal after 10-day reminder.',
        actor: 'System',
        tone: 'warning',
      },
    ],
  },
];

const initialPayments: PaymentRecord[] = [
  {
    id: 'PAY-9001',
    customerId: 'DD-1001',
    dhabaName: 'Shree Ganesh Highway Dhaba',
    planCode: 'pro',
    amountPaise: 39900,
    method: 'razorpay',
    status: 'verified',
    reference: 'pay_Pq8K1z9A01',
    note: 'Monthly auto-renewal',
    paidAt: daysFromNowIso(-24),
    recordedBy: 'System (Razorpay)',
  },
  {
    id: 'PAY-9002',
    customerId: 'DD-1002',
    dhabaName: 'Punjabi Tadka Family Rasoi',
    planCode: 'hotel',
    amountPaise: 69900,
    method: 'razorpay',
    status: 'verified',
    reference: 'pay_Pq9M2x4B17',
    note: 'Monthly auto-renewal',
    paidAt: daysFromNowIso(-10),
    recordedBy: 'System (Razorpay)',
  },
  {
    id: 'PAY-9003',
    customerId: 'DD-1004',
    dhabaName: 'Rajasthani Dal Baati Junction',
    planCode: 'pro',
    amountPaise: 39900,
    method: 'manual_upi',
    status: 'verified',
    reference: 'UTR429910384712',
    note: 'PhonePe transfer verified on bank statement',
    paidAt: daysFromNowIso(-34),
    recordedBy: 'Ankit Verma',
  },
  {
    id: 'PAY-9004',
    customerId: 'DD-1004',
    dhabaName: 'Rajasthani Dal Baati Junction',
    planCode: 'pro',
    amountPaise: 39900,
    method: 'razorpay',
    status: 'failed',
    reference: 'pay_Pr1L8c3D92',
    note: 'Insufficient funds on mandate card',
    paidAt: daysFromNowIso(-4),
    recordedBy: 'System (Razorpay)',
  },
  {
    id: 'PAY-9005',
    customerId: 'DD-1006',
    dhabaName: 'Kaveri South Tiffin Centre',
    planCode: 'basic',
    amountPaise: 19900,
    method: 'manual_upi',
    status: 'verified',
    reference: 'UTR428801947261',
    note: 'GPay UPI settlement',
    paidAt: daysFromNowIso(-62),
    recordedBy: 'Ankit Verma',
  },
  {
    id: 'PAY-9006',
    customerId: 'DD-1007',
    dhabaName: 'NH-48 Express Dhaba',
    planCode: 'pro',
    amountPaise: 39900,
    method: 'razorpay',
    status: 'refunded',
    reference: 'pay_Pp7N4v8E55',
    note: 'Disputed chargeback — under review',
    paidAt: daysFromNowIso(-18),
    recordedBy: 'Raghavendra Joshi',
  },
];

const initialAuditLogs: AuditEntry[] = [
  {
    id: 'AUD-5004',
    timestamp: daysFromNowIso(-3),
    actorId: 'adm-01',
    actorName: 'Raghavendra Joshi',
    actorRole: 'super_admin',
    action: 'SUSPEND_CUSTOMER',
    targetType: 'customer',
    targetId: 'DD-1007',
    targetLabel: 'NH-48 Express Dhaba',
    oldValue: 'active (pro)',
    newValue: 'suspended (pro)',
    reason: 'Chargeback dispute opened on Razorpay; awaiting owner verification.',
  },
  {
    id: 'AUD-5003',
    timestamp: daysFromNowIso(-8),
    actorId: 'adm-01',
    actorName: 'Raghavendra Joshi',
    actorRole: 'super_admin',
    action: 'GRANT_FREE_MEMBERSHIP',
    targetType: 'customer',
    targetId: 'DD-1005',
    targetLabel: 'Maa Annapurna Bhojnalaya',
    oldValue: 'trial (basic)',
    newValue: `free_grant (basic, until ${formatDate(daysFromNowIso(22))})`,
    reason: 'Early pilot partner referral bonus (30 days).',
  },
  {
    id: 'AUD-5002',
    timestamp: daysFromNowIso(-32),
    actorId: 'adm-02',
    actorName: 'Meera Nair',
    actorRole: 'support',
    action: 'CANCEL_SUBSCRIPTION',
    targetType: 'customer',
    targetId: 'DD-1006',
    targetLabel: 'Kaveri South Tiffin Centre',
    oldValue: 'active (basic)',
    newValue: 'cancelled (basic)',
    reason: 'Owner requested cancellation due to highway expansion closure.',
  },
  {
    id: 'AUD-5001',
    timestamp: daysFromNowIso(-34),
    actorId: 'adm-03',
    actorName: 'Ankit Verma',
    actorRole: 'finance',
    action: 'RECORD_MANUAL_UPI',
    targetType: 'payment',
    targetId: 'DD-1004',
    targetLabel: 'Rajasthani Dal Baati Junction',
    oldValue: 'past_due (₹0)',
    newValue: 'verified manual_upi ₹399 (UTR429910384712)',
    reason: 'Verified PhonePe UTR on HDFC settlement statement.',
  },
];

interface AdminActionResult {
  ok: boolean;
  error?: string;
  mode?: 'assigned_existing' | 'pending_invite';
}

interface AdminState {
  currentAdminId: string;
  plans: Plan[];
  customers: CustomerRecord[];
  leads: LeadRecord[];
  payments: PaymentRecord[];
  auditLogs: AuditEntry[];
  admins: AdminUser[];
  pendingInvites: PendingInvite[];

  setCurrentAdmin: (adminId: string) => void;

  updateLeadStatus: (leadId: string, status: LeadStatus, reason?: string) => void;
  updateLeadNotes: (leadId: string, notes: string) => void;
  updateLeadFollowUp: (leadId: string, followUpDate: string) => void;

  grantFreeMembership: (
    customerId: string,
    planCode: PlanCode,
    endsAtIso: string,
    reason: string,
  ) => void;
  extendTrial: (customerId: string, extraDays: number, reason: string) => void;
  changePlan: (customerId: string, newPlanCode: PlanCode, reason: string) => void;
  cancelSubscription: (
    customerId: string,
    immediate: boolean,
    reason: string,
  ) => void;
  reactivateCustomer: (customerId: string, reason: string) => void;
  suspendCustomer: (customerId: string, reason: string) => void;
  recordManualUpiPayment: (
    customerId: string,
    planCode: PlanCode,
    amountPaise: number,
    reference: string,
    note: string,
    status: PaymentStatus,
    reason: string,
  ) => void;

  updatePlan: (
    planId: string,
    patch: {
      pricePaise?: number;
      maxUsers?: number;
      maxBillsPerDay?: number;
      active?: boolean;
    },
    reason: string,
  ) => void;

  toggleAdminActive: (adminId: string, reason: string) => AdminActionResult;
  changeAdminRole: (
    adminId: string,
    nextRole: AdminRole,
    reason: string,
  ) => AdminActionResult;
  removeAdmin: (adminId: string, reason: string) => AdminActionResult;
  inviteAdminByEmail: (
    email: string,
    role: AdminRole,
    reason: string,
  ) => AdminActionResult;
  addAdmin: (
    input: { name: string; email: string; role: AdminRole; mfaEnabled: boolean },
    reason: string,
  ) => void;
}

export const useAdminStore = create<AdminState>((set, get) => {
  const getActor = () => {
    const state = get();
    return state.admins.find((a) => a.id === state.currentAdminId) ?? state.admins[0];
  };

  const makeAudit = (
    action: string,
    targetType: AuditEntry['targetType'],
    targetId: string,
    targetLabel: string,
    oldValue: string,
    newValue: string,
    reason: string,
  ): AuditEntry => {
    const actor = getActor();
    return {
      id: makeId('AUD'),
      timestamp: new Date().toISOString(),
      actorId: actor.id,
      actorName: actor.name,
      actorRole: actor.role,
      action,
      targetType,
      targetId,
      targetLabel,
      oldValue,
      newValue,
      reason: reason.trim(),
    };
  };

  const countActiveSuperAdmins = (adminsList: AdminUser[]): number =>
    adminsList.filter((a) => a.active && a.role === 'super_admin').length;

  return {
    currentAdminId: initialAdmins[0].id,
    plans: initialPlans,
    customers: initialCustomers,
    leads: initialLeads,
    payments: initialPayments,
    auditLogs: initialAuditLogs,
    admins: initialAdmins,
    pendingInvites: initialPendingInvites,

    setCurrentAdmin: (adminId) => set({ currentAdminId: adminId }),

    updateLeadStatus: (leadId, status, reason) => {
      const target = get().leads.find((l) => l.id === leadId);
      if (!target || target.status === status) return;
      const entry = makeAudit(
        'UPDATE_LEAD_STATUS',
        'lead',
        target.id,
        `${target.dhabaName} (${target.name})`,
        LEAD_STATUS_META[target.status].label,
        LEAD_STATUS_META[status].label,
        reason?.trim() || `Lead status moved to ${LEAD_STATUS_META[status].label}.`,
      );
      set((state) => ({
        leads: state.leads.map((l) =>
          l.id === leadId ? { ...l, status } : l,
        ),
        auditLogs: [entry, ...state.auditLogs],
      }));
    },

    updateLeadNotes: (leadId, notes) => {
      const target = get().leads.find((l) => l.id === leadId);
      if (!target) return;
      const trimmed = notes.trim();
      if (target.notes === trimmed) return;
      const entry = makeAudit(
        'UPDATE_LEAD_NOTES',
        'lead',
        target.id,
        `${target.dhabaName} (${target.name})`,
        target.notes || '(empty)',
        trimmed || '(empty)',
        'Updated follow-up notes from Leads CRM.',
      );
      set((state) => ({
        leads: state.leads.map((l) =>
          l.id === leadId ? { ...l, notes: trimmed } : l,
        ),
        auditLogs: [entry, ...state.auditLogs],
      }));
    },

    updateLeadFollowUp: (leadId, followUpDate) => {
      const target = get().leads.find((l) => l.id === leadId);
      if (!target || target.followUpDate === followUpDate) return;
      const entry = makeAudit(
        'UPDATE_LEAD_FOLLOWUP',
        'lead',
        target.id,
        `${target.dhabaName} (${target.name})`,
        target.followUpDate || '(none)',
        followUpDate || '(none)',
        'Updated next follow-up date from Leads CRM.',
      );
      set((state) => ({
        leads: state.leads.map((l) =>
          l.id === leadId ? { ...l, followUpDate } : l,
        ),
        auditLogs: [entry, ...state.auditLogs],
      }));
    },

    grantFreeMembership: (customerId, planCode, endsAtIso, reason) => {
      const actor = getActor();
      const target = get().customers.find((c) => c.id === customerId);
      if (!target) return;
      const now = new Date().toISOString();
      const oldValue = `${target.status} (${target.planCode}, ends ${formatDate(target.periodEnd)})`;
      const newValue = `free_grant (${planCode}, ends ${formatDate(endsAtIso)})`;

      const entry = makeAudit(
        'GRANT_FREE_MEMBERSHIP',
        'customer',
        target.id,
        target.dhabaName,
        oldValue,
        newValue,
        reason,
      );

      set((state) => ({
        customers: state.customers.map((c) =>
          c.id !== customerId
            ? c
            : {
                ...c,
                planCode,
                status: 'free_grant',
                periodStart: now,
                periodEnd: endsAtIso,
                cancelAtPeriodEnd: false,
                monthlyPricePaise: 0,
                freeGrant: {
                  id: makeId('fg'),
                  planCode,
                  startsAt: now,
                  endsAt: endsAtIso,
                  reason: reason.trim(),
                  grantedBy: actor.name,
                },
                timeline: [
                  {
                    id: makeId('ev'),
                    timestamp: now,
                    title: 'Free membership granted',
                    detail: `${planCode.toUpperCase()} access until ${formatDate(endsAtIso)}. Reason: ${reason.trim()}`,
                    actor: actor.name,
                    tone: 'success',
                  },
                  ...c.timeline,
                ],
              },
        ),
        auditLogs: [entry, ...state.auditLogs],
      }));
    },

    extendTrial: (customerId, extraDays, reason) => {
      const actor = getActor();
      const target = get().customers.find((c) => c.id === customerId);
      if (!target) return;
      const base = new Date(target.periodEnd);
      const now = new Date();
      const effectiveBase = base.getTime() > now.getTime() ? base : now;
      effectiveBase.setUTCDate(effectiveBase.getUTCDate() + extraDays);
      const newEndIso = effectiveBase.toISOString();

      const oldValue = `${target.status} (ends ${formatDate(target.periodEnd)})`;
      const newValue = `trial (ends ${formatDate(newEndIso)}, +${extraDays}d)`;

      const entry = makeAudit(
        'EXTEND_TRIAL',
        'customer',
        target.id,
        target.dhabaName,
        oldValue,
        newValue,
        reason,
      );

      set((state) => ({
        customers: state.customers.map((c) =>
          c.id !== customerId
            ? c
            : {
                ...c,
                status: 'trial',
                periodEnd: newEndIso,
                cancelAtPeriodEnd: false,
                timeline: [
                  {
                    id: makeId('ev'),
                    timestamp: new Date().toISOString(),
                    title: `Trial extended by ${extraDays} day(s)`,
                    detail: `New trial end: ${formatDate(newEndIso)}. Reason: ${reason.trim()}`,
                    actor: actor.name,
                    tone: 'warning',
                  },
                  ...c.timeline,
                ],
              },
        ),
        auditLogs: [entry, ...state.auditLogs],
      }));
    },

    changePlan: (customerId, newPlanCode, reason) => {
      const actor = getActor();
      const stateNow = get();
      const target = stateNow.customers.find((c) => c.id === customerId);
      const plan = stateNow.plans.find((p) => p.code === newPlanCode);
      if (!target || !plan) return;

      const oldValue = `${target.planCode} (${formatRupees(target.monthlyPricePaise)}/mo)`;
      const newPrice =
        target.status === 'active' || target.status === 'past_due'
          ? plan.pricePaise
          : 0;
      const newValue = `${newPlanCode} (${formatRupees(newPrice)}/mo)`;

      const entry = makeAudit(
        'CHANGE_PLAN',
        'customer',
        target.id,
        target.dhabaName,
        oldValue,
        newValue,
        reason,
      );

      set((state) => ({
        customers: state.customers.map((c) =>
          c.id !== customerId
            ? c
            : {
                ...c,
                planCode: newPlanCode,
                monthlyPricePaise: newPrice,
                timeline: [
                  {
                    id: makeId('ev'),
                    timestamp: new Date().toISOString(),
                    title: `Plan changed to ${plan.name}`,
                    detail: `Updated from ${target.planCode.toUpperCase()} to ${plan.name}. Reason: ${reason.trim()}`,
                    actor: actor.name,
                    tone: 'neutral',
                  },
                  ...c.timeline,
                ],
              },
        ),
        auditLogs: [entry, ...state.auditLogs],
      }));
    },

    cancelSubscription: (customerId, immediate, reason) => {
      const actor = getActor();
      const target = get().customers.find((c) => c.id === customerId);
      if (!target) return;

      const oldValue = `${target.status} (cancelAtPeriodEnd=${target.cancelAtPeriodEnd})`;
      const newValue = immediate
        ? 'cancelled (immediate)'
        : `${target.status} (cancel at period end: ${formatDate(target.periodEnd)})`;

      const entry = makeAudit(
        immediate ? 'CANCEL_IMMEDIATE' : 'CANCEL_AT_PERIOD_END',
        'customer',
        target.id,
        target.dhabaName,
        oldValue,
        newValue,
        reason,
      );

      set((state) => ({
        customers: state.customers.map((c) =>
          c.id !== customerId
            ? c
            : {
                ...c,
                status: immediate ? 'cancelled' : c.status,
                cancelAtPeriodEnd: !immediate,
                monthlyPricePaise: immediate ? 0 : c.monthlyPricePaise,
                timeline: [
                  {
                    id: makeId('ev'),
                    timestamp: new Date().toISOString(),
                    title: immediate
                      ? 'Subscription cancelled immediately'
                      : 'Scheduled cancellation at period end',
                    detail: `Reason: ${reason.trim()}`,
                    actor: actor.name,
                    tone: 'danger',
                  },
                  ...c.timeline,
                ],
              },
        ),
        auditLogs: [entry, ...state.auditLogs],
      }));
    },

    reactivateCustomer: (customerId, reason) => {
      const actor = getActor();
      const stateNow = get();
      const target = stateNow.customers.find((c) => c.id === customerId);
      if (!target) return;
      const plan =
        stateNow.plans.find((p) => p.code === target.planCode) ?? stateNow.plans[1];
      const newEndIso = daysFromNowIso(30);

      const oldValue = `${target.status} (${target.planCode})`;
      const newValue = `active (${plan.code}, ends ${formatDate(newEndIso)})`;

      const entry = makeAudit(
        'REACTIVATE_CUSTOMER',
        'customer',
        target.id,
        target.dhabaName,
        oldValue,
        newValue,
        reason,
      );

      set((state) => ({
        customers: state.customers.map((c) =>
          c.id !== customerId
            ? c
            : {
                ...c,
                status: 'active',
                periodStart: new Date().toISOString(),
                periodEnd: newEndIso,
                cancelAtPeriodEnd: false,
                monthlyPricePaise: plan.pricePaise,
                freeGrant: null,
                timeline: [
                  {
                    id: makeId('ev'),
                    timestamp: new Date().toISOString(),
                    title: 'Subscription reactivated',
                    detail: `Active on ${plan.name} until ${formatDate(newEndIso)}. Reason: ${reason.trim()}`,
                    actor: actor.name,
                    tone: 'success',
                  },
                  ...c.timeline,
                ],
              },
        ),
        auditLogs: [entry, ...state.auditLogs],
      }));
    },

    suspendCustomer: (customerId, reason) => {
      const actor = getActor();
      const target = get().customers.find((c) => c.id === customerId);
      if (!target) return;

      const oldValue = `${target.status} (${target.planCode})`;
      const newValue = `suspended (${target.planCode})`;

      const entry = makeAudit(
        'SUSPEND_CUSTOMER',
        'customer',
        target.id,
        target.dhabaName,
        oldValue,
        newValue,
        reason,
      );

      set((state) => ({
        customers: state.customers.map((c) =>
          c.id !== customerId
            ? c
            : {
                ...c,
                status: 'suspended',
                monthlyPricePaise: 0,
                timeline: [
                  {
                    id: makeId('ev'),
                    timestamp: new Date().toISOString(),
                    title: 'Account suspended',
                    detail: `Device sync blocked. Reason: ${reason.trim()}`,
                    actor: actor.name,
                    tone: 'danger',
                  },
                  ...c.timeline,
                ],
              },
        ),
        auditLogs: [entry, ...state.auditLogs],
      }));
    },

    recordManualUpiPayment: (
      customerId,
      planCode,
      amountPaise,
      reference,
      note,
      status,
      reason,
    ) => {
      const actor = getActor();
      const target = get().customers.find((c) => c.id === customerId);
      const plan = get().plans.find((p) => p.code === planCode);
      if (!target || !plan) return;
      const now = new Date().toISOString();
      const paymentId = makeId('PAY');

      const newPayment: PaymentRecord = {
        id: paymentId,
        customerId: target.id,
        dhabaName: target.dhabaName,
        planCode,
        amountPaise,
        method: 'manual_upi',
        status,
        reference: reference.trim(),
        note: note.trim() || 'Manual UPI entry via admin panel',
        paidAt: now,
        recordedBy: actor.name,
      };

      const oldValue = `${target.status} (${target.planCode})`;
      const newValue =
        status === 'verified'
          ? `active (${planCode}) + manual_upi ${formatRupees(amountPaise)}`
          : `manual_upi ${formatRupees(amountPaise)} (${status})`;

      const entry = makeAudit(
        'RECORD_MANUAL_UPI',
        'payment',
        target.id,
        target.dhabaName,
        oldValue,
        newValue,
        reason,
      );

      const newEndIso = daysFromNowIso(30);

      set((state) => ({
        payments: [newPayment, ...state.payments],
        customers: state.customers.map((c) =>
          c.id !== customerId
            ? c
            : {
                ...c,
                planCode: status === 'verified' ? planCode : c.planCode,
                status: status === 'verified' ? 'active' : c.status,
                periodStart: status === 'verified' ? now : c.periodStart,
                periodEnd: status === 'verified' ? newEndIso : c.periodEnd,
                cancelAtPeriodEnd:
                  status === 'verified' ? false : c.cancelAtPeriodEnd,
                monthlyPricePaise:
                  status === 'verified' ? plan.pricePaise : c.monthlyPricePaise,
                freeGrant: status === 'verified' ? null : c.freeGrant,
                timeline: [
                  {
                    id: makeId('ev'),
                    timestamp: now,
                    title: `Manual UPI payment (${status})`,
                    detail: `${formatRupees(amountPaise)} • Ref: ${reference.trim()}. Reason: ${reason.trim()}`,
                    actor: actor.name,
                    tone: status === 'verified' ? 'success' : 'warning',
                  },
                  ...c.timeline,
                ],
              },
        ),
        auditLogs: [entry, ...state.auditLogs],
      }));
    },

    updatePlan: (planId, patch, reason) => {
      const target = get().plans.find((p) => p.id === planId);
      if (!target) return;

      const updated: Plan = {
        ...target,
        pricePaise: patch.pricePaise ?? target.pricePaise,
        maxUsers: patch.maxUsers ?? target.maxUsers,
        maxBillsPerDay: patch.maxBillsPerDay ?? target.maxBillsPerDay,
        active: patch.active ?? target.active,
        updatedAt: new Date().toISOString(),
      };

      const oldValue = `${formatRupees(target.pricePaise)} | ${target.maxUsers} users | ${target.maxBillsPerDay} bills/day | ${target.active ? 'active' : 'inactive'}`;
      const newValue = `${formatRupees(updated.pricePaise)} | ${updated.maxUsers} users | ${updated.maxBillsPerDay} bills/day | ${updated.active ? 'active' : 'inactive'}`;

      const entry = makeAudit(
        'UPDATE_PLAN',
        'plan',
        target.id,
        `${target.name} Plan`,
        oldValue,
        newValue,
        reason,
      );

      set((state) => ({
        plans: state.plans.map((p) => (p.id === planId ? updated : p)),
        auditLogs: [entry, ...state.auditLogs],
      }));
    },

    toggleAdminActive: (adminId, reason) => {
      const stateNow = get();
      const target = stateNow.admins.find((a) => a.id === adminId);
      if (!target) return { ok: false, error: 'Admin account not found.' };
      const nextActive = !target.active;

      if (
        !nextActive &&
        target.active &&
        target.role === 'super_admin' &&
        countActiveSuperAdmins(stateNow.admins) <= 1
      ) {
        return {
          ok: false,
          error:
            'Cannot disable the last active Super Admin. Assign another active Super Admin first.',
        };
      }

      const entry = makeAudit(
        nextActive ? 'ACTIVATE_ADMIN' : 'DEACTIVATE_ADMIN',
        'admin',
        target.id,
        target.name,
        target.active ? 'active' : 'inactive',
        nextActive ? 'active' : 'inactive',
        reason,
      );

      set((state) => ({
        admins: state.admins.map((a) =>
          a.id === adminId ? { ...a, active: nextActive } : a,
        ),
        auditLogs: [entry, ...state.auditLogs],
      }));
      return { ok: true };
    },

    changeAdminRole: (adminId, nextRole, reason) => {
      const stateNow = get();
      const target = stateNow.admins.find((a) => a.id === adminId);
      if (!target) return { ok: false, error: 'Admin account not found.' };
      if (target.role === nextRole) return { ok: true };

      if (
        target.active &&
        target.role === 'super_admin' &&
        nextRole !== 'super_admin' &&
        countActiveSuperAdmins(stateNow.admins) <= 1
      ) {
        return {
          ok: false,
          error:
            'Cannot demote the last active Super Admin. Promote another active admin to Super Admin first.',
        };
      }

      const entry = makeAudit(
        'CHANGE_ADMIN_ROLE',
        'admin',
        target.id,
        target.name,
        target.role,
        nextRole,
        reason,
      );

      set((state) => ({
        admins: state.admins.map((a) =>
          a.id === adminId ? { ...a, role: nextRole } : a,
        ),
        auditLogs: [entry, ...state.auditLogs],
      }));
      return { ok: true };
    },

    removeAdmin: (adminId, reason) => {
      const stateNow = get();
      const target = stateNow.admins.find((a) => a.id === adminId);
      if (!target) return { ok: false, error: 'Admin account not found.' };

      if (
        target.active &&
        target.role === 'super_admin' &&
        countActiveSuperAdmins(stateNow.admins) <= 1
      ) {
        return {
          ok: false,
          error:
            'Cannot remove the last active Super Admin. Assign another active Super Admin first.',
        };
      }

      const entry = makeAudit(
        'REMOVE_ADMIN',
        'admin',
        target.id,
        target.name,
        `${target.email} (${target.role}, ${target.active ? 'active' : 'disabled'})`,
        'removed',
        reason,
      );

      set((state) => {
        const remaining = state.admins.filter((a) => a.id !== adminId);
        const nextCurrentId =
          state.currentAdminId === adminId && remaining.length > 0
            ? (remaining.find((a) => a.active)?.id ?? remaining[0].id)
            : state.currentAdminId;
        return {
          admins: remaining,
          currentAdminId: nextCurrentId,
          auditLogs: [entry, ...state.auditLogs],
        };
      });
      return { ok: true };
    },

    inviteAdminByEmail: (email, role, reason) => {
      const normalized = email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
        return { ok: false, error: 'Enter a valid email address.' };
      }
      const actor = getActor();
      const stateNow = get();
      const existingAdmin = stateNow.admins.find(
        (a) => a.email.toLowerCase() === normalized,
      );

      if (existingAdmin) {
        if (
          existingAdmin.active &&
          existingAdmin.role === 'super_admin' &&
          role !== 'super_admin' &&
          countActiveSuperAdmins(stateNow.admins) <= 1
        ) {
          return {
            ok: false,
            error:
              'Cannot demote the last active Super Admin. Promote another active admin to Super Admin first.',
          };
        }

        const entry = makeAudit(
          'ASSIGN_ADMIN_ROLE',
          'admin',
          existingAdmin.id,
          existingAdmin.name,
          `${existingAdmin.email} (${existingAdmin.role})`,
          `${existingAdmin.email} (${role}, active)`,
          reason,
        );

        set((state) => ({
          admins: state.admins.map((a) =>
            a.id === existingAdmin.id ? { ...a, role, active: true } : a,
          ),
          auditLogs: [entry, ...state.auditLogs],
        }));
        return { ok: true, mode: 'assigned_existing' };
      }

      const existingInvite = stateNow.pendingInvites.find(
        (inv) => inv.email.toLowerCase() === normalized && !inv.claimed,
      );

      const invite: PendingInvite = existingInvite
        ? { ...existingInvite, role, addedBy: actor.name }
        : {
            id: makeId('INV'),
            email: normalized,
            role,
            addedBy: actor.name,
            createdAt: new Date().toISOString(),
            claimed: false,
          };

      const entry = makeAudit(
        'INVITE_ADMIN_EMAIL',
        'admin',
        invite.id,
        normalized,
        existingInvite ? `${existingInvite.role} (pending)` : 'none',
        `${role} (pending — applies on verified login, 2FA required)`,
        reason,
      );

      set((state) => ({
        pendingInvites: existingInvite
          ? state.pendingInvites.map((inv) =>
              inv.id === existingInvite.id ? invite : inv,
            )
          : [invite, ...state.pendingInvites],
        auditLogs: [entry, ...state.auditLogs],
      }));
      return { ok: true, mode: 'pending_invite' };
    },

    addAdmin: (input, reason) => {
      const newAdmin: AdminUser = {
        id: makeId('adm'),
        name: input.name.trim(),
        email: input.email.trim().toLowerCase(),
        role: input.role,
        mfaEnabled: true,
        active: true,
        lastActiveAt: new Date().toISOString(),
      };

      const entry = makeAudit(
        'ADD_ADMIN',
        'admin',
        newAdmin.id,
        newAdmin.name,
        'none',
        `${newAdmin.email} (${newAdmin.role}, TOTP 2FA mandatory)`,
        reason,
      );

      set((state) => ({
        admins: [...state.admins, newAdmin],
        auditLogs: [entry, ...state.auditLogs],
      }));
    },
  };
});
