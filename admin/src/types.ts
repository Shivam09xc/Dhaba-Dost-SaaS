export type PlanCode = 'free' | 'basic' | 'pro' | 'hotel';

export interface Plan {
  id: string;
  code: PlanCode;
  name: string;
  pricePaise: number;
  maxUsers: number;
  maxBillsPerDay: number;
  features: string[];
  active: boolean;
  updatedAt: string;
}

export type SubscriptionStatus =
  | 'active'
  | 'trial'
  | 'past_due'
  | 'cancelled'
  | 'free_grant'
  | 'suspended'
  | 'read_only';

export type PaymentMethod = 'razorpay' | 'manual_upi';
export type PaymentStatus = 'verified' | 'pending' | 'failed' | 'refunded';

export interface FreeGrant {
  id: string;
  planCode: PlanCode;
  startsAt: string;
  endsAt: string;
  reason: string;
  grantedBy: string;
}

export interface CustomerEvent {
  id: string;
  timestamp: string;
  title: string;
  detail: string;
  actor: string;
  tone: 'neutral' | 'success' | 'warning' | 'danger';
}

export interface CustomerRecord {
  id: string;
  dhabaName: string;
  ownerName: string;
  phone: string;
  city: string;
  state: string;
  planCode: PlanCode;
  status: SubscriptionStatus;
  periodStart: string;
  periodEnd: string;
  cancelAtPeriodEnd: boolean;
  monthlyPricePaise: number;
  activeDevices: number;
  billsLast30Days: number;
  freeGrant: FreeGrant | null;
  createdAt: string;
  timeline: CustomerEvent[];
}

export type PaymentVerificationState =
  | 'pending'
  | 'verification_pending'
  | 'provisional'
  | 'confirmed'
  | 'approved'
  | 'manual_review'
  | 'rejected'
  | 'revoked';

export interface PaymentRecord {
  id: string;
  customerId: string;
  dhabaName: string;
  planCode: PlanCode;
  billingCycle?: 'monthly' | 'yearly';
  amountPaise: number;
  method: PaymentMethod;
  status: PaymentStatus;
  verificationState?: PaymentVerificationState;
  utr?: string | null;
  reference: string;
  note: string;
  reviewReason?: string | null;
  approvedAt?: string | null;
  approvedBy?: string | null;
  paidAt: string;
  createdAt?: string;
  recordedBy: string;
}

export type AdminRole = 'super_admin' | 'support' | 'viewer' | 'finance';

export type LeadStatus =
  | 'signed_up'
  | 'viewed_plans'
  | 'payment_pending'
  | 'paid'
  | 'expired';

export type LeadSource = 'google' | 'email_otp' | 'pricing';

export interface LeadRecord {
  id: string;
  name: string;
  email: string;
  phone: string;
  dhabaName: string;
  city: string;
  source: LeadSource;
  status: LeadStatus;
  signedUpAt: string;
  lastLoginAt: string;
  followUpDate: string;
  notes: string;
}

export interface PendingInvite {
  id: string;
  email: string;
  role: AdminRole;
  addedBy: string;
  createdAt: string;
  claimed: boolean;
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  mfaEnabled: boolean;
  active: boolean;
  lastActiveAt: string;
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  actorId: string;
  actorName: string;
  actorRole: AdminRole;
  action: string;
  targetType: 'customer' | 'plan' | 'payment' | 'admin' | 'lead';
  targetId: string;
  targetLabel: string;
  oldValue: string;
  newValue: string;
  reason: string;
}

export interface EntitlementResult {
  accessLevel: 'full' | 'limited' | 'read_only' | 'blocked';
  effectivePlanCode: PlanCode;
  canCreateBills: boolean;
  canExportData: boolean;
  maxUsers: number;
  maxBillsPerDay: number;
  bannerTone: 'success' | 'warning' | 'danger' | 'neutral';
  summary: string;
}

export type NavSection =
  | 'dashboard'
  | 'leads'
  | 'customers'
  | 'plans'
  | 'payments'
  | 'audit'
  | 'admins';
