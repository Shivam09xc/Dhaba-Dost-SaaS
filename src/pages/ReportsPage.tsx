import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  BarChart3,
  CheckCircle2,
  Download,
  MessageCircle,
  Wallet,
} from 'lucide-react';
import { db } from '@/lib/db';
import { recordDayClosing } from '@/lib/dataLayer';
import { formatRupees, parseRupeesToPaise } from '@/lib/billing';
import { getTodayKey } from '@/lib/billNumber';
import { t } from '@/lib/i18n';
import { useAppStore } from '@/store/useAppStore';
import type { PaymentMode } from '@/types/domain';

type RangeMode = 'today' | 'month' | 'custom';

export function ReportsPage() {
  const restaurantId = useAppStore((s) => s.restaurantId);
  const currentUser = useAppStore((s) => s.currentUser);
  const lang = useAppStore((s) => s.language);

  const todayKey = getTodayKey();
  const [rangeMode, setRangeMode] = useState<RangeMode>('today');
  const [customDate, setCustomDate] = useState(todayKey);

  // Day closing form
  const [actualCashInput, setActualCashInput] = useState('');
  const [closingNote, setClosingNote] = useState('');
  const [closingSaved, setClosingSaved] = useState(false);

  const bills = useLiveQuery(
    async () => (restaurantId ? db.bills.where('restaurant_id').equals(restaurantId).toArray() : []),
    [restaurantId],
    []
  );

  const expenses = useLiveQuery(
    async () => (restaurantId ? db.expenses.where('restaurant_id').equals(restaurantId).toArray() : []),
    [restaurantId],
    []
  );

  const closings = useLiveQuery(
    async () => {
      if (!restaurantId) return [];
      const rows = await db.day_closings.where('restaurant_id').equals(restaurantId).toArray();
      return rows.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    },
    [restaurantId],
    []
  );

  const inRange = (dateKey: string) => {
    if (rangeMode === 'today') return dateKey === todayKey;
    if (rangeMode === 'month') return dateKey.slice(0, 7) === todayKey.slice(0, 7);
    return dateKey === customDate;
  };

  const rangeBills = useMemo(
    () => (bills ?? []).filter((b) => inRange(getTodayKey(new Date(b.created_at)))),
    [bills, rangeMode, customDate, todayKey]
  );

  const finalBills = useMemo(
    () => rangeBills.filter((b) => b.status === 'final'),
    [rangeBills]
  );

  const rangeExpenses = useMemo(
    () => (expenses ?? []).filter((e) => inRange(e.date)),
    [expenses, rangeMode, customDate, todayKey]
  );

  const kpis = useMemo(() => {
    const totalSalesPaise = finalBills.reduce((s, b) => s + b.total_paise, 0);
    const expensesPaise = rangeExpenses.reduce((s, e) => s + e.amount_paise, 0);

    const byMode: Record<PaymentMode, number> = {
      cash: 0,
      upi: 0,
      card: 0,
      udhaar: 0,
    };

    for (const bill of finalBills) {
      for (const p of bill.payments) {
        byMode[p.mode] += p.amount_paise;
      }
    }

    const netCashPaise = byMode.cash - expensesPaise;

    return {
      totalSalesPaise,
      billCount: finalBills.length,
      expensesPaise,
      netCashPaise,
      byMode,
    };
  }, [finalBills, rangeExpenses]);

  const itemWiseSales = useMemo(() => {
    const map = new Map<string, { label: string; qty: number; revenuePaise: number }>();
    for (const bill of finalBills) {
      for (const item of bill.items) {
        const displayName =
          lang === 'hi' && item.name_hi ? `${item.name_hi} (${item.variant_label})` : `${item.name} (${item.variant_label})`;
        const key = `${item.name}__${item.variant_label}`;
        const prev = map.get(key) ?? { label: displayName, qty: 0, revenuePaise: 0 };
        prev.qty += item.qty;
        prev.revenuePaise += item.line_total_paise;
        map.set(key, prev);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.revenuePaise - a.revenuePaise);
  }, [finalBills, lang]);

  const paymentTotal = Math.max(
    1,
    kpis.byMode.cash + kpis.byMode.upi + kpis.byMode.card + kpis.byMode.udhaar
  );

  const expectedCashPaise = kpis.byMode.cash - kpis.expensesPaise;
  const actualCashPaise = actualCashInput.trim() === '' ? null : parseRupeesToPaise(actualCashInput);
  const diffPaise = actualCashPaise === null ? null : actualCashPaise - expectedCashPaise;

  const handleSaveClosing = async () => {
    if (!restaurantId || actualCashPaise === null) return;
    const dateKey = rangeMode === 'custom' ? customDate : todayKey;
    await recordDayClosing({
      restaurantId,
      date: dateKey,
      expectedCashPaise,
      actualCashPaise,
      note: closingNote,
      closedBy: currentUser?.name ?? 'Staff',
    });
    setClosingSaved(true);
    setClosingNote('');
    window.setTimeout(() => setClosingSaved(false), 3500);
  };

  const handleExportCsv = () => {
    const headers = [
      'Bill No',
      'Date',
      'Table',
      'Status',
      'Subtotal (Rs)',
      'Discount (Rs)',
      'CGST (Rs)',
      'SGST (Rs)',
      'Total (Rs)',
      'Payments',
      'Cancel Reason',
    ];

    const escapeCsv = (val: string | number) => {
      const s = String(val);
      if (s.includes(',') || s.includes('"') || s.includes('\n')) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };

    const rows = rangeBills.map((b) => [
      b.bill_no,
      new Date(b.created_at).toLocaleString('en-IN'),
      b.table_label,
      b.status,
      (b.subtotal_paise / 100).toFixed(2),
      (b.discount_paise / 100).toFixed(2),
      (b.cgst_paise / 100).toFixed(2),
      (b.sgst_paise / 100).toFixed(2),
      (b.total_paise / 100).toFixed(2),
      b.payments.map((p) => `${p.mode}:${(p.amount_paise / 100).toFixed(2)}`).join(' | '),
      b.cancel_reason ?? '',
    ]);

    const csv = [headers, ...rows].map((r) => r.map(escapeCsv).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const suffix = rangeMode === 'custom' ? customDate : rangeMode;
    a.href = url;
    a.download = `dhaba-dost-bills-${suffix}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const modeBars: { mode: PaymentMode; label: string; colorClass: string }[] = [
    { mode: 'cash', label: t('cash', lang), colorClass: 'bg-[#15803D]' },
    { mode: 'upi', label: t('upi', lang), colorClass: 'bg-[#C2410C]' },
    { mode: 'card', label: t('card', lang), colorClass: 'bg-[#1C1917]' },
    { mode: 'udhaar', label: t('udhaar', lang), colorClass: 'bg-[#B45309]' },
  ];

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-6 w-6 text-[#C2410C]" />
          <h1 className="text-xl font-bold text-[#1C1917]">{t('navReports', lang)}</h1>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[#E7E5E4] bg-white px-4 text-sm font-semibold text-[#1C1917] hover:bg-[#FAFAF9]"
        >
          <Download className="h-5 w-5 text-[#C2410C]" />
          <span>{t('exportCsv', lang)}</span>
        </button>
      </div>

      {/* Date Range Selector */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: 'today', label: lang === 'hi' ? 'आज' : 'Today' },
            { id: 'month', label: lang === 'hi' ? 'इस महीने' : 'This Month' },
            { id: 'custom', label: lang === 'hi' ? 'तारीख चुनें' : 'Custom Date' },
          ] as const
        ).map((btn) => (
          <button
            key={btn.id}
            type="button"
            onClick={() => setRangeMode(btn.id)}
            className={`min-h-[48px] rounded-xl border px-4 text-sm font-semibold ${
              rangeMode === btn.id
                ? 'border-[#C2410C] bg-[#C2410C] text-white'
                : 'border-[#E7E5E4] bg-white text-[#1C1917]'
            }`}
          >
            {btn.label}
          </button>
        ))}

        {rangeMode === 'custom' && (
          <input
            type="date"
            value={customDate}
            onChange={(e) => setCustomDate(e.target.value)}
            className="min-h-[48px] rounded-xl border border-[#E7E5E4] bg-white px-3 text-base font-medium text-[#1C1917] focus:border-[#C2410C] focus:outline-none"
          />
        )}
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-[#E7E5E4] bg-white p-4">
          <div className="text-xs font-semibold text-[#57534E]">
            {lang === 'hi' ? 'कुल बिक्री (पक्के बिल)' : 'Total Sales'}
          </div>
          <div className="mt-1 text-2xl font-bold text-[#1C1917] tabular-nums">
            {formatRupees(kpis.totalSalesPaise)}
          </div>
        </div>

        <div className="rounded-xl border border-[#E7E5E4] bg-white p-4">
          <div className="text-xs font-semibold text-[#57534E]">
            {lang === 'hi' ? 'बिल संख्या' : 'Bill Count'}
          </div>
          <div className="mt-1 text-2xl font-bold text-[#1C1917] tabular-nums">
            {kpis.billCount}
          </div>
        </div>

        <div className="rounded-xl border border-[#E7E5E4] bg-white p-4">
          <div className="text-xs font-semibold text-[#57534E]">
            {lang === 'hi' ? 'कुल खर्चा' : 'Expenses Total'}
          </div>
          <div className="mt-1 text-2xl font-bold text-[#B91C1C] tabular-nums">
            {formatRupees(kpis.expensesPaise)}
          </div>
        </div>

        <div className="rounded-xl border border-[#E7E5E4] bg-white p-4">
          <div className="text-xs font-semibold text-[#57534E]">
            {lang === 'hi' ? 'हाथ में कैश (Net Cash)' : 'Net Cash-in-Hand'}
          </div>
          <div
            className={`mt-1 text-2xl font-bold tabular-nums ${
              kpis.netCashPaise < 0 ? 'text-[#B91C1C]' : 'text-[#15803D]'
            }`}
          >
            {formatRupees(kpis.netCashPaise)}
          </div>
        </div>
      </div>

      {/* Payment Mode Breakdown */}
      <section className="rounded-xl border border-[#E7E5E4] bg-white p-4 space-y-3">
        <h2 className="text-base font-bold text-[#1C1917]">
          {lang === 'hi' ? 'पेमेंट के हिसाब से' : 'Payment Mode Breakdown'}
        </h2>
        <div className="space-y-3">
          {modeBars.map((bar) => {
            const amount = kpis.byMode[bar.mode];
            const pct = finalBills.length > 0 ? Math.round((amount / paymentTotal) * 100) : 0;
            return (
              <div key={bar.mode} className="space-y-1">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-semibold text-[#1C1917]">{bar.label}</span>
                  <span className="font-bold text-[#1C1917] tabular-nums">
                    {formatRupees(amount)} ({pct}%)
                  </span>
                </div>
                <div className="h-3 w-full overflow-hidden rounded-full bg-[#FAFAF9] border border-[#E7E5E4]">
                  <div
                    className={`h-full ${bar.colorClass}`}
                    style={{ width: `${Math.min(100, pct)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Item-wise Sales Table */}
      <section className="rounded-xl border border-[#E7E5E4] bg-white overflow-hidden">
        <div className="border-b border-[#E7E5E4] px-4 py-3">
          <h2 className="text-base font-bold text-[#1C1917]">
            {lang === 'hi' ? 'आइटम के हिसाब से बिक्री' : 'Item-wise Sales'}
          </h2>
        </div>

        {itemWiseSales.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-[#57534E]">
            {lang === 'hi' ? 'इस समय में कोई बिक्री नहीं' : 'No sales in this period'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E7E5E4] bg-[#FAFAF9] text-xs font-bold text-[#57534E]">
                <tr>
                  <th className="px-4 py-2.5">{lang === 'hi' ? 'आइटम' : 'Item'}</th>
                  <th className="px-4 py-2.5 text-right">{lang === 'hi' ? 'संख्या' : 'Qty'}</th>
                  <th className="px-4 py-2.5 text-right">{lang === 'hi' ? 'बिक्री' : 'Revenue'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E5E4]">
                {itemWiseSales.map((row) => (
                  <tr key={row.label}>
                    <td className="px-4 py-2.5 font-medium text-[#1C1917]">{row.label}</td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{row.qty}</td>
                    <td className="px-4 py-2.5 text-right font-bold tabular-nums">
                      {formatRupees(row.revenuePaise)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Day Closing (Cash Tally) */}
      <section className="rounded-xl border border-[#E7E5E4] bg-white p-4 space-y-4">
        <div className="flex items-center gap-2">
          <Wallet className="h-5 w-5 text-[#C2410C]" />
          <h2 className="text-base font-bold text-[#1C1917]">{t('dayClosing', lang)}</h2>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] p-3">
            <div className="text-xs font-semibold text-[#57534E]">
              {lang === 'hi'
                ? 'गल्ले में होना चाहिए (Cash - Kharcha)'
                : 'Expected Cash (Cash Sales - Expenses)'}
            </div>
            <div className="mt-1 text-2xl font-bold text-[#1C1917] tabular-nums">
              {formatRupees(expectedCashPaise)}
            </div>
          </div>

          <div className="rounded-xl border border-[#E7E5E4] bg-white p-3">
            <label className="block text-xs font-semibold text-[#57534E]">
              {lang === 'hi' ? 'गल्ले में असल कैश (₹)' : 'Actual Cash in Drawer (₹)'}
            </label>
            <input
              type="number"
              min="0"
              step="1"
              value={actualCashInput}
              onChange={(e) => setActualCashInput(e.target.value)}
              placeholder="0"
              className="mt-1 min-h-[48px] w-full rounded-xl border border-[#E7E5E4] px-3 text-xl font-bold tabular-nums focus:border-[#C2410C] focus:outline-none"
            />
          </div>
        </div>

        {diffPaise !== null && (
          <div
            className={`rounded-xl border px-4 py-3 text-base font-bold tabular-nums ${
              diffPaise >= 0
                ? 'border-[#15803D]/30 bg-[#F0FDF4] text-[#15803D]'
                : 'border-[#B91C1C]/30 bg-[#FEF2F2] text-[#B91C1C]'
            }`}
          >
            {diffPaise === 0
              ? lang === 'hi'
                ? 'एकदम सही मिलान! (₹0 अंतर)'
                : 'Exact match! (₹0 difference)'
              : diffPaise > 0
                ? lang === 'hi'
                  ? `ज्यादा कैश: +${formatRupees(diffPaise)}`
                  : `Excess Cash: +${formatRupees(diffPaise)}`
                : lang === 'hi'
                  ? `कम कैश (Short): ${formatRupees(diffPaise)}`
                  : `Cash Short: ${formatRupees(diffPaise)}`}
          </div>
        )}

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={closingNote}
            onChange={(e) => setClosingNote(e.target.value)}
            placeholder={lang === 'hi' ? 'नोट (वैकल्पिक)...' : 'Optional note...'}
            className="min-h-[48px] flex-1 rounded-xl border border-[#E7E5E4] px-3 text-base focus:border-[#C2410C] focus:outline-none"
          />
          <button
            type="button"
            disabled={actualCashPaise === null}
            onClick={() => void handleSaveClosing()}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#C2410C] px-6 text-sm font-bold text-white hover:bg-[#9A3412] disabled:opacity-50"
          >
            <CheckCircle2 className="h-5 w-5" />
            <span>{lang === 'hi' ? 'मिलान सेव करें' : 'Save Day Closing'}</span>
          </button>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(
              [
                `*Dhaba Dost — Day Closing (${todayKey})*`,
                `Total Sales: ${formatRupees(kpis.totalSalesPaise)} (${kpis.billCount} bills)`,
                `Cash: ${formatRupees(kpis.byMode.cash)} | UPI: ${formatRupees(kpis.byMode.upi)}`,
                `Card: ${formatRupees(kpis.byMode.card)} | Udhaar: ${formatRupees(kpis.byMode.udhaar)}`,
                `Expenses: ${formatRupees(kpis.expensesPaise)}`,
                `Expected Cash: ${formatRupees(expectedCashPaise)}`,
                actualCashPaise !== null
                  ? `Actual Cash: ${formatRupees(actualCashPaise)} (Diff: ${formatRupees(actualCashPaise - expectedCashPaise)})`
                  : '',
              ]
                .filter(Boolean)
                .join('\n')
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#15803D] px-5 text-sm font-bold text-white hover:bg-[#166534]"
          >
            <MessageCircle className="h-5 w-5" />
            <span>{lang === 'hi' ? 'WhatsApp समरी' : 'WhatsApp Summary'}</span>
          </a>
        </div>

        {closingSaved && (
          <div className="rounded-xl border border-[#15803D]/30 bg-[#F0FDF4] px-3 py-2 text-sm font-semibold text-[#15803D]">
            {lang === 'hi' ? 'दिन बंद मिलान सेव हो गया' : 'Day closing saved successfully'}
          </div>
        )}

        {(closings ?? []).length > 0 && (
          <div className="pt-2">
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-[#57534E]">
              {lang === 'hi' ? 'पिछले मिलान' : 'Recent Closings'}
            </h3>
            <div className="space-y-2">
              {(closings ?? []).slice(0, 5).map((c) => (
                <div
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] px-3 py-2 text-sm"
                >
                  <div>
                    <span className="font-bold text-[#1C1917] tabular-nums">{c.date}</span>
                    <span className="ml-2 text-[#57534E]">{c.closed_by}</span>
                    {c.note && <span className="ml-2 text-xs text-[#57534E]">({c.note})</span>}
                  </div>
                  <div className="flex items-center gap-3 tabular-nums">
                    <span className="text-[#57534E]">
                      {formatRupees(c.actual_cash_paise)} / {formatRupees(c.expected_cash_paise)}
                    </span>
                    <span
                      className={`font-bold ${
                        c.difference_paise >= 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'
                      }`}
                    >
                      {c.difference_paise > 0 ? '+' : ''}
                      {formatRupees(c.difference_paise)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
