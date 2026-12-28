import { useMemo, useState } from 'react';
import { Lock, Search } from 'lucide-react';
import { useAdminStore } from '../store/useAdminStore';
import { ROLE_META, formatDateTime } from '../lib/format';

export function AuditLogPage() {
  const auditLogs = useAdminStore((s) => s.auditLogs);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('all');

  const uniqueActions = useMemo(() => {
    return Array.from(new Set(auditLogs.map((a) => a.action))).sort();
  }, [auditLogs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return auditLogs.filter((entry) => {
      if (actionFilter !== 'all' && entry.action !== actionFilter) return false;
      if (!q) return true;
      return (
        entry.actorName.toLowerCase().includes(q) ||
        entry.targetLabel.toLowerCase().includes(q) ||
        entry.targetId.toLowerCase().includes(q) ||
        entry.reason.toLowerCase().includes(q) ||
        entry.action.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, search, actionFilter]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-[#1C1917]">Audit Log</h1>
        <p className="text-sm text-[#57534E]">
          Complete record of every subscription, plan, payment, and admin mutation.
        </p>
      </div>

      {/* Immutable Notice Banner */}
      <div className="flex items-start gap-2.5 rounded-md border border-[#FED7AA] bg-[#FFF7ED] px-4 py-3 text-sm text-[#9A3412]">
        <Lock className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <span className="font-bold">Append-only &amp; immutable.</span> Audit
          entries cannot be edited or deleted. Every administrative action requires
          a recorded actor, before/after snapshot, timestamp, and reason.
        </div>
      </div>

      {/* Search + Action Filter */}
      <div className="grid grid-cols-1 gap-3 rounded-md border border-[#E7E5E4] bg-white p-4 md:grid-cols-12">
        <div className="relative md:col-span-8">
          <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-[#57534E]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search actor, dhaba, target ID, or reason..."
            aria-label="Search audit log"
            className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-[#FAFAF9] pl-9 pr-3 text-sm text-[#1C1917] placeholder:text-[#78716C] focus:border-[#C2410C] focus:bg-white"
          />
        </div>
        <div className="md:col-span-4">
          <label htmlFor="audit-action-filter" className="sr-only">
            Filter by action
          </label>
          <select
            id="audit-action-filter"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-white px-3 text-sm font-medium text-[#1C1917]"
          >
            <option value="all">All Actions</option>
            {uniqueActions.map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-md border border-[#E7E5E4] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#E7E5E4] bg-[#FAFAF9] text-xs font-semibold text-[#57534E] uppercase">
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Admin Actor</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Target</th>
                <th className="px-4 py-3">Old → New</th>
                <th className="px-4 py-3">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E5E4]">
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-10 text-center text-sm text-[#57534E]"
                  >
                    No audit entries match your search.
                  </td>
                </tr>
              ) : (
                filtered.map((entry) => (
                  <tr key={entry.id} className="align-top hover:bg-[#FAFAF9]">
                    <td className="px-4 py-3 text-xs whitespace-nowrap text-[#57534E]">
                      {formatDateTime(entry.timestamp)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#1C1917]">
                        {entry.actorName}
                      </div>
                      <span
                        className={`mt-1 inline-flex rounded border px-1.5 py-0.5 text-[10px] font-semibold ${ROLE_META[entry.actorRole].badgeClass}`}
                      >
                        {ROLE_META[entry.actorRole].label}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex rounded border border-[#E7E5E4] bg-[#FAFAF9] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#1C1917]">
                        {entry.action}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#1C1917]">
                        {entry.targetLabel}
                      </div>
                      <div className="text-xs text-[#57534E]">
                        {entry.targetType} • {entry.targetId}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="text-[#57534E]">{entry.oldValue}</div>
                      <div className="mt-0.5 font-semibold text-[#1C1917]">
                        → {entry.newValue}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#1C1917]">
                      {entry.reason}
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
