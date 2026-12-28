import { useState } from 'react';
import type { NavSection } from './types';
import { AdminShell } from './components/AdminShell';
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

  const handleNavigate = (next: NavSection) => {
    setSection(next);
    if (next !== 'customers') {
      setSelectedCustomerId(null);
    } else {
      setSelectedCustomerId(null);
    }
  };

  const handleOpenCustomer = (customerId: string) => {
    setSelectedCustomerId(customerId);
    setSection('customers');
  };

  const handleGlobalSearchSubmit = () => {
    setSelectedCustomerId(null);
    setSection('customers');
  };

  return (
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
    >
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
    </AdminShell>
  );
}

export default App;
