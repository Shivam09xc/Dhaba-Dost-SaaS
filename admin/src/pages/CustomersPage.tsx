import { useMemo, useState } from 'react';
import { Filter, Search } from 'lucide-react';
import { useAdminStore } from '../store/useAdminStore';
import { daysUntil, formatRupees } from '../lib/format';
import type { PlanCode, SubscriptionStatus } from '../types';
import { SubscriptionStatusBadge } from '../components/StatusBadge';

interface CustomersPageProps {
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  onOpenCustomer: (customerId: string) => void;
}

const STATUS_OPTIONS: Array<{ value: SubscriptionStatus | 'all'; label: string }> = [
  { value: 'all', label: 'All Statuses' },
  { value: 'active', label: 'Active' },
  { value: 'trial', label: 'Trial' },
  { value: 'free_grant', label: 'Free Grant' },
  { value: 'past_due', label: 'Past Due' },
  { value: 'read_only', label: 'Read-only' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'suspended', label: 'Suspended' },
];

export function CustomersPage({
  searchQuery,
  onSearchQueryChange,
  onOpenCustomer,
}: CustomersPageProps) {
  const customers = useAdminStore((s) => s.customers);
  const plans = useAdminStore((s) => s.plans);
  const [planFilter, setPlanFilter] = useState<PlanCode | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<SubscriptionStatus | 'all'>('all');

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return customers.filter((c) => {
      if (planFilter !== 'all' && c.planCode !== planFilter) return false;
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.id.toLowerCase().includes(q) ||
        c.dhabaName.toLowerCase().includes(q) ||
        c.ownerName.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q)
      );
    });
  }, [customers, planFilter, statusFilter, searchQuery]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-[#1C1917]">Customers</h1>
        <p className="text-sm text-[#57534E]">
          Click any dhaba row to manage plans, grants, trials, or manual UPI payments.
        </p>
      </div>

      {/* Filters */}
      <div className="rounded-md border border-[#E7E5E4] bg-white p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-6">
            <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-[#57534E]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="Filter by ID (DD-1001), dhaba name, owner, phone, city..."
              aria-label="Filter customers"
              className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-[#FAFAF9] pl-9 pr-3 text-sm text-[#1C1917] placeholder:text-[#78716C] focus:border-[#C2410C] focus:bg-white"
            />
          </div>

          <div className="md:col-span-3">
            <label htmlFor="plan-filter" className="sr-only">
              Filter by plan
            </label>
            <div className="relative flex items-center">
              <Filter className="pointer-events-none absolute left-3 h-4 w-4 text-[#57534E]" />
              <select
                id="plan-filter"
                value={planFilter}
                onChange={(e) => setPlanFilter(e.target.value as PlanCode | 'all')}
                className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-white pl-9 pr-3 text-sm font-medium text-[#1C1917]"
              >
                <option value="all">All Plans</option>
                {plans.map((p) => (
                  <option key={p.id} value={p.code}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="status-filter" className="sr-only">
              Filter by status
            </label>
            <select
              id="status-filter"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as SubscriptionStatus | 'all')
              }
              className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-white px-3 text-sm font-medium text-[#1C1917]"
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between text-xs text-[#57534E]">
          <span className="tabular-nums">
            Showing {filtered.length} of {customers.length} customers
          </span>
          {(searchQuery || planFilter !== 'all' || statusFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                onSearchQueryChange('');
                setPlanFilter('all');
                setStatusFilter('all');
              }}
              className="font-semibold text-[#C2410C] hover:underline"
            >
              Reset filters
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-md border border-[#E7E5E4] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#E7E5E4] bg-[#FAFAF9] text-xs font-semibold text-[#57534E] uppercase">
                <th className="px-4 py-3">Dhaba Name</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Plan</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Days Left</th>
                <th className="px-4 py-3 text-right">Monthly ₹</th>
                <th className="px-4 py-3 text-right">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E5E4]">
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-10 text-center text-sm text-[#57534E]"
                  >
                    No customers match your search or filters.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => {
                  const left = daysUntil(c.periodEnd);
                  const plan = plans.find((p) => p.code === c.planCode);
                  return (
                    <tr
                      key={c.id}
                      onClick={() => onOpenCustomer(c.id)}
                      className="cursor-pointer hover:bg-[#FFF7ED]/50"
                    >
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#1C1917]">
                          {c.dhabaName}
                        </div>
                        <div className="text-xs text-[#57534E]">
                          {c.id} • {c.ownerName} • {c.city}
                        </div>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-[#57534E]">
                        {c.phone}
                      </td>
                      <td className="px-4 py-3 font-semibold text-[#1C1917]">
                        {plan?.name ?? c.planCode}
                      </td>
                      <td className="px-4 py-3">
                        <SubscriptionStatusBadge status={c.status} />
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-semibold tabular-nums ${
                          left < 0
                            ? 'text-[#B91C1C]'
                            : left <= 7
                              ? 'text-[#B45309]'
                              : 'text-[#1C1917]'
                        }`}
                      >
                        {left < 0 ? `${Math.abs(left)}d ago` : `${left}d`}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#1C1917]">
                        {formatRupees(c.monthlyPricePaise)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenCustomer(c.id);
                          }}
                          className="inline-flex min-h-[44px] items-center rounded border border-[#D6D3D1] bg-white px-3 text-xs font-semibold text-[#1C1917] hover:bg-[#F5F5F4]"
                        >
                          Open
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
