import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  IndianRupee,
  XCircle,
} from 'lucide-react';
import { useAdminStore } from '../store/useAdminStore';
import { canPerformAdminAction } from '../lib/permissions';
import {
  exportPaymentsCsv,
  formatDateTime,
  formatRupees,
} from '../lib/format';
import type { PaymentMethod, PaymentRecord, PaymentStatus } from '../types';
import { PaymentStatusBadge } from '../components/StatusBadge';
import { ActionModal } from '../components/ActionModal';

interface PaymentsPageProps {
  onOpenCustomer: (customerId: string) => void;
}

export function PaymentsPage({ onOpenCustomer }: PaymentsPageProps) {
  const payments = useAdminStore((s) => s.payments);
  const currentAdmin = useAdminStore((s) => s.currentAdmin);
  const mutating = useAdminStore((s) => s.mutating);
  const approvePendingPayment = useAdminStore((s) => s.approvePendingPayment);
  const rejectPendingPayment = useAdminStore((s) => s.rejectPendingPayment);

  const [methodFilter, setMethodFilter] = useState<PaymentMethod | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<PaymentStatus | 'all'>('all');

  const [reviewingPayment, setReviewingPayment] = useState<PaymentRecord | null>(null);
  const [reviewAction, setReviewAction] = useState<'approve' | 'reject' | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const canReviewPayments = canPerformAdminAction(currentAdmin?.role, 'approve_payment');

  const pendingCount = useMemo(
    () => payments.filter((p) => p.verificationState === 'verification_pending').length,
    [payments],
  );

  const filtered = useMemo(() => {
    return payments.filter((p) => {
      if (methodFilter !== 'all' && p.method !== methodFilter) return false;
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      return true;
    });
  }, [payments, methodFilter, statusFilter]);

  const totalVerifiedPaise = useMemo(() => {
    return filtered
      .filter((p) => p.status === 'verified')
      .reduce((sum, p) => sum + p.amountPaise, 0);
  }, [filtered]);

  const handleConfirmReview = async (reason: string) => {
    if (!reviewingPayment || !reviewAction || mutating) return;
    setFeedback(null);

    const payment = reviewingPayment;
    const action = reviewAction;
    setReviewingPayment(null);
    setReviewAction(null);

    const result =
      action === 'approve'
        ? await approvePendingPayment(payment.id, reason)
        : await rejectPendingPayment(payment.id, reason);

    if (!result.ok) {
      setFeedback({
        tone: 'error',
        text: result.error ?? 'Could not update payment status.',
      });
      return;
    }

    if (result.alreadyProcessed) {
      setFeedback({
        tone: 'success',
        text: `Already processed earlier (safe idempotent retry): ${payment.dhabaName} (${payment.reference}).`,
      });
      return;
    }

    setFeedback({
      tone: 'success',
      text:
        action === 'approve'
          ? `Approved ${formatRupees(payment.amountPaise)} for ${payment.dhabaName} — plan activated atomically.`
          : `Rejected payment ${payment.reference} for ${payment.dhabaName}. Plan was not activated.`,
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-[#1C1917]">Payments</h1>
          <p className="text-sm text-[#57534E]">
            Razorpay auto-debits and manual UPI QR UTR verification queue.
          </p>
        </div>
        <button
          type="button"
          onClick={() => exportPaymentsCsv(filtered)}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded bg-[#C2410C] px-4 text-sm font-semibold text-white hover:bg-[#9A3412]"
        >
          <Download className="h-4 w-4" />
          <span>Export CSV ({filtered.length})</span>
        </button>
      </div>

      {pendingCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-sm text-[#B45309]">
          <div className="flex items-center gap-2 font-semibold">
            <Clock className="h-4 w-4 shrink-0" />
            <span>
              {pendingCount} UPI payment{pendingCount === 1 ? '' : 's'} waiting for bank statement verification
            </span>
          </div>
          <button
            type="button"
            onClick={() => setStatusFilter('pending')}
            className="inline-flex min-h-[36px] items-center rounded border border-[#FDE68A] bg-white px-3 text-xs font-semibold text-[#B45309] hover:bg-[#FEF3C7]"
          >
            Show Pending Queue
          </button>
        </div>
      )}

      {feedback && (
        <div
          role={feedback.tone === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2 rounded-md border px-4 py-3 text-sm font-medium ${
            feedback.tone === 'error'
              ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
              : 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
          }`}
        >
          {feedback.tone === 'error' ? (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Filters + Verified Total */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-[#E7E5E4] bg-white p-3 lg:col-span-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Payment method filter">
            {(
              [
                { value: 'all', label: 'All Methods' },
                { value: 'razorpay', label: 'Razorpay' },
                { value: 'manual_upi', label: 'Manual UPI' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setMethodFilter(opt.value)}
                className={`min-h-[44px] rounded border px-3 text-sm font-semibold ${
                  methodFilter === opt.value
                    ? 'border-[#C2410C] bg-[#FFF7ED] text-[#C2410C]'
                    : 'border-[#E7E5E4] bg-white text-[#57534E] hover:bg-[#F5F5F4]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="ml-auto">
            <label htmlFor="payment-status-filter" className="sr-only">
              Filter by status
            </label>
            <select
              id="payment-status-filter"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as PaymentStatus | 'all')
              }
              className="min-h-[44px] rounded border border-[#D6D3D1] bg-white px-3 text-sm font-medium text-[#1C1917]"
            >
              <option value="all">All Statuses</option>
              <option value="pending">Pending Verification ({pendingCount})</option>
              <option value="verified">Verified / Approved</option>
              <option value="failed">Failed / Rejected</option>
              <option value="refunded">Refunded</option>
            </select>
          </div>
        </div>

        <div className="rounded-md border border-[#BBF7D0] bg-[#F0FDF4] p-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#15803D] uppercase">
            <IndianRupee className="h-3.5 w-3.5" />
            <span>Total Verified ₹</span>
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[#15803D]">
            {formatRupees(totalVerifiedPaise)}
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-md border border-[#E7E5E4] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#E7E5E4] bg-[#FAFAF9] text-xs font-semibold text-[#57534E] uppercase">
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Dhaba</th>
                <th className="px-4 py-3">Plan</th>
                <th className="px-4 py-3">Method</th>
                <th className="px-4 py-3">UTR / Reference</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3 text-right">Review</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E5E4]">
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-4 py-10 text-center text-sm text-[#57534E]"
                  >
                    No payment records match the selected filters.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => {
                  const isPendingReview =
                    p.verificationState === 'verification_pending' || p.status === 'pending';
                  return (
                    <tr key={p.id} className="hover:bg-[#FAFAF9]">
                      <td className="px-4 py-3 text-xs text-[#57534E] whitespace-nowrap">
                        {formatDateTime(p.paidAt)}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => onOpenCustomer(p.customerId)}
                          className="text-left font-semibold text-[#C2410C] hover:underline"
                        >
                          {p.dhabaName}
                        </button>
                        <div className="text-xs text-[#57534E]">
                          By {p.recordedBy}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium uppercase">{p.planCode}</div>
                        <div className="text-xs text-[#57534E]">
                          {p.billingCycle === 'yearly' ? 'Yearly' : 'Monthly'}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-medium text-[#1C1917]">
                        {p.method === 'razorpay' ? 'Razorpay' : 'Manual UPI'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-mono text-xs font-semibold text-[#1C1917]">
                          {p.utr || p.reference}
                        </div>
                        {p.note && (
                          <div className="text-xs text-[#57534E]">{p.note}</div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <PaymentStatusBadge status={p.status} />
                        {p.verificationState && (
                          <div className="mt-1 text-[11px] font-medium text-[#57534E]">
                            {p.verificationState}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#1C1917]">
                        {formatRupees(p.amountPaise)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {isPendingReview ? (
                          canReviewPayments ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={mutating}
                                onClick={() => {
                                  setReviewingPayment(p);
                                  setReviewAction('approve');
                                }}
                                className="inline-flex min-h-[38px] items-center gap-1 rounded bg-[#15803D] px-2.5 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Approve</span>
                              </button>
                              <button
                                type="button"
                                disabled={mutating}
                                onClick={() => {
                                  setReviewingPayment(p);
                                  setReviewAction('reject');
                                }}
                                className="inline-flex min-h-[38px] items-center gap-1 rounded border border-[#FECACA] bg-[#FEF2F2] px-2.5 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEE2E2] disabled:opacity-60"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                <span>Reject</span>
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs font-medium text-[#78716C]">
                              Super Admin only
                            </span>
                          )
                        ) : (
                          <span className="text-xs text-[#78716C]">Reviewed</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Approve / Reject Modal */}
      <ActionModal
        open={reviewingPayment !== null && reviewAction !== null}
        title={
          reviewingPayment
            ? reviewAction === 'approve'
              ? `Approve UPI Payment — ${reviewingPayment.dhabaName}`
              : `Reject UPI Payment — ${reviewingPayment.dhabaName}`
            : ''
        }
        subtitle={
          reviewingPayment
            ? `UTR: ${reviewingPayment.utr || reviewingPayment.reference} • ${formatRupees(reviewingPayment.amountPaise)} (${reviewingPayment.planCode.toUpperCase()} ${reviewingPayment.billingCycle ?? 'monthly'})`
            : undefined
        }
        tone={reviewAction === 'approve' ? 'success' : 'danger'}
        confirmLabel={reviewAction === 'approve' ? 'Approve & Activate Plan' : 'Reject Payment'}
        reasonPlaceholder={
          reviewAction === 'approve'
            ? 'e.g. Verified ₹399 UTR on HDFC statement'
            : 'e.g. UTR not found on bank statement / amount mismatch'
        }
        oldPreview={
          reviewingPayment
            ? `verification_pending (${reviewingPayment.planCode.toUpperCase()})`
            : ''
        }
        newPreview={
          reviewingPayment
            ? reviewAction === 'approve'
              ? `approved & active (${reviewingPayment.planCode.toUpperCase()}, +${reviewingPayment.billingCycle === 'yearly' ? 365 : 30}d)`
              : 'rejected (plan NOT activated)'
            : ''
        }
        onConfirm={(reason) => {
          void handleConfirmReview(reason);
        }}
        onClose={() => {
          setReviewingPayment(null);
          setReviewAction(null);
        }}
      />
    </div>
  );
}
