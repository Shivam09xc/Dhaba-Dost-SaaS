import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import type { AdminRole, NavSection } from './types';
import { adminSupabase, isAdminSupabaseConfigured } from './lib/supabase';
import { normalizeAdminRole } from './lib/permissions';
import { useAdminStore } from './store/useAdminStore';
import { AdminShell } from './components/AdminShell';
import { AdminLoginPage } from './pages/AdminLoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { LeadsPage } from './pages/LeadsPage';
import { CustomersPage } from './pages/CustomersPage';
import { CustomerDetailPage } from './pages/CustomerDetailPage';
import { PlansPage } from './pages/PlansPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { AuditLogPage } from './pages/AuditLogPage';
import { AdminsPage } from './pages/AdminsPage';

export function App() {
  const [section, setSection] = useState<NavSection>('dashboard');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [authChecking, setAuthChecking] = useState(true);
  const [accessError, setAccessError] = useState<string | null>(null);

  const currentAdmin = useAdminStore((s) => s.currentAdmin);
  const loading = useAdminStore((s) => s.loading);
  const error = useAdminStore((s) => s.error);
  const setCurrentAdminProfile = useAdminStore((s) => s.setCurrentAdminProfile);
  const fetchAllData = useAdminStore((s) => s.fetchAllData);
  const clearError = useAdminStore((s) => s.clearError);
  const reset = useAdminStore((s) => s.reset);

  const verifySession = useCallback(async () => {
    if (!adminSupabase || !isAdminSupabaseConfigured) {
      setCurrentAdminProfile(null);
      setAuthChecking(false);
      return;
    }

    setAuthChecking(true);
    setAccessError(null);

    try {
      const { data: sessionData, error: sessionErr } = await adminSupabase.auth.getSession();
      if (sessionErr || !sessionData.session?.user) {
        reset();
        setAuthChecking(false);
        return;
      }

      const authUser = sessionData.session.user;
      const { data: adminRow, error: adminErr } = await adminSupabase
        .from('platform_admins')
        .select('id, auth_user_id, email, name, role, active, updated_at, created_at')
        .eq('auth_user_id', authUser.id)
        .eq('active', true)
        .maybeSingle();

      if (adminErr) {
        setAccessError(`Could not verify admin role: ${adminErr.message}`);
        await adminSupabase.auth.signOut();
        reset();
        setAuthChecking(false);
        return;
      }

      if (!adminRow) {
        setAccessError(
          `Access denied: ${authUser.email ?? 'this account'} is not an active platform admin.`,
        );
        await adminSupabase.auth.signOut();
        reset();
        setAuthChecking(false);
        return;
      }

      setCurrentAdminProfile({
        id: String(adminRow.id),
        name: String(adminRow.name ?? adminRow.email ?? 'Admin'),
        email: String(adminRow.email ?? authUser.email ?? ''),
        role: normalizeAdminRole(adminRow.role) as AdminRole,
        mfaEnabled: true,
        active: true,
        lastActiveAt: String(
          adminRow.updated_at ?? adminRow.created_at ?? new Date().toISOString(),
        ),
      });

      setAuthChecking(false);
      void fetchAllData();
    } catch (err) {
      setAccessError(err instanceof Error ? err.message : 'Session check failed.');
      reset();
      setAuthChecking(false);
    }
  }, [fetchAllData, reset, setCurrentAdminProfile]);

  useEffect(() => {
    void verifySession();
    if (!adminSupabase) return;
    const { data: sub } = adminSupabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        reset();
      } else if (event === 'SIGNED_IN') {
        void verifySession();
      }
    });
    return () => {
      sub.subscription.unsubscribe();
    };
  }, [reset, verifySession]);

  const handleSignOut = async () => {
    if (adminSupabase) {
      await adminSupabase.auth.signOut();
    }
    reset();
    setAccessError(null);
  };

  const handleNavigate = (next: NavSection) => {
    setSection(next);
    setSelectedCustomerId(null);
  };

  const handleOpenCustomer = (customerId: string) => {
    setSelectedCustomerId(customerId);
    setSection('customers');
  };

  const handleGlobalSearchSubmit = () => {
    setSelectedCustomerId(null);
    setSection('customers');
  };

  if (authChecking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAFAF9] text-sm font-medium text-[#57534E]">
        Verifying platform admin session...
      </div>
    );
  }

  if (!currentAdmin) {
    return (
      <>
        <AdminLoginPage
          accessError={accessError}
          onSignedIn={() => {
            void verifySession();
          }}
        />
        <SpeedInsights />
      </>
    );
  }

  return (
    <>
    <AdminShell
      activeSection={section}
      onNavigate={handleNavigate}
      globalSearch={searchQuery}
      onGlobalSearchChange={(val) => {
        setSearchQuery(val);
        if (section !== 'customers' && val.trim().length > 0) {
          setSelectedCustomerId(null);
          setSection('customers');
        }
      }}
      onGlobalSearchSubmit={handleGlobalSearchSubmit}
      onRefresh={() => void fetchAllData()}
      onSignOut={() => void handleSignOut()}
      loading={loading}
    >
      {error && (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]"
        >
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchAllData()}
              className="inline-flex min-h-[36px] items-center gap-1 rounded border border-[#FECACA] bg-white px-3 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEE2E2]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry</span>
            </button>
            <button
              type="button"
              onClick={clearError}
              className="inline-flex min-h-[36px] items-center rounded px-2 text-xs font-semibold text-[#B91C1C] hover:underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {loading && !useAdminStore.getState().lastLoadedAt ? (
        <div className="rounded-md border border-[#E7E5E4] bg-white p-10 text-center text-sm text-[#57534E]">
          Loading live Supabase data...
        </div>
      ) : (
        <>
          {section === 'dashboard' && (
            <DashboardPage
              onOpenCustomer={handleOpenCustomer}
              onViewAllCustomers={() => handleNavigate('customers')}
              onViewAuditLog={() => handleNavigate('audit')}
            />
          )}

          {section === 'leads' && <LeadsPage />}

          {section === 'customers' && selectedCustomerId && (
            <CustomerDetailPage
              customerId={selectedCustomerId}
              onBack={() => setSelectedCustomerId(null)}
            />
          )}

          {section === 'customers' && !selectedCustomerId && (
            <CustomersPage
              searchQuery={searchQuery}
              onSearchQueryChange={setSearchQuery}
              onOpenCustomer={handleOpenCustomer}
            />
          )}

          {section === 'plans' && <PlansPage />}

          {section === 'payments' && (
            <PaymentsPage onOpenCustomer={handleOpenCustomer} />
          )}

          {section === 'audit' && <AuditLogPage />}

          {section === 'admins' && <AdminsPage />}
        </>
      )}
    </AdminShell>
    <SpeedInsights />
  </>
  );
}

export default App;
