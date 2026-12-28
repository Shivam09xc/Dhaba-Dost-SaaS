import { useState } from 'react';
import { Check, Edit3, Power } from 'lucide-react';
import { useAdminStore } from '../store/useAdminStore';
import {
  formatDate,
  formatRupees,
  parseRupeesToPaise,
} from '../lib/format';
import type { Plan } from '../types';
import { ActionModal } from '../components/ActionModal';

export function PlansPage() {
  const plans = useAdminStore((s) => s.plans);
  const customers = useAdminStore((s) => s.customers);
  const updatePlan = useAdminStore((s) => s.updatePlan);

  const [editingPlan, setEditingPlan] = useState<Plan | null>(null);
  const [priceRs, setPriceRs] = useState('0');
  const [maxUsers, setMaxUsers] = useState('1');
  const [maxBills, setMaxBills] = useState('25');

  const [togglingPlan, setTogglingPlan] = useState<Plan | null>(null);

  const openEdit = (plan: Plan) => {
    setEditingPlan(plan);
    setPriceRs(String(Math.round(plan.pricePaise / 100)));
    setMaxUsers(String(plan.maxUsers));
    setMaxBills(String(plan.maxBillsPerDay));
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[#1C1917]">Plans &amp; Limits</h1>
        <p className="text-sm text-[#57534E]">
          Prices are entered in ₹ and stored strictly as integer paise. Every edit requires an audit reason.
        </p>
      </div>

      {/* Cards Grid */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {plans.map((plan) => {
          const customerCount = customers.filter(
            (c) => c.planCode === plan.code,
          ).length;
          return (
            <div
              key={plan.id}
              className={`flex flex-col rounded-md border bg-white p-4 ${
                plan.active ? 'border-[#E7E5E4]' : 'border-[#D6D3D1] opacity-80'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-[#1C1917]">
                    {plan.name}
                  </h2>
                  <div className="text-xs font-medium text-[#57534E] uppercase">
                    Code: {plan.code}
                  </div>
                </div>
                <span
                  className={`rounded border px-2 py-0.5 text-xs font-semibold ${
                    plan.active
                      ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                      : 'border-[#D6D3D1] bg-[#F5F5F4] text-[#57534E]'
                  }`}
                >
                  {plan.active ? 'Active' : 'Inactive'}
                </span>
              </div>

              <div className="mt-4">
                <div className="text-2xl font-bold tabular-nums text-[#1C1917]">
                  {formatRupees(plan.pricePaise)}
                  <span className="text-xs font-normal text-[#57534E]">
                    {' '}
                    / month
                  </span>
                </div>
                <div className="text-[11px] text-[#78716C] tabular-nums">
                  {plan.pricePaise.toLocaleString('en-IN')} paise
                </div>
              </div>

              <dl className="mt-4 space-y-1.5 border-t border-[#E7E5E4] pt-3 text-sm">
                <div className="flex justify-between">
                  <dt className="text-[#57534E]">Max Users / Devices</dt>
                  <dd className="font-semibold tabular-nums text-[#1C1917]">
                    {plan.maxUsers}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#57534E]">Bills / Day</dt>
                  <dd className="font-semibold tabular-nums text-[#1C1917]">
                    {plan.maxBillsPerDay.toLocaleString('en-IN')}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#57534E]">Assigned Dhabas</dt>
                  <dd className="font-semibold tabular-nums text-[#C2410C]">
                    {customerCount}
                  </dd>
                </div>
              </dl>

              <ul className="mt-3 flex-1 space-y-1.5 border-t border-[#E7E5E4] pt-3 text-xs text-[#57534E]">
                {plan.features.map((feat) => (
                  <li key={feat} className="flex items-start gap-1.5">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#15803D]" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>

              <div className="mt-4 flex flex-col gap-2 border-t border-[#E7E5E4] pt-3">
                <button
                  type="button"
                  onClick={() => openEdit(plan)}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded bg-[#C2410C] px-3 text-sm font-semibold text-white hover:bg-[#9A3412]"
                >
                  <Edit3 className="h-4 w-4" />
                  <span>Edit Price &amp; Limits</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTogglingPlan(plan)}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded border border-[#D6D3D1] bg-white px-3 text-sm font-semibold text-[#1C1917] hover:bg-[#F5F5F4]"
                >
                  <Power className="h-4 w-4" />
                  <span>{plan.active ? 'Deactivate Plan' : 'Activate Plan'}</span>
                </button>
                <div className="text-center text-[11px] text-[#78716C]">
                  Updated {formatDate(plan.updatedAt)}
                </div>
              </div>
            </div>
          );
        })}
      </section>

      {/* Edit Modal */}
      <ActionModal
        open={editingPlan !== null}
        title={editingPlan ? `Edit ${editingPlan.name} Plan` : 'Edit Plan'}
        subtitle="Changes apply to new renewals and entitlement checks."
        confirmLabel="Save Plan Changes"
        oldPreview={
          editingPlan
            ? `${formatRupees(editingPlan.pricePaise)} | ${editingPlan.maxUsers} users | ${editingPlan.maxBillsPerDay} bills/day`
            : ''
        }
        newPreview={`₹${priceRs || '0'} | ${maxUsers || '0'} users | ${maxBills || '0'} bills/day`}
        validateExtra={() => {
          const p = parseRupeesToPaise(priceRs);
          if (p === null) return 'Enter a valid non-negative price in ₹.';
          if (!Number.isInteger(Number(maxUsers)) || Number(maxUsers) < 1) {
            return 'Max users must be a whole number of at least 1.';
          }
          if (!Number.isInteger(Number(maxBills)) || Number(maxBills) < 1) {
            return 'Max bills/day must be a whole number of at least 1.';
          }
          return null;
        }}
        extraFields={
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-sm font-semibold text-[#1C1917]">
                Price (₹ / mo)
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={priceRs}
                onChange={(e) => setPriceRs(e.target.value)}
                className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-white px-3 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold text-[#1C1917]">
                Max Users
              </label>
              <input
                type="number"
                min={1}
                value={maxUsers}
                onChange={(e) => setMaxUsers(e.target.value)}
                className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-white px-3 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold text-[#1C1917]">
                Bills / Day
              </label>
              <input
                type="number"
                min={1}
                value={maxBills}
                onChange={(e) => setMaxBills(e.target.value)}
                className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-white px-3 text-sm tabular-nums"
              />
            </div>
          </div>
        }
        onConfirm={(reason) => {
          if (!editingPlan) return;
          updatePlan(
            editingPlan.id,
            {
              pricePaise: parseRupeesToPaise(priceRs) ?? editingPlan.pricePaise,
              maxUsers: Number(maxUsers),
              maxBillsPerDay: Number(maxBills),
            },
            reason,
          );
          setEditingPlan(null);
        }}
        onClose={() => setEditingPlan(null)}
      />

      {/* Toggle Active Modal */}
      <ActionModal
        open={togglingPlan !== null}
        title={
          togglingPlan
            ? `${togglingPlan.active ? 'Deactivate' : 'Activate'} ${togglingPlan.name} Plan`
            : ''
        }
        tone={togglingPlan?.active ? 'danger' : 'success'}
        confirmLabel={togglingPlan?.active ? 'Deactivate Plan' : 'Activate Plan'}
        oldPreview={togglingPlan?.active ? 'active (available for signup)' : 'inactive'}
        newPreview={togglingPlan?.active ? 'inactive (hidden from new signups)' : 'active'}
        onConfirm={(reason) => {
          if (!togglingPlan) return;
          updatePlan(togglingPlan.id, { active: !togglingPlan.active }, reason);
          setTogglingPlan(null);
        }}
        onClose={() => setTogglingPlan(null)}
      />
    </div>
  );
}
