import {
  AlertCircle,
  ArrowRight,
  Clock,
  Gift,
  IndianRupee,
  ShieldAlert,
  Store,
} from 'lucide-react';
import { useAdminStore } from '../store/useAdminStore';
import {
  daysUntil,
  formatDate,
  formatDateTime,
  formatRupees,
} from '../lib/format';
import { SubscriptionStatusBadge } from '../components/StatusBadge';

interface DashboardPageProps {
  onOpenCustomer: (customerId: string) => void;
  onViewAllCustomers: () => void;
  onViewAuditLog: () => void;
}

export function DashboardPage({
  onOpenCustomer,
  onViewAllCustomers,
  onViewAuditLog,
}: DashboardPageProps) {
  const customers = useAdminStore((s) => s.customers);
  const auditLogs = useAdminStore((s) => s.auditLogs);

  const activeCount = customers.filter((c) => c.status === 'active').length;
  const trialCount = customers.filter((c) => c.status === 'trial').length;
  const freeGrantCount = customers.filter((c) => c.status === 'free_grant').length;
  const cancelledOrReadOnlyCount = customers.filter(
    (c) =>
      c.status === 'cancelled' ||
      c.status === 'read_only' ||
      c.status === 'suspended',
  ).length;

  const expiringSoon = customers
    .filter((c) => {
      const d = daysUntil(c.periodEnd);
      return (
        (c.status === 'active' ||
          c.status === 'trial' ||
          c.status === 'free_grant' ||
          c.status === 'past_due') &&
        d <= 7
      );
    })
    .sort((a, b) => daysUntil(a.periodEnd) - daysUntil(b.periodEnd));

  const mrrPaise = customers.reduce((sum, c) => {
    if (c.status === 'active' || c.status === 'past_due') {
      return sum + c.monthlyPricePaise;
    }
    return sum;
  }, 0);

  const kpis = [
    {
      label: 'Active Paid',
      value: String(activeCount),
      note: 'Paying & synced',
      icon: Store,
      tone: 'text-[#15803D]',
    },
    {
      label: 'On Trial',
      value: String(trialCount),
      note: '14-day evaluation',
      icon: Clock,
      tone: 'text-[#C2410C]',
    },
    {
      label: 'Free Grants',
      value: String(freeGrantCount),
      note: 'Complimentary access',
      icon: Gift,
      tone: 'text-[#15803D]',
    },
    {
      label: 'Expiring Soon',
      value: String(expiringSoon.length),
      note: 'Within 7 days or overdue',
      icon: AlertCircle,
      tone: expiringSoon.length > 0 ? 'text-[#B45309]' : 'text-[#57534E]',
    },
    {
      label: 'Cancelled / Read-only',
      value: String(cancelledOrReadOnlyCount),
      note: 'Includes suspended',
      icon: ShieldAlert,
      tone: 'text-[#B91C1C]',
    },
    {
      label: 'Monthly Revenue (MRR)',
      value: formatRupees(mrrPaise),
      note: 'Active + grace subscriptions',
      icon: IndianRupee,
      tone: 'text-[#1C1917]',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-[#1C1917]">Dashboard</h1>
          <p className="text-sm text-[#57534E]">
            Live snapshot of Dhaba Dost subscriptions, renewals, and admin actions.
          </p>
        </div>
        <button
          type="button"
          onClick={onViewAllCustomers}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded bg-[#C2410C] px-4 text-sm font-semibold text-white hover:bg-[#9A3412]"
        >
          <span>View All Customers</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {/* KPI Grid */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="rounded-md border border-[#E7E5E4] bg-white p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold tracking-wide text-[#57534E] uppercase">
                  {kpi.label}
                </span>
                <Icon className={`h-4 w-4 ${kpi.tone}`} />
              </div>
              <div
                className={`mt-2 text-2xl font-bold tabular-nums ${kpi.tone}`}
              >
                {kpi.value}
              </div>
              <div className="mt-1 text-xs text-[#57534E]">{kpi.note}</div>
            </div>
          );
        })}
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Expiring Soon Table */}
        <section className="rounded-md border border-[#E7E5E4] bg-white xl:col-span-2">
          <div className="flex items-center justify-between border-b border-[#E7E5E4] px-4 py-3">
            <div>
              <h2 className="text-base font-bold text-[#1C1917]">
                Expiring Soon &amp; Overdue
              </h2>
              <p className="text-xs text-[#57534E]">
                Accounts expiring in 7 days or currently past due.
              </p>
            </div>
            <span className="rounded border border-[#FDE68A] bg-[#FFFBEB] px-2 py-0.5 text-xs font-semibold text-[#B45309] tabular-nums">
              {expiringSoon.length} accounts
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E7E5E4] bg-[#FAFAF9] text-xs font-semibold text-[#57534E] uppercase">
                  <th className="px-4 py-3">Dhaba</th>
                  <th className="px-4 py-3">Plan</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Period End</th>
                  <th className="px-4 py-3 text-right">Days Left</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E5E4]">
                {expiringSoon.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-8 text-center text-sm text-[#57534E]"
                    >
                      No subscriptions expiring within the next 7 days.
                    </td>
                  </tr>
                ) : (
                  expiringSoon.map((c) => {
                    const left = daysUntil(c.periodEnd);
                    return (
                      <tr key={c.id} className="hover:bg-[#FAFAF9]">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[#1C1917]">
                            {c.dhabaName}
                          </div>
                          <div className="text-xs text-[#57534E]">
                            {c.id} • {c.phone}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-medium uppercase">
                          {c.planCode}
                        </td>
                        <td className="px-4 py-3">
                          <SubscriptionStatusBadge status={c.status} />
                        </td>
                        <td className="px-4 py-3 text-[#57534E]">
                          {formatDate(c.periodEnd)}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-semibold tabular-nums ${
                            left < 0 ? 'text-[#B91C1C]' : 'text-[#B45309]'
                          }`}
                        >
                          {left < 0 ? `${Math.abs(left)}d overdue` : `${left}d`}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => onOpenCustomer(c.id)}
                            className="inline-flex min-h-[44px] items-center rounded border border-[#D6D3D1] bg-white px-3 text-xs font-semibold text-[#1C1917] hover:bg-[#F5F5F4]"
                          >
                            View
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Recent Audit Activity */}
        <section className="rounded-md border border-[#E7E5E4] bg-white">
          <div className="flex items-center justify-between border-b border-[#E7E5E4] px-4 py-3">
            <h2 className="text-base font-bold text-[#1C1917]">
              Recent Audit Activity
            </h2>
            <button
              type="button"
              onClick={onViewAuditLog}
              className="text-xs font-semibold text-[#C2410C] hover:underline"
            >
              View all
            </button>
          </div>
          <ul className="divide-y divide-[#E7E5E4]">
            {auditLogs.slice(0, 6).map((entry) => (
              <li key={entry.id} className="px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded border border-[#E7E5E4] bg-[#FAFAF9] px-1.5 py-0.5 text-[11px] font-semibold text-[#1C1917]">
                    {entry.action}
                  </span>
                  <span className="text-[11px] text-[#57534E]">
                    {formatDateTime(entry.timestamp)}
                  </span>
                </div>
                <div className="mt-1 text-sm font-semibold text-[#1C1917]">
                  {entry.targetLabel}
                </div>
                <div className="mt-0.5 text-xs text-[#57534E]">
                  By {entry.actorName} — {entry.reason}
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
