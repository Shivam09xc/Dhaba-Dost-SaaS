import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  Clock,
  Gift,
  IndianRupee,
  Layers,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useAdminStore } from '../store/useAdminStore';
import {
  computeEntitlement,
  daysUntil,
  formatDate,
  formatDateTime,
  formatRupees,
  parseRupeesToPaise,
} from '../lib/format';
import type { PaymentStatus, PlanCode } from '../types';
import {
  PaymentStatusBadge,
  SubscriptionStatusBadge,
} from '../components/StatusBadge';
import { ActionModal } from '../components/ActionModal';

interface CustomerDetailPageProps {
  customerId: string;
  onBack: () => void;
}

type ModalType =
  | null
  | 'grant_free'
  | 'extend_trial'
  | 'change_plan'
  | 'cancel'
  | 'reactivate'
  | 'suspend'
  | 'manual_upi';

export function CustomerDetailPage({
  customerId,
  onBack,
}: CustomerDetailPageProps) {
  const customers = useAdminStore((s) => s.customers);
  const plans = useAdminStore((s) => s.plans);
  const allPayments = useAdminStore((s) => s.payments);

  const customer = useMemo(
    () => customers.find((c) => c.id === customerId),
    [customers, customerId],
  );
  const payments = useMemo(
    () => allPayments.filter((p) => p.customerId === customerId),
    [allPayments, customerId],
  );

  const grantFreeMembership = useAdminStore((s) => s.grantFreeMembership);
  const extendTrial = useAdminStore((s) => s.extendTrial);
  const changePlan = useAdminStore((s) => s.changePlan);
  const cancelSubscription = useAdminStore((s) => s.cancelSubscription);
  const reactivateCustomer = useAdminStore((s) => s.reactivateCustomer);
  const suspendCustomer = useAdminStore((s) => s.suspendCustomer);
  const recordManualUpiPayment = useAdminStore((s) => s.recordManualUpiPayment);

  const [modal, setModal] = useState<ModalType>(null);

  // Modal form states
  const [grantPlan, setGrantPlan] = useState<PlanCode>('pro');
  const [grantMode, setGrantMode] = useState<'days' | 'date'>('days');
  const [grantDays, setGrantDays] = useState('30');
  const [grantEndDate, setGrantEndDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().slice(0, 10);
  });

  const [trialDays, setTrialDays] = useState('7');
  const [nextPlan, setNextPlan] = useState<PlanCode>('pro');
  const [cancelImmediate, setCancelImmediate] = useState(false);

  const [upiPlan, setUpiPlan] = useState<PlanCode>('pro');
  const [upiAmountRs, setUpiAmountRs] = useState('399');
  const [upiRef, setUpiRef] = useState('');
  const [upiNote, setUpiNote] = useState('');
  const [upiStatus, setUpiStatus] = useState<PaymentStatus>('verified');

  if (!customer) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[44px] items-center gap-2 rounded border border-[#D6D3D1] bg-white px-4 text-sm font-semibold text-[#1C1917]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Customers</span>
        </button>
        <div className="rounded-md border border-[#E7E5E4] bg-white p-8 text-center text-sm text-[#57534E]">
          Customer record not found.
        </div>
      </div>
    );
  }

  const entitlement = computeEntitlement(customer, plans);
  const currentPlan = plans.find((p) => p.code === customer.planCode);
  const left = daysUntil(customer.periodEnd);

  const computedGrantEndIso = () => {
    if (grantMode === 'date') {
      return new Date(`${grantEndDate}T12:00:00Z`).toISOString();
    }
    const d = new Date();
    d.setUTCHours(12, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() + Math.max(1, Number(grantDays) || 30));
    return d.toISOString();
  };

  const entitlementBannerCls =
    entitlement.bannerTone === 'success'
      ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
      : entitlement.bannerTone === 'warning'
        ? 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]'
        : entitlement.bannerTone === 'danger'
          ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
          : 'border-[#E7E5E4] bg-[#FAFAF9] text-[#1C1917]';

  const openModal = (type: ModalType) => {
    if (type === 'grant_free') {
      setGrantPlan(customer.planCode === 'free' ? 'basic' : customer.planCode);
      setGrantDays('30');
    } else if (type === 'extend_trial') {
      setTrialDays('7');
    } else if (type === 'change_plan') {
      setNextPlan(customer.planCode);
    } else if (type === 'cancel') {
      setCancelImmediate(false);
    } else if (type === 'manual_upi') {
      const targetPlan = customer.planCode === 'free' ? 'basic' : customer.planCode;
      const pObj = plans.find((p) => p.code === targetPlan);
      setUpiPlan(targetPlan);
      setUpiAmountRs(String(((pObj?.pricePaise ?? 19900) / 100).toFixed(0)));
      setUpiRef('');
      setUpiNote('');
      setUpiStatus('verified');
    }
    setModal(type);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[#C2410C] hover:underline"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Customers</span>
          </button>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold text-[#1C1917]">
              {customer.dhabaName}
            </h1>
            <SubscriptionStatusBadge status={customer.status} />
          </div>
          <p className="text-sm text-[#57534E]">
            {customer.id} • {customer.ownerName} • {customer.phone} •{' '}
            {customer.city}, {customer.state}
          </p>
        </div>
      </div>

      {/* Plan Summary & Entitlement */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-md border border-[#E7E5E4] bg-white p-4 lg:col-span-2">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <div className="text-xs font-semibold text-[#57534E] uppercase">
                Current Plan
              </div>
              <div className="mt-1 text-lg font-bold text-[#1C1917]">
                {currentPlan?.name ?? customer.planCode}
              </div>
              <div className="text-xs text-[#57534E] tabular-nums">
                {formatRupees(customer.monthlyPricePaise)} / month
              </div>
            </div>
            <div>
              <div className="text-xs font-semibold text-[#57534E] uppercase">
                Days Left
              </div>
              <div
                className={`mt-1 text-lg font-bold tabular-nums ${
                  left < 0
                    ? 'text-[#B91C1C]'
                    : left <= 7
                      ? 'text-[#B45309]'
                      : 'text-[#15803D]'
                }`}
              >
                {left < 0 ? `${Math.abs(left)}d overdue` : `${left} days`}
              </div>
              <div className="text-xs text-[#57534E]">
                Ends {formatDate(customer.periodEnd)}
              </div>
            </div>
            <div>
              <div className="text-xs font-semibold text-[#57534E] uppercase">
                Active Devices
              </div>
              <div className="mt-1 text-lg font-bold tabular-nums text-[#1C1917]">
                {customer.activeDevices} / {entitlement.maxUsers}
              </div>
              <div className="text-xs text-[#57534E]">Limit from plan</div>
            </div>
            <div>
              <div className="text-xs font-semibold text-[#57534E] uppercase">
                Bills (30 Days)
              </div>
              <div className="mt-1 text-lg font-bold tabular-nums text-[#1C1917]">
                {customer.billsLast30Days.toLocaleString('en-IN')}
              </div>
              <div className="text-xs text-[#57534E] tabular-nums">
                Max {entitlement.maxBillsPerDay}/day
              </div>
            </div>
          </div>

          <div
            className={`mt-4 flex flex-col gap-1 rounded border px-3 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between ${entitlementBannerCls}`}
          >
            <div className="flex items-center gap-2 font-semibold">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>
                get_entitlement → {entitlement.accessLevel.toUpperCase()} (
                {entitlement.effectivePlanCode.toUpperCase()})
              </span>
            </div>
            <div className="text-xs font-medium">{entitlement.summary}</div>
          </div>
        </div>

        {/* Free Grant / Cancellation status card */}
        <div className="rounded-md border border-[#E7E5E4] bg-white p-4">
          <div className="text-xs font-semibold text-[#57534E] uppercase">
            Billing Flags
          </div>
          <ul className="mt-3 space-y-2.5 text-sm">
            <li className="flex items-center justify-between">
              <span className="text-[#57534E]">Can Create Bills</span>
              <span
                className={`font-semibold ${
                  entitlement.canCreateBills
                    ? 'text-[#15803D]'
                    : 'text-[#B91C1C]'
                }`}
              >
                {entitlement.canCreateBills ? 'Yes' : 'No'}
              </span>
            </li>
            <li className="flex items-center justify-between">
              <span className="text-[#57534E]">Can Export Data</span>
              <span
                className={`font-semibold ${
                  entitlement.canExportData
                    ? 'text-[#15803D]'
                    : 'text-[#B91C1C]'
                }`}
              >
                {entitlement.canExportData ? 'Yes' : 'No'}
              </span>
            </li>
            <li className="flex items-center justify-between">
              <span className="text-[#57534E]">Cancel at Period End</span>
              <span className="font-semibold text-[#1C1917]">
                {customer.cancelAtPeriodEnd ? 'Scheduled' : 'No'}
              </span>
            </li>
            <li className="flex items-center justify-between">
              <span className="text-[#57534E]">Member Since</span>
              <span className="font-medium text-[#1C1917]">
                {formatDate(customer.createdAt)}
              </span>
            </li>
          </ul>
          {customer.freeGrant && (
            <div className="mt-3 rounded border border-[#BBF7D0] bg-[#F0FDF4] p-2.5 text-xs text-[#15803D]">
              <div className="font-semibold">Active Free Grant</div>
              <div>
                {customer.freeGrant.planCode.toUpperCase()} until{' '}
                {formatDate(customer.freeGrant.endsAt)}
              </div>
              <div className="mt-0.5 text-[#166534]">
                {customer.freeGrant.reason}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Action Buttons (all require reason modal) */}
      <section className="rounded-md border border-[#E7E5E4] bg-white p-4">
        <div className="mb-3">
          <h2 className="text-base font-bold text-[#1C1917]">
            Subscription Actions
          </h2>
          <p className="text-xs text-[#57534E]">
            Every action requires a written reason and is appended to the immutable Audit Log.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => openModal('grant_free')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded bg-[#C2410C] px-4 text-sm font-semibold text-white hover:bg-[#9A3412]"
          >
            <Gift className="h-4 w-4" />
            <span>Grant Free Membership</span>
          </button>
          <button
            type="button"
            onClick={() => openModal('manual_upi')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded border border-[#BBF7D0] bg-[#F0FDF4] px-4 text-sm font-semibold text-[#15803D] hover:bg-[#DCFCE7]"
          >
            <IndianRupee className="h-4 w-4" />
            <span>Manual UPI Payment</span>
          </button>
          <button
            type="button"
            onClick={() => openModal('extend_trial')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded border border-[#D6D3D1] bg-white px-4 text-sm font-semibold text-[#1C1917] hover:bg-[#F5F5F4]"
          >
            <Clock className="h-4 w-4" />
            <span>Extend Trial</span>
          </button>
          <button
            type="button"
            onClick={() => openModal('change_plan')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded border border-[#D6D3D1] bg-white px-4 text-sm font-semibold text-[#1C1917] hover:bg-[#F5F5F4]"
          >
            <Layers className="h-4 w-4" />
            <span>Change Plan</span>
          </button>
          <button
            type="button"
            onClick={() => openModal('reactivate')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded border border-[#D6D3D1] bg-white px-4 text-sm font-semibold text-[#15803D] hover:bg-[#F0FDF4]"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Reactivate</span>
          </button>
          <button
            type="button"
            onClick={() => openModal('cancel')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded border border-[#FECACA] bg-white px-4 text-sm font-semibold text-[#B91C1C] hover:bg-[#FEF2F2]"
          >
            <XCircle className="h-4 w-4" />
            <span>Cancel</span>
          </button>
          <button
            type="button"
            onClick={() => openModal('suspend')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded bg-[#B91C1C] px-4 text-sm font-semibold text-white hover:bg-[#991B1B]"
          >
            <Ban className="h-4 w-4" />
            <span>Suspend</span>
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Payment History */}
        <section className="rounded-md border border-[#E7E5E4] bg-white xl:col-span-2">
          <div className="flex items-center justify-between border-b border-[#E7E5E4] px-4 py-3">
            <h2 className="text-base font-bold text-[#1C1917]">
              Payment History
            </h2>
            <span className="text-xs font-semibold text-[#57534E] tabular-nums">
              {payments.length} record(s)
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E7E5E4] bg-[#FAFAF9] text-xs font-semibold text-[#57534E] uppercase">
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E5E4]">
                {payments.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-8 text-center text-sm text-[#57534E]"
                    >
                      No payments recorded for this customer yet.
                    </td>
                  </tr>
                ) : (
                  payments.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-3 text-[#57534E]">
                        {formatDate(p.paidAt)}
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
        </section>

        {/* Vertical Timeline */}
        <section className="rounded-md border border-[#E7E5E4] bg-white p-4">
          <h2 className="mb-4 text-base font-bold text-[#1C1917]">
            Status &amp; Event Timeline
          </h2>
          <ol className="relative space-y-4 border-l-2 border-[#E7E5E4] pl-4">
            {customer.timeline.map((ev) => {
              const dotCls =
                ev.tone === 'success'
                  ? 'bg-[#15803D]'
                  : ev.tone === 'warning'
                    ? 'bg-[#B45309]'
                    : ev.tone === 'danger'
                      ? 'bg-[#B91C1C]'
                      : 'bg-[#57534E]';
              return (
                <li key={ev.id} className="relative">
                  <span
                    className={`absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white ${dotCls}`}
                    aria-hidden="true"
                  />
                  <div className="text-sm font-semibold text-[#1C1917]">
                    {ev.title}
                  </div>
                  <p className="mt-0.5 text-xs text-[#57534E]">{ev.detail}</p>
                  <div className="mt-1 text-[11px] font-medium text-[#78716C]">
                    {formatDateTime(ev.timestamp)} • {ev.actor}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      </div>

      {/* Modals */}
      <ActionModal
        open={modal === 'grant_free'}
        title="Grant Free Membership"
        subtitle={`Complimentary access for ${customer.dhabaName}`}
        tone="success"
        confirmLabel="Grant Free Access"
        oldPreview={`${customer.status} (${customer.planCode.toUpperCase()}, ends ${formatDate(customer.periodEnd)})`}
        newPreview={`free_grant (${grantPlan.toUpperCase()}, ends ${formatDate(computedGrantEndIso())})`}
        extraFields={
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-sm font-semibold text-[#1C1917]">
                Plan to Grant
              </label>
              <select
                value={grantPlan}
                onChange={(e) => setGrantPlan(e.target.value as PlanCode)}
                className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-white px-3 text-sm"
              >
                {plans
                  .filter((p) => p.code !== 'free')
                  .map((p) => (
                    <option key={p.id} value={p.code}>
                      {p.name} ({formatRupees(p.pricePaise)}/mo value)
                    </option>
                  ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-sm font-semibold text-[#1C1917]">
                  Duration Mode
                </label>
                <select
                  value={grantMode}
                  onChange={(e) =>
                    setGrantMode(e.target.value as 'days' | 'date')
                  }
                  className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-white px-3 text-sm"
                >
                  <option value="days">By Number of Days</option>
                  <option value="date">By End Date</option>
                </select>
              </div>
              {grantMode === 'days' ? (
                <div>
                  <label className="mb-1 block text-sm font-semibold text-[#1C1917]">
                    Days
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={grantDays}
                    onChange={(e) => setGrantDays(e.target.value)}
                    className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-white px-3 text-sm tabular-nums"
                  />
                </div>
              ) : (
                <div>
                  <label className="mb-1 block text-sm font-semibold text-[#1C1917]">
                    End Date
                  </label>
                  <input
                    type="date"
                    value={grantEndDate}
                    onChange={(e) => setGrantEndDate(e.target.value)}
                    className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-white px-3 text-sm"
                  />
                </div>
              )}
            </div>
          </div>
        }
        onConfirm={(reason) => {
          grantFreeMembership(
            customer.id,
            grantPlan,
            computedGrantEndIso(),
            reason,
          );
          setModal(null);
        }}
        onClose={() => setModal(null)}
      />

      <ActionModal
        open={modal === 'extend_trial'}
        title="Extend Trial Period"
        subtitle={customer.dhabaName}
        confirmLabel="Extend Trial"
        oldPreview={`${customer.status} (ends ${formatDate(customer.periodEnd)})`}
        newPreview={`trial (+${Math.max(1, Number(trialDays) || 1)} days)`}
        extraFields={
          <div>
            <label className="mb-1 block text-sm font-semibold text-[#1C1917]">
              Additional Trial Days
            </label>
            <input
              type="number"
              min={1}
              max={60}
              value={trialDays}
              onChange={(e) => setTrialDays(e.target.value)}
              className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-white px-3 text-sm tabular-nums"
            />
          </div>
        }
        onConfirm={(reason) => {
          extendTrial(customer.id, Math.max(1, Number(trialDays) || 7), reason);
          setModal(null);
        }}
        onClose={() => setModal(null)}
      />

      <ActionModal
        open={modal === 'change_plan'}
        title="Change Customer Plan"
        subtitle={customer.dhabaName}
        confirmLabel="Save Plan Change"
        oldPreview={`${customer.planCode.toUpperCase()} (${formatRupees(customer.monthlyPricePaise)}/mo)`}
        newPreview={`${nextPlan.toUpperCase()} (${formatRupees(plans.find((p) => p.code === nextPlan)?.pricePaise ?? 0)}/mo list)`}
        extraFields={
          <div>
            <label className="mb-1 block text-sm font-semibold text-[#1C1917]">
              New Plan
            </label>
            <select
              value={nextPlan}
              onChange={(e) => setNextPlan(e.target.value as PlanCode)}
              className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-white px-3 text-sm"
            >
              {plans.map((p) => (
                <option key={p.id} value={p.code}>
                  {p.name} — {formatRupees(p.pricePaise)}/mo ({p.maxUsers} users)
                </option>
              ))}
            </select>
          </div>
        }
        onConfirm={(reason) => {
          changePlan(customer.id, nextPlan, reason);
          setModal(null);
        }}
        onClose={() => setModal(null)}
      />

      <ActionModal
        open={modal === 'cancel'}
        title="Cancel Subscription"
        subtitle={customer.dhabaName}
        tone="danger"
        confirmLabel={cancelImmediate ? 'Cancel Immediately' : 'Schedule Cancellation'}
        oldPreview={`${customer.status} (cancelAtPeriodEnd=${String(customer.cancelAtPeriodEnd)})`}
        newPreview={
          cancelImmediate
            ? 'cancelled (read-only archive immediately)'
            : `${customer.status} (cancels on ${formatDate(customer.periodEnd)})`
        }
        extraFields={
          <div className="space-y-2">
            <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded border border-[#E7E5E4] px-3 text-sm">
              <input
                type="radio"
                checked={!cancelImmediate}
                onChange={() => setCancelImmediate(false)}
              />
              <span>
                <strong>At period end</strong> ({formatDate(customer.periodEnd)})
              </span>
            </label>
            <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded border border-[#FECACA] bg-[#FEF2F2]/50 px-3 text-sm">
              <input
                type="radio"
                checked={cancelImmediate}
                onChange={() => setCancelImmediate(true)}
              />
              <span>
                <strong>Immediately</strong> (moves to read-only archive now)
              </span>
            </label>
          </div>
        }
        onConfirm={(reason) => {
          cancelSubscription(customer.id, cancelImmediate, reason);
          setModal(null);
        }}
        onClose={() => setModal(null)}
      />

      <ActionModal
        open={modal === 'reactivate'}
        title="Reactivate Subscription"
        subtitle={customer.dhabaName}
        tone="success"
        confirmLabel="Reactivate for 30 Days"
        oldPreview={`${customer.status} (${customer.planCode.toUpperCase()})`}
        newPreview={`active (${customer.planCode.toUpperCase()}, +30 days from today)`}
        onConfirm={(reason) => {
          reactivateCustomer(customer.id, reason);
          setModal(null);
        }}
        onClose={() => setModal(null)}
      />

      <ActionModal
        open={modal === 'suspend'}
        title="Suspend Customer Account"
        subtitle={`Blocks device sync for ${customer.dhabaName}`}
        tone="danger"
        confirmLabel="Suspend Account"
        oldPreview={`${customer.status} (${customer.planCode.toUpperCase()})`}
        newPreview="suspended (all billing & sync blocked)"
        onConfirm={(reason) => {
          suspendCustomer(customer.id, reason);
          setModal(null);
        }}
        onClose={() => setModal(null)}
      />

      <ActionModal
        open={modal === 'manual_upi'}
        title="Record Manual UPI Payment"
        subtitle={`Log offline UPI / bank transfer for ${customer.dhabaName}`}
        tone="success"
        confirmLabel="Save Manual Payment"
        oldPreview={`${customer.status} (${customer.planCode.toUpperCase()})`}
        newPreview={
          upiStatus === 'verified'
            ? `active (${upiPlan.toUpperCase()}) + ₹${upiAmountRs || '0'} manual_upi`
            : `manual_upi ₹${upiAmountRs || '0'} (${upiStatus})`
        }
        validateExtra={() => {
          const paise = parseRupeesToPaise(upiAmountRs);
          if (paise === null || paise <= 0) {
            return 'Enter a valid amount in ₹ greater than 0.';
          }
          if (upiRef.trim().length < 4) {
            return 'Enter a valid UPI UTR / transaction reference.';
          }
          return null;
        }}
        extraFields={
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-sm font-semibold text-[#1C1917]">
                  Plan
                </label>
                <select
                  value={upiPlan}
                  onChange={(e) => {
                    const code = e.target.value as PlanCode;
                    setUpiPlan(code);
                    const p = plans.find((x) => x.code === code);
                    if (p) setUpiAmountRs(String(Math.round(p.pricePaise / 100)));
                  }}
                  className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-white px-3 text-sm"
                >
                  {plans
                    .filter((p) => p.code !== 'free')
                    .map((p) => (
                      <option key={p.id} value={p.code}>
                        {p.name} ({formatRupees(p.pricePaise)})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-sm font-semibold text-[#1C1917]">
                  Amount (₹)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={upiAmountRs}
                  onChange={(e) => setUpiAmountRs(e.target.value)}
                  className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-white px-3 text-sm tabular-nums"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-sm font-semibold text-[#1C1917]">
                  UTR / Reference <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  type="text"
                  value={upiRef}
                  onChange={(e) => setUpiRef(e.target.value)}
                  placeholder="UTR430012345678"
                  className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-white px-3 text-sm font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-semibold text-[#1C1917]">
                  Verification Status
                </label>
                <select
                  value={upiStatus}
                  onChange={(e) =>
                    setUpiStatus(e.target.value as PaymentStatus)
                  }
                  className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-white px-3 text-sm"
                >
                  <option value="verified">Verified (activates 30d)</option>
                  <option value="pending">Pending verification</option>
                  <option value="failed">Failed</option>
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold text-[#1C1917]">
                Payment Note (Optional)
              </label>
              <input
                type="text"
                value={upiNote}
                onChange={(e) => setUpiNote(e.target.value)}
                placeholder="e.g. GPay from owner registered number"
                className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-white px-3 text-sm"
              />
            </div>
            <div className="flex items-center gap-1.5 text-xs text-[#15803D]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Stored internally as integer paise</span>
            </div>
          </div>
        }
        onConfirm={(reason) => {
          const paise = parseRupeesToPaise(upiAmountRs) ?? 0;
          recordManualUpiPayment(
            customer.id,
            upiPlan,
            paise,
            upiRef,
            upiNote,
            upiStatus,
            reason,
          );
          setModal(null);
        }}
        onClose={() => setModal(null)}
      />
    </div>
  );
}
