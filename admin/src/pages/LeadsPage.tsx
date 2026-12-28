import { useMemo, useState } from 'react';
import {
  Download,
  MessageCircle,
  PencilLine,
  Search,
  X,
} from 'lucide-react';
import { useAdminStore } from '../store/useAdminStore';
import {
  LEAD_STATUS_META,
  exportLeadsCsv,
  formatDateTime,
} from '../lib/format';
import type { LeadRecord, LeadSource, LeadStatus } from '../types';

const STATUS_OPTIONS: Array<{ value: LeadStatus | 'all'; label: string }> = [
  { value: 'all', label: 'All Statuses' },
  { value: 'signed_up', label: 'Signed up' },
  { value: 'viewed_plans', label: 'Viewed plans' },
  { value: 'payment_pending', label: 'Payment pending' },
  { value: 'paid', label: 'Paid' },
  { value: 'expired', label: 'Expired' },
];

const SOURCE_OPTIONS: Array<{ value: LeadSource | 'all'; label: string }> = [
  { value: 'all', label: 'All Sources' },
  { value: 'google', label: 'google' },
  { value: 'email_otp', label: 'email_otp' },
  { value: 'pricing', label: 'pricing' },
];

const SOURCE_BADGE: Record<LeadSource, string> = {
  google: 'border-[#D6D3D1] bg-[#F5F5F4] text-[#1C1917]',
  email_otp: 'border-[#E7E5E4] bg-[#FAFAF9] text-[#57534E]',
  pricing: 'border-[#FED7AA] bg-[#FFF7ED] text-[#C2410C]',
};

function toWhatsAppHref(lead: LeadRecord): string {
  const digits = lead.phone.replace(/\D/g, '');
  const normalized =
    digits.length === 10
      ? `91${digits}`
      : digits.startsWith('91')
        ? digits
        : `91${digits}`;
  const text = encodeURIComponent(
    `Namaste ${lead.name} ji, Dhaba Dost team se baat kar rahe hain regarding ${lead.dhabaName}. Kya aapko plan ya setup mein madad chahiye?`,
  );
  return `https://wa.me/${normalized}?text=${text}`;
}

export function LeadsPage() {
  const leads = useAdminStore((s) => s.leads);
  const updateLeadStatus = useAdminStore((s) => s.updateLeadStatus);
  const updateLeadNotes = useAdminStore((s) => s.updateLeadNotes);
  const updateLeadFollowUp = useAdminStore((s) => s.updateLeadFollowUp);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<LeadStatus | 'all'>('all');
  const [sourceFilter, setSourceFilter] = useState<LeadSource | 'all'>('all');

  const [editingLead, setEditingLead] = useState<LeadRecord | null>(null);
  const [notesDraft, setNotesDraft] = useState('');

  const summaryCounts = useMemo(() => {
    let viewedPlans = 0;
    let paymentPending = 0;
    let paid = 0;
    for (const l of leads) {
      if (l.status === 'viewed_plans') viewedPlans += 1;
      else if (l.status === 'payment_pending') paymentPending += 1;
      else if (l.status === 'paid') paid += 1;
    }
    return {
      total: leads.length,
      viewedPlans,
      paymentPending,
      paid,
    };
  }, [leads]);

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((lead) => {
      if (statusFilter !== 'all' && lead.status !== statusFilter) return false;
      if (sourceFilter !== 'all' && lead.source !== sourceFilter) return false;
      if (!q) return true;
      return (
        lead.name.toLowerCase().includes(q) ||
        lead.email.toLowerCase().includes(q) ||
        lead.phone.toLowerCase().includes(q) ||
        lead.dhabaName.toLowerCase().includes(q) ||
        lead.city.toLowerCase().includes(q) ||
        lead.id.toLowerCase().includes(q)
      );
    });
  }, [leads, search, statusFilter, sourceFilter]);

  const openNotesEditor = (lead: LeadRecord) => {
    setEditingLead(lead);
    setNotesDraft(lead.notes);
  };

  const handleSaveNotes = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLead) return;
    updateLeadNotes(editingLead.id, notesDraft);
    setEditingLead(null);
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-[#1C1917]">Leads &amp; Follow-ups</h1>
          <p className="text-sm text-[#57534E]">
            Track new dhaba signups, plan interest, pending checkouts, and WhatsApp follow-ups.
          </p>
        </div>
        <button
          type="button"
          onClick={() => exportLeadsCsv(filteredLeads)}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded border border-[#D6D3D1] bg-white px-4 text-sm font-semibold text-[#1C1917] hover:bg-[#F5F5F4]"
        >
          <Download className="h-4 w-4" />
          <span>Export CSV ({filteredLeads.length})</span>
        </button>
      </div>

      {/* Compact Summary KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-md border border-[#E7E5E4] bg-white p-4">
          <div className="text-xs font-semibold text-[#57534E] uppercase">
            Total Leads
          </div>
          <div className="mt-1 text-2xl font-bold text-[#1C1917] tabular-nums">
            {summaryCounts.total}
          </div>
        </div>
        <div className="rounded-md border border-[#E7E5E4] bg-white p-4">
          <div className="text-xs font-semibold text-[#57534E] uppercase">
            Viewed Plans
          </div>
          <div className="mt-1 text-2xl font-bold text-[#C2410C] tabular-nums">
            {summaryCounts.viewedPlans}
          </div>
        </div>
        <div className="rounded-md border border-[#E7E5E4] bg-white p-4">
          <div className="text-xs font-semibold text-[#57534E] uppercase">
            Payment Pending
          </div>
          <div className="mt-1 text-2xl font-bold text-[#B45309] tabular-nums">
            {summaryCounts.paymentPending}
          </div>
        </div>
        <div className="rounded-md border border-[#E7E5E4] bg-white p-4">
          <div className="text-xs font-semibold text-[#57534E] uppercase">
            Converted Paid
          </div>
          <div className="mt-1 text-2xl font-bold text-[#15803D] tabular-nums">
            {summaryCounts.paid}
          </div>
        </div>
      </div>

      {/* Always-visible Search + Filters */}
      <div className="grid grid-cols-1 gap-3 rounded-md border border-[#E7E5E4] bg-white p-4 md:grid-cols-12">
        <div className="relative md:col-span-6">
          <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-[#57534E]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, phone, dhaba, or city..."
            aria-label="Search leads"
            className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-[#FAFAF9] pl-9 pr-3 text-sm text-[#1C1917] placeholder:text-[#78716C] focus:border-[#C2410C] focus:bg-white"
          />
        </div>
        <div className="md:col-span-3">
          <label htmlFor="lead-status-filter" className="sr-only">
            Filter by status
          </label>
          <select
            id="lead-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as LeadStatus | 'all')}
            className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-white px-3 text-sm font-medium text-[#1C1917]"
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        <div className="md:col-span-3">
          <label htmlFor="lead-source-filter" className="sr-only">
            Filter by source
          </label>
          <select
            id="lead-source-filter"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as LeadSource | 'all')}
            className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-white px-3 text-sm font-medium text-[#1C1917]"
          >
            {SOURCE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Leads Table */}
      <div className="overflow-hidden rounded-md border border-[#E7E5E4] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1060px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#E7E5E4] bg-[#FAFAF9] text-xs font-semibold text-[#57534E] uppercase">
                <th className="px-4 py-3">Dhaba / Owner</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Last Login</th>
                <th className="px-4 py-3">Follow-up Date</th>
                <th className="px-4 py-3">Notes</th>
                <th className="px-4 py-3 text-right">Contact</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E5E4]">
              {filteredLeads.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-4 py-10 text-center text-sm text-[#57534E]"
                  >
                    No leads match your search or filters.
                  </td>
                </tr>
              ) : (
                filteredLeads.map((lead) => {
                  const meta = LEAD_STATUS_META[lead.status];
                  return (
                    <tr key={lead.id} className="align-top hover:bg-[#FAFAF9]">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#1C1917]">
                          {lead.dhabaName}
                        </div>
                        <div className="text-xs text-[#57534E]">
                          {lead.name} &middot; {lead.city}
                        </div>
                        <div className="mt-0.5 text-xs text-[#78716C]">
                          {lead.email}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-xs font-medium text-[#1C1917] tabular-nums">
                        {lead.phone}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex rounded border px-2 py-0.5 text-xs font-semibold ${SOURCE_BADGE[lead.source]}`}
                        >
                          {lead.source}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col gap-1.5">
                          <span
                            className={`inline-flex w-fit items-center gap-1.5 rounded border px-2 py-0.5 text-xs font-semibold ${meta.badgeClass}`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`}
                              aria-hidden="true"
                            />
                            <span>{meta.label}</span>
                          </span>
                          <select
                            aria-label={`Update status for ${lead.dhabaName}`}
                            value={lead.status}
                            onChange={(e) =>
                              updateLeadStatus(
                                lead.id,
                                e.target.value as LeadStatus,
                              )
                            }
                            className="min-h-[36px] rounded border border-[#D6D3D1] bg-white px-2 text-xs font-medium text-[#1C1917]"
                          >
                            <option value="signed_up">Signed up</option>
                            <option value="viewed_plans">Viewed plans</option>
                            <option value="payment_pending">
                              Payment pending
                            </option>
                            <option value="paid">Paid</option>
                            <option value="expired">Expired</option>
                          </select>
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-xs text-[#57534E] tabular-nums">
                        {formatDateTime(lead.lastLoginAt)}
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="date"
                          aria-label={`Follow-up date for ${lead.dhabaName}`}
                          value={lead.followUpDate}
                          onChange={(e) =>
                            updateLeadFollowUp(lead.id, e.target.value)
                          }
                          className="min-h-[40px] rounded border border-[#D6D3D1] bg-white px-2.5 text-xs font-medium text-[#1C1917] tabular-nums"
                        />
                      </td>
                      <td className="max-w-[230px] px-4 py-3">
                        <div className="line-clamp-2 text-xs text-[#57534E]">
                          {lead.notes || 'No notes yet.'}
                        </div>
                        <button
                          type="button"
                          onClick={() => openNotesEditor(lead)}
                          className="mt-1.5 inline-flex min-h-[34px] items-center gap-1.5 rounded border border-[#E7E5E4] bg-[#FAFAF9] px-2.5 text-xs font-semibold text-[#1C1917] hover:bg-[#F5F5F4]"
                        >
                          <PencilLine className="h-3.5 w-3.5" />
                          <span>Edit Notes</span>
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <a
                          href={toWhatsAppHref(lead)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded border border-[#BBF7D0] bg-[#F0FDF4] px-3 text-xs font-semibold text-[#15803D] hover:bg-[#DCFCE7]"
                        >
                          <MessageCircle className="h-4 w-4" />
                          <span>WhatsApp</span>
                        </a>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Notes Edit Modal */}
      {editingLead && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="lead-notes-modal-title"
        >
          <div className="w-full max-w-lg rounded-md border border-[#E7E5E4] bg-white">
            <div className="flex items-start justify-between border-b border-[#E7E5E4] px-5 py-4">
              <div>
                <h2
                  id="lead-notes-modal-title"
                  className="text-base font-bold text-[#1C1917]"
                >
                  Follow-up Notes
                </h2>
                <p className="mt-0.5 text-sm text-[#57534E]">
                  {editingLead.dhabaName} &middot; {editingLead.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingLead(null)}
                className="inline-flex min-h-[44px] items-center gap-1 rounded px-2 text-sm font-medium text-[#57534E] hover:bg-[#F5F5F4]"
              >
                <X className="h-4 w-4" />
                <span>Close</span>
              </button>
            </div>
            <form onSubmit={handleSaveNotes} className="space-y-4 px-5 py-4">
              <div>
                <label
                  htmlFor="lead-notes-textarea"
                  className="mb-1.5 block text-sm font-semibold text-[#1C1917]"
                >
                  Notes (logged in Audit Log on save)
                </label>
                <textarea
                  id="lead-notes-textarea"
                  rows={4}
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  placeholder="Call summary, objections, preferred language, expected renewal date..."
                  className="w-full rounded border border-[#D6D3D1] bg-white px-3 py-2 text-sm text-[#1C1917] placeholder:text-[#78716C] focus:border-[#C2410C]"
                />
              </div>
              <div className="flex flex-col-reverse gap-2 border-t border-[#E7E5E4] pt-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setEditingLead(null)}
                  className="inline-flex min-h-[44px] items-center justify-center rounded border border-[#D6D3D1] bg-white px-4 text-sm font-semibold text-[#1C1917] hover:bg-[#F5F5F4]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex min-h-[44px] items-center justify-center rounded bg-[#C2410C] px-4 text-sm font-semibold text-white hover:bg-[#9A3412]"
                >
                  Save Notes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
