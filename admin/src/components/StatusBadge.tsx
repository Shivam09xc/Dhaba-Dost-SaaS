import type { PaymentStatus, SubscriptionStatus } from '../types';
import { STATUS_META } from '../lib/format';

export function SubscriptionStatusBadge({ status }: { status: SubscriptionStatus }) {
  const meta = STATUS_META[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${meta.badgeClass}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} aria-hidden="true" />
      {meta.label}
    </span>
  );
}

const PAYMENT_STATUS_CLASSES: Record<PaymentStatus, { label: string; cls: string }> = {
  verified: {
    label: 'Verified',
    cls: 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]',
  },
  pending: {
    label: 'Pending',
    cls: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
  },
  failed: {
    label: 'Failed',
    cls: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
  },
  refunded: {
    label: 'Refunded',
    cls: 'bg-[#F5F5F4] text-[#57534E] border-[#D6D3D1]',
  },
};

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  const meta = PAYMENT_STATUS_CLASSES[status];
  return (
    <span
      className={`inline-flex items-center rounded border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${meta.cls}`}
    >
      {meta.label}
    </span>
  );
}
