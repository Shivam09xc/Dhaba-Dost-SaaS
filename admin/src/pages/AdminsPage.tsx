import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Lock,
  ShieldCheck,
  Trash2,
  UserCog,
  UserPlus,
} from 'lucide-react';
import { useAdminStore } from '../store/useAdminStore';
import { ROLE_META, formatDateTime } from '../lib/format';
import type { AdminRole, AdminUser } from '../types';
import { ActionModal } from '../components/ActionModal';

const ASSIGNABLE_ROLES: Array<{ value: AdminRole; label: string; hint: string }> = [
  { value: 'super_admin', label: 'Super Admin', hint: 'Full control plane access' },
  { value: 'support', label: 'Support', hint: 'Manage customers, leads & trials' },
  { value: 'viewer', label: 'Viewer', hint: 'Read-only access to dashboards & logs' },
];

export function AdminsPage() {
  const admins = useAdminStore((s) => s.admins);
  const pendingInvites = useAdminStore((s) => s.pendingInvites);
  const leads = useAdminStore((s) => s.leads);
  const currentAdminId = useAdminStore((s) => s.currentAdminId);
  const toggleAdminActive = useAdminStore((s) => s.toggleAdminActive);
  const changeAdminRole = useAdminStore((s) => s.changeAdminRole);
  const removeAdmin = useAdminStore((s) => s.removeAdmin);
  const inviteAdminByEmail = useAdminStore((s) => s.inviteAdminByEmail);

  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  const [togglingAdmin, setTogglingAdmin] = useState<AdminUser | null>(null);
  const [removingAdmin, setRemovingAdmin] = useState<AdminUser | null>(null);
  const [roleAdmin, setRoleAdmin] = useState<AdminUser | null>(null);
  const [nextRole, setNextRole] = useState<AdminRole>('support');

  const [assignOpen, setAssignOpen] = useState(false);
  const [emailMode, setEmailMode] = useState<'existing' | 'new'>('existing');
  const [selectedExistingEmail, setSelectedExistingEmail] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [assignRole, setAssignRole] = useState<AdminRole>('support');

  const existingEmailOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of admins) {
      map.set(a.email.toLowerCase(), `${a.email} (${a.name} — ${ROLE_META[a.role].label})`);
    }
    for (const l of leads) {
      const key = l.email.toLowerCase();
      if (!map.has(key)) {
        map.set(key, `${l.email} (${l.name} — Lead)`);
      }
    }
    return Array.from(map.entries()).map(([email, label]) => ({ email, label }));
  }, [admins, leads]);

  const activeSuperAdminCount = useMemo(
    () => admins.filter((a) => a.active && a.role === 'super_admin').length,
    [admins],
  );

  const clearFeedback = () => {
    setBannerError(null);
    setBannerSuccess(null);
  };

  const resolvedAssignEmail =
    emailMode === 'existing' ? selectedExistingEmail : newEmail.trim();

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-[#1C1917]">Platform Admins &amp; Roles</h1>
          <p className="text-sm text-[#57534E]">
            Assign Super Admin, Support, or Viewer roles. The last active Super Admin is protected.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            clearFeedback();
            setEmailMode('existing');
            setSelectedExistingEmail(existingEmailOptions[0]?.email ?? '');
            setNewEmail('');
            setAssignRole('support');
            setAssignOpen(true);
          }}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded bg-[#C2410C] px-4 text-sm font-semibold text-white hover:bg-[#9A3412]"
        >
          <UserPlus className="h-4 w-4" />
          <span>Add / Assign Role</span>
        </button>
      </div>

      {/* Mandatory 2FA Notice */}
      <div className="flex items-start gap-2.5 rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-sm text-[#166534]">
        <Lock className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <span className="font-bold">Authenticator App 2FA: Mandatory (Cannot be turned off).</span>{' '}
          All platform admins must complete TOTP verification on sign-in. Active Super Admins:{' '}
          <span className="font-bold tabular-nums">{activeSuperAdminCount}</span>.
        </div>
      </div>

      {bannerError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm font-medium text-[#B91C1C]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{bannerError}</span>
        </div>
      )}

      {bannerSuccess && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-sm font-medium text-[#15803D]"
        >
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{bannerSuccess}</span>
        </div>
      )}

      {/* Admins Table */}
      <div className="overflow-hidden rounded-md border border-[#E7E5E4] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#E7E5E4] bg-[#FAFAF9] text-xs font-semibold text-[#57534E] uppercase">
                <th className="px-4 py-3">Admin</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">2FA Policy</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Last Active</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E5E4]">
              {admins.map((admin) => {
                const role = ROLE_META[admin.role];
                const isSelf = admin.id === currentAdminId;
                const isLastActiveSuper =
                  admin.active &&
                  admin.role === 'super_admin' &&
                  activeSuperAdminCount <= 1;

                return (
                  <tr key={admin.id} className="hover:bg-[#FAFAF9]">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#1C1917]">
                        {admin.name}{' '}
                        {isSelf && (
                          <span className="ml-1 rounded bg-[#F5F5F4] px-1.5 py-0.5 text-[10px] font-semibold text-[#57534E]">
                            You
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#57534E]">{admin.email}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded border px-2.5 py-0.5 text-xs font-semibold ${role.badgeClass}`}
                      >
                        {role.label}
                      </span>
                      {isLastActiveSuper && (
                        <div className="mt-1 text-[11px] font-semibold text-[#C2410C]">
                          Last active Super Admin
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1.5 rounded border border-[#BBF7D0] bg-[#F0FDF4] px-2 py-0.5 text-xs font-semibold text-[#15803D]">
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                        <span>Authenticator App 2FA: Mandatory (Cannot be turned off)</span>
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded border px-2 py-0.5 text-xs font-semibold ${
                          admin.active
                            ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                            : 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
                        }`}
                      >
                        {admin.active ? 'Active' : 'Disabled'}
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-xs text-[#57534E] tabular-nums">
                      {formatDateTime(admin.lastActiveAt)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            clearFeedback();
                            setRoleAdmin(admin);
                            setNextRole(
                              admin.role === 'finance' ? 'viewer' : admin.role,
                            );
                          }}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded border border-[#D6D3D1] bg-white px-3 text-xs font-semibold text-[#1C1917] hover:bg-[#F5F5F4]"
                        >
                          <UserCog className="h-3.5 w-3.5" />
                          <span>Change Role</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            clearFeedback();
                            setTogglingAdmin(admin);
                          }}
                          className="inline-flex min-h-[40px] items-center rounded border border-[#D6D3D1] bg-white px-3 text-xs font-semibold text-[#1C1917] hover:bg-[#F5F5F4]"
                        >
                          {admin.active ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            clearFeedback();
                            setRemovingAdmin(admin);
                          }}
                          className="inline-flex min-h-[40px] items-center gap-1 rounded border border-[#FECACA] bg-[#FEF2F2] px-3 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEE2E2]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Remove</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pending Email Invites */}
      {pendingInvites.length > 0 && (
        <div className="overflow-hidden rounded-md border border-[#E7E5E4] bg-white">
          <div className="flex items-center justify-between border-b border-[#E7E5E4] bg-[#FAFAF9] px-4 py-3">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-[#C2410C]" />
              <h2 className="text-sm font-bold text-[#1C1917]">
                Pending Role Invites
              </h2>
            </div>
            <span className="text-xs text-[#57534E]">
              Applies automatically when verified email logs in
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E7E5E4] text-xs font-semibold text-[#57534E] uppercase">
                  <th className="px-4 py-2.5">Email</th>
                  <th className="px-4 py-2.5">Assigned Role</th>
                  <th className="px-4 py-2.5">Added By</th>
                  <th className="px-4 py-2.5">Created</th>
                  <th className="px-4 py-2.5 text-right">State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E5E4]">
                {pendingInvites.map((inv) => (
                  <tr key={inv.id}>
                    <td className="px-4 py-2.5 font-medium text-[#1C1917]">
                      {inv.email}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-flex rounded border px-2 py-0.5 text-xs font-semibold ${ROLE_META[inv.role].badgeClass}`}
                      >
                        {ROLE_META[inv.role].label}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-[#57534E]">
                      {inv.addedBy}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-[#57534E] tabular-nums">
                      {formatDateTime(inv.createdAt)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <span className="inline-flex rounded border border-[#FED7AA] bg-[#FFF7ED] px-2 py-0.5 text-xs font-semibold text-[#C2410C]">
                        {inv.claimed ? 'Claimed' : 'Pending Login'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Assign Role Modal */}
      <ActionModal
        open={assignOpen}
        title="Add / Assign Admin Role"
        subtitle="Pick an existing user email or invite a new email. Role activates on verified login with mandatory TOTP 2FA."
        tone="primary"
        confirmLabel="Assign Role"
        oldPreview={
          resolvedAssignEmail
            ? `Email: ${resolvedAssignEmail}`
            : 'Select or enter an email'
        }
        newPreview={`${ROLE_META[assignRole].label} (TOTP 2FA Mandatory)`}
        validateExtra={() => {
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resolvedAssignEmail)) {
            return 'Enter or select a valid email address.';
          }
          return null;
        }}
        extraFields={
          <div className="space-y-3">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEmailMode('existing')}
                className={`min-h-[40px] flex-1 rounded border px-3 text-xs font-semibold ${
                  emailMode === 'existing'
                    ? 'border-[#C2410C] bg-[#FFF7ED] text-[#C2410C]'
                    : 'border-[#D6D3D1] bg-white text-[#57534E]'
                }`}
              >
                Pick Existing Email
              </button>
              <button
                type="button"
                onClick={() => setEmailMode('new')}
                className={`min-h-[40px] flex-1 rounded border px-3 text-xs font-semibold ${
                  emailMode === 'new'
                    ? 'border-[#C2410C] bg-[#FFF7ED] text-[#C2410C]'
                    : 'border-[#D6D3D1] bg-white text-[#57534E]'
                }`}
              >
                Enter New Email
              </button>
            </div>

            {emailMode === 'existing' ? (
              <div>
                <label className="mb-1 block text-sm font-semibold text-[#1C1917]">
                  Existing User Email
                </label>
                <select
                  value={selectedExistingEmail}
                  onChange={(e) => setSelectedExistingEmail(e.target.value)}
                  className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-white px-3 text-sm"
                >
                  {existingEmailOptions.map((opt) => (
                    <option key={opt.email} value={opt.email}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-sm font-semibold text-[#1C1917]">
                  New Email Address
                </label>
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="teammate@dhabadost.in"
                  className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-white px-3 text-sm"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-sm font-semibold text-[#1C1917]">
                Platform Role
              </label>
              <select
                value={assignRole}
                onChange={(e) => setAssignRole(e.target.value as AdminRole)}
                className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-white px-3 text-sm"
              >
                {ASSIGNABLE_ROLES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label} — {r.hint}
                  </option>
                ))}
              </select>
            </div>
          </div>
        }
        onConfirm={async (reason) => {
          const result = await inviteAdminByEmail(resolvedAssignEmail, assignRole, reason);
          setAssignOpen(false);
          if (!result.ok) {
            setBannerError(result.error ?? 'Could not assign role.');
            return;
          }
          setBannerSuccess(
            result.mode === 'assigned_existing'
              ? `Updated role for ${resolvedAssignEmail} to ${ROLE_META[assignRole].label}.`
              : `Pending invite saved for ${resolvedAssignEmail} (${ROLE_META[assignRole].label}). It applies when that verified email logs in.`,
          );
        }}
        onClose={() => setAssignOpen(false)}
      />

      {/* Change Role Modal */}
      <ActionModal
        open={roleAdmin !== null}
        title={roleAdmin ? `Change Role: ${roleAdmin.name}` : ''}
        subtitle={roleAdmin?.email}
        tone="primary"
        confirmLabel="Update Role"
        oldPreview={roleAdmin ? ROLE_META[roleAdmin.role].label : ''}
        newPreview={ROLE_META[nextRole].label}
        extraFields={
          <div>
            <label className="mb-1 block text-sm font-semibold text-[#1C1917]">
              New Platform Role
            </label>
            <select
              value={nextRole}
              onChange={(e) => setNextRole(e.target.value as AdminRole)}
              className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-white px-3 text-sm"
            >
              {ASSIGNABLE_ROLES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label} — {r.hint}
                </option>
              ))}
            </select>
          </div>
        }
        onConfirm={async (reason) => {
          if (!roleAdmin) return;
          const result = await changeAdminRole(roleAdmin.id, nextRole, reason);
          setRoleAdmin(null);
          if (!result.ok) {
            setBannerError(result.error ?? 'Cannot update role.');
            return;
          }
          setBannerSuccess(
            `Changed ${roleAdmin.name}'s role to ${ROLE_META[nextRole].label}.`,
          );
        }}
        onClose={() => setRoleAdmin(null)}
      />

      {/* Disable / Enable Modal */}
      <ActionModal
        open={togglingAdmin !== null}
        title={
          togglingAdmin
            ? `${togglingAdmin.active ? 'Disable' : 'Enable'} ${togglingAdmin.name}`
            : ''
        }
        tone={togglingAdmin?.active ? 'danger' : 'success'}
        confirmLabel={togglingAdmin?.active ? 'Disable Admin' : 'Enable Admin'}
        oldPreview={togglingAdmin?.active ? 'active' : 'disabled'}
        newPreview={togglingAdmin?.active ? 'disabled' : 'active'}
        onConfirm={async (reason) => {
          if (!togglingAdmin) return;
          const result = await toggleAdminActive(togglingAdmin.id, reason);
          setTogglingAdmin(null);
          if (!result.ok) {
            setBannerError(result.error ?? 'Cannot update admin status.');
            return;
          }
          setBannerSuccess(
            `${togglingAdmin.name} is now ${togglingAdmin.active ? 'disabled' : 'active'}.`,
          );
        }}
        onClose={() => setTogglingAdmin(null)}
      />

      {/* Remove Admin Modal */}
      <ActionModal
        open={removingAdmin !== null}
        title={removingAdmin ? `Remove ${removingAdmin.name}` : ''}
        subtitle="Revoke platform admin access permanently."
        tone="danger"
        confirmLabel="Remove Admin"
        oldPreview={
          removingAdmin
            ? `${removingAdmin.email} (${ROLE_META[removingAdmin.role].label})`
            : ''
        }
        newPreview="removed from platform admins"
        onConfirm={async (reason) => {
          if (!removingAdmin) return;
          const result = await removeAdmin(removingAdmin.id, reason);
          setRemovingAdmin(null);
          if (!result.ok) {
            setBannerError(result.error ?? 'Cannot remove admin.');
            return;
          }
          setBannerSuccess(`Removed ${removingAdmin.name} from platform admins.`);
        }}
        onClose={() => setRemovingAdmin(null)}
      />
    </div>
  );
}
