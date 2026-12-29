import { useState, type ReactNode } from 'react';
import {
  ClipboardList,
  CreditCard,
  LayoutDashboard,
  Layers,
  LogOut,
  Menu,
  RefreshCw,
  Search,
  ShieldCheck,
  Store,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type { NavSection } from '../types';
import { ROLE_META } from '../lib/format';
import { useAdminStore } from '../store/useAdminStore';

interface AdminShellProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  globalSearch: string;
  onGlobalSearchChange: (value: string) => void;
  onGlobalSearchSubmit: () => void;
  onRefresh: () => void;
  onSignOut: () => void;
  loading: boolean;
  children: ReactNode;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'leads', label: 'Leads', icon: UserCheck },
  { id: 'customers', label: 'Customers', icon: Store },
  { id: 'plans', label: 'Plans', icon: Layers },
  { id: 'payments', label: 'Payments', icon: CreditCard },
  { id: 'audit', label: 'Audit Log', icon: ClipboardList },
  { id: 'admins', label: 'Admins', icon: Users },
];

export function AdminShell({
  activeSection,
  onNavigate,
  globalSearch,
  onGlobalSearchChange,
  onGlobalSearchSubmit,
  onRefresh,
  onSignOut,
  loading,
  children,
}: AdminShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const currentAdmin = useAdminStore((s) => s.currentAdmin);
  const roleMeta = currentAdmin ? ROLE_META[currentAdmin.role] : ROLE_META.viewer;

  const handleNavClick = (section: NavSection) => {
    onNavigate(section);
    setDrawerOpen(false);
  };

  const renderNavList = () => (
    <nav className="space-y-1 px-3 py-4" aria-label="Admin navigation">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = activeSection === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => handleNavClick(item.id)}
            className={`flex min-h-[44px] w-full items-center gap-3 rounded px-3 text-left text-sm font-semibold transition-colors ${
              active
                ? 'border border-[#FED7AA] bg-[#FFF7ED] text-[#C2410C]'
                : 'border border-transparent text-[#57534E] hover:bg-[#F5F5F4] hover:text-[#1C1917]'
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#FAFAF9] text-[#1C1917]">
      {/* Desktop Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-[#E7E5E4] bg-white lg:flex">
        <div className="flex h-16 items-center gap-2.5 border-b border-[#E7E5E4] px-4">
          <div className="flex h-9 w-9 items-center justify-center rounded bg-[#C2410C] text-sm font-bold text-white">
            DD
          </div>
          <div className="leading-tight">
            <div className="text-sm font-bold text-[#1C1917]">Dhaba Dost</div>
            <div className="text-xs text-[#57534E]">Subscription Admin</div>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">{renderNavList()}</div>
        <div className="border-t border-[#E7E5E4] p-4 text-xs text-[#57534E]">
          <div className="font-semibold text-[#1C1917]">Control Plane</div>
          <div className="mt-0.5">admin.aapkadomain.com</div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative flex w-72 max-w-[85vw] flex-col border-r border-[#E7E5E4] bg-white">
            <div className="flex h-16 items-center justify-between border-b border-[#E7E5E4] px-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded bg-[#C2410C] text-sm font-bold text-white">
                  DD
                </div>
                <div className="leading-tight">
                  <div className="text-sm font-bold">Dhaba Dost</div>
                  <div className="text-xs text-[#57534E]">Admin Panel</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="inline-flex min-h-[44px] items-center gap-1 rounded px-2 text-sm font-medium text-[#57534E] hover:bg-[#F5F5F4]"
              >
                <X className="h-4 w-4" />
                <span>Close</span>
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">{renderNavList()}</div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-h-screen flex-col lg:pl-60">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 border-b border-[#E7E5E4] bg-white px-4 py-2.5 lg:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded border border-[#E7E5E4] bg-white px-3 text-sm font-semibold text-[#1C1917] lg:hidden"
            >
              <Menu className="h-4 w-4" />
              <span>Menu</span>
            </button>

            {/* Always-visible Global Search */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onGlobalSearchSubmit();
              }}
              className="relative flex min-w-[200px] flex-1 items-center"
            >
              <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[#57534E]" />
              <input
                type="search"
                value={globalSearch}
                onChange={(e) => onGlobalSearchChange(e.target.value)}
                placeholder="Search dhaba ID, name, or phone..."
                aria-label="Global customer search"
                className="min-h-[44px] w-full rounded border border-[#D6D3D1] bg-[#FAFAF9] pl-9 pr-20 text-sm text-[#1C1917] placeholder:text-[#78716C] focus:border-[#C2410C] focus:bg-white"
              />
              <button
                type="submit"
                className="absolute right-1.5 inline-flex min-h-[34px] items-center rounded bg-[#C2410C] px-3 text-xs font-semibold text-white hover:bg-[#9A3412]"
              >
                Find
              </button>
            </form>

            {/* TOTP 2FA Status Badge (honest until AAL2 enforcement is enabled) */}
            <div
              title="Enable and enforce Supabase Auth TOTP (aal2) before production go-live."
              className="hidden items-center gap-1.5 rounded border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-1.5 text-xs font-semibold text-[#B45309] sm:inline-flex"
            >
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>2FA Recommended (TOTP)</span>
            </div>

            {/* Signed-in Admin + Refresh + Sign Out */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded border border-[#D6D3D1] bg-white px-3 text-xs font-semibold text-[#1C1917] hover:bg-[#F5F5F4] disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Refresh</span>
              </button>
              <div className="hidden items-center gap-2 rounded border border-[#E7E5E4] bg-[#FAFAF9] px-2.5 py-1.5 md:flex">
                <span className="max-w-[140px] truncate text-xs font-semibold text-[#1C1917]">
                  {currentAdmin?.name ?? 'Admin'}
                </span>
                <span
                  className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-semibold ${roleMeta.badgeClass}`}
                >
                  {roleMeta.label}
                </span>
              </div>
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded border border-[#E7E5E4] bg-white px-3 text-xs font-semibold text-[#57534E] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1400px] flex-1 p-4 lg:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
