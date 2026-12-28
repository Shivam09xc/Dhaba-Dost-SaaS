import type {
  AdminRole,
  CustomerRecord,
  EntitlementResult,
  LeadRecord,
  LeadStatus,
  PaymentRecord,
  Plan,
  SubscriptionStatus,
} from '../types';

export function formatRupees(paise: number): string {
  const rupees = paise / 100;
  const hasDecimals = paise % 100 !== 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  }).format(rupees);
}

export function parseRupeesToPaise(input: string): number | null {
  const cleaned = input.replace(/[₹,\s]/g, '').trim();
  if (!cleaned) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100);
}

export function daysUntil(isoDate: string): number {
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const target = new Date(isoDate);
  const targetUtc = Date.UTC(
    target.getUTCFullYear(),
    target.getUTCMonth(),
    target.getUTCDate(),
  );
  return Math.round((targetUtc - todayUtc) / 86_400_000);
}

export function formatDate(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatDateTime(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

export function computeEntitlement(
  customer: CustomerRecord,
  plans: Plan[],
): EntitlementResult {
  const effectivePlanCode =
    customer.status === 'free_grant' && customer.freeGrant
      ? customer.freeGrant.planCode
      : customer.planCode;
  const plan = plans.find((p) => p.code === effectivePlanCode) ?? plans[0];
  const remaining = daysUntil(customer.periodEnd);

  switch (customer.status) {
    case 'active':
      return {
        accessLevel: 'full',
        effectivePlanCode,
        canCreateBills: true,
        canExportData: true,
        maxUsers: plan.maxUsers,
        maxBillsPerDay: plan.maxBillsPerDay,
        bannerTone: remaining <= 7 ? 'warning' : 'success',
        summary: customer.cancelAtPeriodEnd
          ? `Full access until ${formatDate(customer.periodEnd)} (scheduled cancellation)`
          : remaining <= 7
            ? `Full access — renews/expires in ${Math.max(0, remaining)} day(s)`
            : 'Full POS, billing, and sync access enabled',
      };
    case 'free_grant':
      return {
        accessLevel: 'full',
        effectivePlanCode,
        canCreateBills: true,
        canExportData: true,
        maxUsers: plan.maxUsers,
        maxBillsPerDay: plan.maxBillsPerDay,
        bannerTone: 'success',
        summary: customer.freeGrant
          ? `Complimentary ${plan.name} access until ${formatDate(customer.freeGrant.endsAt)}`
          : `Complimentary ${plan.name} grant active`,
      };
    case 'trial':
      return {
        accessLevel: remaining < 0 ? 'read_only' : 'limited',
        effectivePlanCode,
        canCreateBills: remaining >= 0,
        canExportData: true,
        maxUsers: plan.maxUsers,
        maxBillsPerDay: plan.maxBillsPerDay,
        bannerTone: remaining <= 3 ? 'warning' : 'neutral',
        summary:
          remaining < 0
            ? 'Trial expired — new billing locked until upgraded'
            : `Trial active — ${remaining} day(s) left`,
      };
    case 'past_due':
      return {
        accessLevel: 'limited',
        effectivePlanCode,
        canCreateBills: true,
        canExportData: true,
        maxUsers: plan.maxUsers,
        maxBillsPerDay: plan.maxBillsPerDay,
        bannerTone: 'warning',
        summary: 'Grace period active — payment overdue; prompt owner to settle',
      };
    case 'read_only':
      return {
        accessLevel: 'read_only',
        effectivePlanCode,
        canCreateBills: false,
        canExportData: true,
        maxUsers: 1,
        maxBillsPerDay: 0,
        bannerTone: 'warning',
        summary: 'View & export past bills only; new billing disabled',
      };
    case 'cancelled':
      return {
        accessLevel: 'read_only',
        effectivePlanCode,
        canCreateBills: false,
        canExportData: true,
        maxUsers: 1,
        maxBillsPerDay: 0,
        bannerTone: 'danger',
        summary: 'Subscription cancelled — read-only archive mode',
      };
    case 'suspended':
      return {
        accessLevel: 'blocked',
        effectivePlanCode,
        canCreateBills: false,
        canExportData: false,
        maxUsers: 0,
        maxBillsPerDay: 0,
        bannerTone: 'danger',
        summary: 'Account suspended by admin — all device sync blocked',
      };
  }
}

export const STATUS_META: Record<
  SubscriptionStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  active: {
    label: 'Active',
    badgeClass: 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]',
    dotClass: 'bg-[#15803D]',
  },
  trial: {
    label: 'Trial',
    badgeClass: 'bg-[#FFF7ED] text-[#C2410C] border-[#FED7AA]',
    dotClass: 'bg-[#C2410C]',
  },
  free_grant: {
    label: 'Free Grant',
    badgeClass: 'bg-[#F0FDF4] text-[#15803D] border-[#86EFAC]',
    dotClass: 'bg-[#15803D]',
  },
  past_due: {
    label: 'Past Due',
    badgeClass: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
    dotClass: 'bg-[#B45309]',
  },
  read_only: {
    label: 'Read-only',
    badgeClass: 'bg-[#F5F5F4] text-[#57534E] border-[#D6D3D1]',
    dotClass: 'bg-[#57534E]',
  },
  cancelled: {
    label: 'Cancelled',
    badgeClass: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
    dotClass: 'bg-[#B91C1C]',
  },
  suspended: {
    label: 'Suspended',
    badgeClass: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FCA5A5]',
    dotClass: 'bg-[#B91C1C]',
  },
};

export const ROLE_META: Record<AdminRole, { label: string; badgeClass: string }> = {
  super_admin: {
    label: 'Super Admin',
    badgeClass: 'bg-[#FFF7ED] text-[#C2410C] border-[#FED7AA]',
  },
  support: {
    label: 'Support',
    badgeClass: 'bg-[#F5F5F4] text-[#1C1917] border-[#D6D3D1]',
  },
  viewer: {
    label: 'Viewer (Read-only)',
    badgeClass: 'bg-[#FAFAF9] text-[#57534E] border-[#E7E5E4]',
  },
  finance: {
    label: 'Finance',
    badgeClass: 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]',
  },
};

export const LEAD_STATUS_META: Record<
  LeadStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  signed_up: {
    label: 'Signed up',
    badgeClass: 'bg-[#F5F5F4] text-[#1C1917] border-[#D6D3D1]',
    dotClass: 'bg-[#57534E]',
  },
  viewed_plans: {
    label: 'Viewed plans',
    badgeClass: 'bg-[#FFF7ED] text-[#C2410C] border-[#FED7AA]',
    dotClass: 'bg-[#C2410C]',
  },
  payment_pending: {
    label: 'Payment pending',
    badgeClass: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
    dotClass: 'bg-[#B45309]',
  },
  paid: {
    label: 'Paid',
    badgeClass: 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]',
    dotClass: 'bg-[#15803D]',
  },
  expired: {
    label: 'Expired',
    badgeClass: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
    dotClass: 'bg-[#B91C1C]',
  },
};

function escapeCsvCell(value: string): string {
  const needsQuotes = /[",\n\r]/.test(value);
  const safe = value.replace(/"/g, '""');
  return needsQuotes ? `"${safe}"` : safe;
}

export function exportLeadsCsv(leads: LeadRecord[]): void {
  const header = [
    'Lead ID',
    'Dhaba Name',
    'Owner Name',
    'Email',
    'Phone',
    'City',
    'Source',
    'Status',
    'Signed Up At',
    'Last Login At',
    'Follow-up Date',
    'Notes',
  ];

  const rows = leads.map((l) => [
    l.id,
    l.dhabaName,
    l.name,
    l.email,
    l.phone,
    l.city,
    l.source,
    LEAD_STATUS_META[l.status].label,
    l.signedUpAt,
    l.lastLoginAt,
    l.followUpDate,
    l.notes,
  ]);

  const csv = [header, ...rows]
    .map((row) => row.map((cell) => escapeCsvCell(cell)).join(','))
    .join('\r\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.setAttribute('download', `dhaba-dost-leads-${stamp}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportPaymentsCsv(payments: PaymentRecord[]): void {
  const header = [
    'Payment ID',
    'Customer ID',
    'Dhaba Name',
    'Plan',
    'Amount (INR)',
    'Amount (Paise)',
    'Method',
    'Status',
    'Reference',
    'Paid At',
    'Recorded By',
    'Note',
  ];

  const rows = payments.map((p) => [
    p.id,
    p.customerId,
    p.dhabaName,
    p.planCode.toUpperCase(),
    (p.amountPaise / 100).toFixed(2),
    String(p.amountPaise),
    p.method === 'razorpay' ? 'Razorpay' : 'Manual UPI',
    p.status,
    p.reference,
    p.paidAt,
    p.recordedBy,
    p.note,
  ]);

  const csv = [header, ...rows]
    .map((row) => row.map((cell) => escapeCsvCell(cell)).join(','))
    .join('\r\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.setAttribute('download', `dhaba-dost-payments-${stamp}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
