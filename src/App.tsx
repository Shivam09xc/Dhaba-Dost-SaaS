import { lazy, Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { ensureSeeded } from '@/lib/seed';
import { useAppStore } from '@/store/useAppStore';
import { AppShell } from '@/components/AppShell';

// Code-split every route for fast cold loads on slow mobile networks
const LoginPage = lazy(() =>
  import('@/pages/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const HomePage = lazy(() =>
  import('@/pages/HomePage').then((m) => ({ default: m.HomePage }))
);
const TablesPage = lazy(() =>
  import('@/pages/TablesPage').then((m) => ({ default: m.TablesPage }))
);
const OrderPage = lazy(() =>
  import('@/pages/OrderPage').then((m) => ({ default: m.OrderPage }))
);
const PaymentPage = lazy(() =>
  import('@/pages/PaymentPage').then((m) => ({ default: m.PaymentPage }))
);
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
const ContactPage = lazy(() =>
  import('@/pages/ContactPage').then((m) => ({ default: m.ContactPage }))
);

function RouteFallback() {
  return (
    <div className="flex min-h-[40dvh] items-center justify-center p-6 text-sm font-semibold text-[#57534E]">
      Loading...
    </div>
  );
}

export function App() {
  const { restaurantId, currentUser, language, setRestaurantId, setOnline } = useAppStore();
  const [ready, setReady] = useState(false);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);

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

  useEffect(() => {
    const onSwUpdate = (event: Event) => {
      const worker = (event as CustomEvent<{ worker?: ServiceWorker }>).detail?.worker;
      if (worker) setWaitingWorker(worker);
    };
    window.addEventListener('dd-sw-update', onSwUpdate);
    return () => window.removeEventListener('dd-sw-update', onSwUpdate);
  }, []);

  const handleApplyUpdate = () => {
    if (!waitingWorker) return;
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    setWaitingWorker(null);
  };

  const updateBanner = waitingWorker ? (
    <div
      role="status"
      className="fixed bottom-20 left-3 right-3 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border border-[#C2410C]/30 bg-[#FFF7ED] px-4 py-3 text-sm font-semibold text-[#1C1917] shadow-sm md:bottom-4"
    >
      <span>
        {language === 'hi' ? 'नया अपडेट उपलब्ध है' : 'New update available'}
      </span>
      <button
        type="button"
        onClick={handleApplyUpdate}
        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#C2410C] px-3 text-xs font-bold text-white hover:bg-[#9A3412] cursor-pointer"
      >
        <RefreshCw className="h-3.5 w-3.5" />
        <span>{language === 'hi' ? 'अपडेट करें' : 'Refresh'}</span>
      </button>
    </div>
  ) : null;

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
        {updateBanner}
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/welcome" element={<LandingPage />} />
            <Route path="/pricing" element={<LandingPage />} />
            <Route path="/payment-status" element={<PaymentStatusPage />} />
            <Route path="/privacy" element={<LegalPage type="privacy" />} />
            <Route path="/terms" element={<LegalPage type="terms" />} />
            <Route path="/contact" element={<ContactPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="*" element={<LoginPage />} />
          </Routes>
        </Suspense>
        <SpeedInsights />
      </BrowserRouter>
    );
  }

  return (
    <BrowserRouter>
      {updateBanner}
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/welcome" element={<LandingPage />} />
          <Route path="/pricing" element={<LandingPage />} />
          <Route path="/payment-status" element={<PaymentStatusPage />} />
          <Route path="/privacy" element={<LegalPage type="privacy" />} />
          <Route path="/terms" element={<LegalPage type="terms" />} />
          <Route path="/contact" element={<ContactPage />} />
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
      <SpeedInsights />
    </BrowserRouter>
  );
}

export default App;
