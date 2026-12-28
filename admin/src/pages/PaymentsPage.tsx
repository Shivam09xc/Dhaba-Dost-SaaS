import { useMemo, useState } from 'react';
import { Download, IndianRupee } from 'lucide-react';
import { useAdminStore } from '../store/useAdminStore';
import {
  exportPaymentsCsv,
  formatDateTime,
  formatRupees,
} from '../lib/format';
import type { PaymentMethod, PaymentStatus } from '../types';
import { PaymentStatusBadge } from '../components/StatusBadge';

interface PaymentsPageProps {
  onOpenCustomer: (customerId: string) => void;
}

export function PaymentsPage({ onOpenCustomer }: PaymentsPageProps) {
  const payments = useAdminStore((s) => s.payments);
  const [methodFilter, setMethodFilter] = useState<PaymentMethod | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<PaymentStatus | 'all'>('all');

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

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-[#1C1917]">Payments</h1>
          <p className="text-sm text-[#57534E]">
            All Razorpay auto-debits and manually verified UPI settlements.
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
              <option value="verified">Verified</option>
              <option value="pending">Pending</option>
              <option value="failed">Failed</option>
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
          <table className="w-full min-w-[780px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#E7E5E4] bg-[#FAFAF9] text-xs font-semibold text-[#57534E] uppercase">
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Dhaba</th>
                <th className="px-4 py-3">Plan</th>
                <th className="px-4 py-3">Method</th>
                <th className="px-4 py-3">Reference</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E5E4]">
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-10 text-center text-sm text-[#57534E]"
                  >
                    No payment records match the selected filters.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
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
                        {p.customerId} • By {p.recordedBy}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-medium uppercase">
                      {p.planCode}
                    </td>
                    <td className="px-4 py-3 font-medium text-[#1C1917]">
                      {p.method === 'razorpay' ? 'Razorpay' : 'Manual UPI'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-mono text-xs text-[#1C1917]">
                        {p.reference}
                      </div>
                      <div className="text-xs text-[#57534E]">{p.note}</div>
                    </td>
                    <td className="px-4 py-3">
                      <PaymentStatusBadge status={p.status} />
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#1C1917]">
                      {formatRupees(p.amountPaise)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
