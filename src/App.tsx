import { lazy, Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ensureSeeded } from '@/lib/seed';
import { useAppStore } from '@/store/useAppStore';
import { AppShell } from '@/components/AppShell';
import { LoginPage } from '@/pages/LoginPage';
import { HomePage } from '@/pages/HomePage';
import { TablesPage } from '@/pages/TablesPage';
import { OrderPage } from '@/pages/OrderPage';
import { PaymentPage } from '@/pages/PaymentPage';

// Code-split heavier / secondary routes for faster cold loads on slow 3G
const OnboardingPage = lazy(() =>
  import('@/pages/OnboardingPage').then((m) => ({ default: m.OnboardingPage }))
);
const KitchenPage = lazy(() =>
  import('@/pages/KitchenPage').then((m) => ({ default: m.KitchenPage }))
);
const BillsPage = lazy(() =>
  import('@/pages/BillsPage').then((m) => ({ default: m.BillsPage }))
);
const MenuPage = lazy(() =>
  import('@/pages/MenuPage').then((m) => ({ default: m.MenuPage }))
);
const ReportsPage = lazy(() =>
  import('@/pages/ReportsPage').then((m) => ({ default: m.ReportsPage }))
);
const MorePage = lazy(() =>
  import('@/pages/MorePage').then((m) => ({ default: m.MorePage }))
);
const LandingPage = lazy(() =>
  import('@/pages/LandingPage').then((m) => ({ default: m.LandingPage }))
);
const PaymentStatusPage = lazy(() =>
  import('@/pages/PaymentStatusPage').then((m) => ({ default: m.PaymentStatusPage }))
);
const LegalPage = lazy(() =>
  import('@/pages/LegalPage').then((m) => ({ default: m.LegalPage }))
);

function RouteFallback() {
  return (
    <div className="flex min-h-[40dvh] items-center justify-center p-6 text-sm font-semibold text-[#57534E]">
      Loading...
    </div>
  );
}

export function App() {
  const { restaurantId, currentUser, setRestaurantId, setOnline } = useAppStore();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    ensureSeeded().then((id) => {
      if (!active) return;
      if (!restaurantId) setRestaurantId(id);
      setReady(true);
    });
    return () => {
      active = false;
    };
  }, [restaurantId, setRestaurantId]);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [setOnline]);

  if (!ready || !restaurantId) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center bg-[#FAFAF9] text-[#1C1917] p-6">
        <div className="w-12 h-12 rounded-xl bg-[#C2410C] text-white flex items-center justify-center font-bold text-xl mb-4">
          DD
        </div>
        <p className="text-lg font-semibold">Dhaba Dost</p>
        <p className="text-sm text-[#57534E] mt-1">Loading local offline database...</p>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <BrowserRouter>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/welcome" element={<LandingPage />} />
            <Route path="/pricing" element={<LandingPage />} />
            <Route path="/payment-status" element={<PaymentStatusPage />} />
            <Route path="/privacy" element={<LegalPage type="privacy" />} />
            <Route path="/terms" element={<LegalPage type="terms" />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="*" element={<Navigate to="/login" replace />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    );
  }

  return (
    <BrowserRouter>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/welcome" element={<LandingPage />} />
          <Route path="/pricing" element={<LandingPage />} />
          <Route path="/payment-status" element={<PaymentStatusPage />} />
          <Route path="/privacy" element={<LegalPage type="privacy" />} />
          <Route path="/terms" element={<LegalPage type="terms" />} />
          <Route
            path="*"
            element={
              <AppShell>
                <Suspense fallback={<RouteFallback />}>
                  <Routes>
                    <Route path="/" element={<HomePage />} />
                    <Route path="/onboarding" element={<OnboardingPage />} />
                    <Route path="/tables" element={<TablesPage />} />
                    <Route path="/order/:orderId" element={<OrderPage />} />
                    <Route path="/pay/:orderId" element={<PaymentPage />} />
                    <Route path="/kitchen" element={<KitchenPage />} />
                    <Route path="/bills" element={<BillsPage />} />
                    <Route path="/menu" element={<MenuPage />} />
                    <Route path="/reports" element={<ReportsPage />} />
                    <Route path="/more" element={<MorePage />} />
                    <Route
                      path="*"
                      element={<Navigate to={currentUser.role === 'kitchen' ? '/kitchen' : '/'} replace />}
                    />
                  </Routes>
                </Suspense>
              </AppShell>
            }
          />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

export default App;
