import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Home,
  LayoutGrid,
  ChefHat,
  Receipt,
  UtensilsCrossed,
  BarChart3,
  MoreHorizontal,
  Wifi,
  WifiOff,
  RefreshCw,
  LogOut,
  Languages,
  AlertTriangle,
} from 'lucide-react';
import { db } from '@/lib/db';
import { flushSyncQueue } from '@/lib/dataLayer';
import { t, type TranslationKey } from '@/lib/i18n';
import { useAppStore } from '@/store/useAppStore';
import type { Role } from '@/types/domain';
import { Button, Modal } from '@/components/ui/Primitives';

interface NavItem {
  to: string;
  labelKey: TranslationKey;
  icon: React.ComponentType<{ className?: string }>;
  roles: Role[];
  mobile: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', labelKey: 'navHome', icon: Home, roles: ['owner', 'cashier', 'waiter'], mobile: true },
  { to: '/tables', labelKey: 'navTables', icon: LayoutGrid, roles: ['owner', 'cashier', 'waiter'], mobile: true },
  { to: '/kitchen', labelKey: 'navKitchen', icon: ChefHat, roles: ['owner', 'cashier', 'waiter', 'kitchen'], mobile: true },
  { to: '/bills', labelKey: 'navBills', icon: Receipt, roles: ['owner', 'cashier'], mobile: true },
  { to: '/menu', labelKey: 'navMenu', icon: UtensilsCrossed, roles: ['owner'], mobile: false },
  { to: '/reports', labelKey: 'navReports', icon: BarChart3, roles: ['owner'], mobile: false },
  { to: '/more', labelKey: 'navMore', icon: MoreHorizontal, roles: ['owner', 'cashier'], mobile: true },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const restaurantId = useAppStore((s) => s.restaurantId);
  const currentUser = useAppStore((s) => s.currentUser);
  const language = useAppStore((s) => s.language);
  const isOnline = useAppStore((s) => s.isOnline);
  const toggleLanguage = useAppStore((s) => s.toggleLanguage);
  const logout = useAppStore((s) => s.logout);

  const [syncing, setSyncing] = useState(false);
  const [logoutWarnOpen, setLogoutWarnOpen] = useState(false);
  const [failedSyncOpen, setFailedSyncOpen] = useState(false);

  const restaurant = useLiveQuery(
    () => (restaurantId ? db.restaurants.get(restaurantId) : undefined),
    [restaurantId]
  );

  const pendingCount =
    useLiveQuery(
      () =>
        restaurantId
          ? db.sync_queue
              .where('restaurant_id')
              .equals(restaurantId)
              .filter((q) => q.status === 'pending' || q.status === 'failed')
              .count()
          : 0,
      [restaurantId]
    ) ?? 0;

  const failedItems =
    useLiveQuery(
      () =>
        restaurantId
          ? db.sync_queue
              .where('restaurant_id')
              .equals(restaurantId)
              .filter((q) => q.status === 'failed')
              .toArray()
          : [],
      [restaurantId]
    ) ?? [];

  const role: Role = currentUser?.role ?? 'waiter';
  const desktopNav = NAV_ITEMS.filter((item) => item.roles.includes(role));
  const mobileNav = NAV_ITEMS.filter((item) => item.mobile && item.roles.includes(role));

  const handleSync = async () => {
    if (!restaurantId || syncing) return;
    setSyncing(true);
    try {
      await flushSyncQueue(restaurantId, { forceRetry: true });
    } finally {
      setSyncing(false);
    }
  };

  const handleLogoutClick = () => {
    if (pendingCount > 0) {
      setLogoutWarnOpen(true);
    } else {
      logout();
      navigate('/login');
    }
  };

  const confirmLogout = () => {
    setLogoutWarnOpen(false);
    logout();
    navigate('/login');
  };

  const roleLabelKey: Record<Role, TranslationKey> = {
    owner: 'roleOwner',
    cashier: 'roleCashier',
    waiter: 'roleWaiter',
    kitchen: 'roleKitchen',
  };

  return (
    <div className="min-h-dvh bg-bg text-ink flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:flex-col md:w-60 md:shrink-0 bg-surface border-r border-border md:sticky md:top-0 md:h-dvh">
        <div className="px-4 py-4 border-b border-border">
          <div className="text-xl font-bold text-primary leading-tight truncate">
            {t('appName', language)}
          </div>
          <div className="text-sm text-muted truncate mt-0.5">
            {restaurant?.name ?? t('tagline', language)}
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {desktopNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  [
                    'flex items-center gap-3 min-h-[48px] px-3 rounded-xl text-base font-semibold transition-colors border',
                    isActive
                      ? 'bg-primary-soft text-primary border-primary/25'
                      : 'text-ink border-transparent hover:bg-bg',
                  ].join(' ')
                }
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span>{t(item.labelKey, language)}</span>
              </NavLink>
            );
          })}
        </nav>

        {currentUser && (
          <div className="p-3 border-t border-border bg-bg/50">
            <div className="text-sm font-bold text-ink truncate">{currentUser.name}</div>
            <div className="text-xs font-semibold text-muted">
              {t(roleLabelKey[currentUser.role], language)}
            </div>
          </div>
        )}
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="sticky top-0 z-30 bg-surface border-b border-border px-3 sm:px-4 py-2 flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-base sm:text-lg font-bold text-ink truncate md:hidden">
              {restaurant?.name ?? t('appName', language)}
            </div>
            <div className="hidden md:flex items-center gap-2 text-base font-bold text-ink truncate">
              <span className="truncate">{restaurant?.name ?? t('appName', language)}</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Online/Offline + Sync button */}
            <button
              type="button"
              onClick={handleSync}
              disabled={syncing}
              className={[
                'inline-flex items-center gap-1.5 min-h-[44px] px-2.5 sm:px-3 rounded-xl border text-xs sm:text-sm font-semibold cursor-pointer transition-colors',
                isOnline
                  ? 'bg-success-soft text-success border-success/30 hover:bg-green-100'
                  : 'bg-warning-soft text-warning border-warning/30 hover:bg-amber-100',
              ].join(' ')}
              title={t('syncNow', language)}
            >
              {syncing ? (
                <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
              ) : isOnline ? (
                <Wifi className="w-4 h-4 shrink-0" />
              ) : (
                <WifiOff className="w-4 h-4 shrink-0" />
              )}
              <span className="hidden sm:inline">
                {isOnline ? t('online', language) : t('offline', language)}
              </span>
              {pendingCount > 0 && (
                <span className="tabular-nums font-bold px-1.5 py-0.5 rounded-full bg-warning text-white text-xs">
                  {pendingCount}
                </span>
              )}
            </button>

            {failedItems.length > 0 && (
              <button
                type="button"
                onClick={() => setFailedSyncOpen(true)}
                className="inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded-xl border border-danger/30 bg-danger-soft text-danger text-xs font-bold cursor-pointer hover:bg-red-100"
              >
                <span className="hidden sm:inline">
                  {language === 'hi' ? 'सिंक फेल' : 'Failed'}
                </span>
                <span className="tabular-nums px-1.5 py-0.5 rounded-full bg-danger text-white text-xs">
                  {failedItems.length}
                </span>
              </button>
            )}

            {/* Language toggle */}
            <button
              type="button"
              onClick={toggleLanguage}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-2.5 sm:px-3 rounded-xl border border-border bg-surface text-ink text-xs sm:text-sm font-bold hover:bg-bg cursor-pointer"
            >
              <Languages className="w-4 h-4 text-primary shrink-0" />
              <span>{language === 'hi' ? 'EN' : 'हिंदी'}</span>
            </button>

            {/* Logout */}
            <button
              type="button"
              onClick={handleLogoutClick}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-2.5 sm:px-3 rounded-xl border border-border bg-surface text-danger text-xs sm:text-sm font-semibold hover:bg-danger-soft cursor-pointer"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{t('logout', language)}</span>
            </button>
          </div>
        </header>

        {/* Page body */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-4 md:px-6 py-4 pb-24 md:pb-8">
          {children}
        </main>
      </div>

      {/* Mobile Fixed Bottom Nav */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-surface border-t border-border pb-safe">
        <div className="flex items-stretch justify-around">
          {mobileNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  [
                    'flex-1 flex flex-col items-center justify-center gap-0.5 min-h-[60px] px-1 py-1.5 text-xs font-semibold transition-colors',
                    isActive ? 'text-primary bg-primary-soft/70' : 'text-muted hover:text-ink',
                  ].join(' ')
                }
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span className="truncate max-w-full">{t(item.labelKey, language)}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>

      {/* Failed Sync Items Modal */}
      <Modal
        open={failedSyncOpen}
        onClose={() => setFailedSyncOpen(false)}
        title={language === 'hi' ? 'सिंक में त्रुटि' : 'Failed Sync Items'}
        closeLabel={language === 'hi' ? 'बंद करें' : 'Close'}
        maxWidthClass="max-w-md"
        footer={
          <div className="flex flex-col sm:flex-row gap-2">
            <Button
              variant="secondary"
              fullWidth
              onClick={() => setFailedSyncOpen(false)}
            >
              {language === 'hi' ? 'बंद करें' : 'Close'}
            </Button>
            <Button
              variant="primary"
              fullWidth
              disabled={syncing}
              onClick={async () => {
                await handleSync();
              }}
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
              <span>{language === 'hi' ? 'दोबारा भेजें' : 'Retry Now'}</span>
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-muted">
            {language === 'hi'
              ? 'ये रिकॉर्ड अभी क्लाउड पर सेव नहीं हुए। इंटरनेट चेक करके दोबारा कोशिश करें।'
              : 'These items could not be synced to the cloud yet. Check your connection and retry.'}
          </p>
          <div className="max-h-64 overflow-y-auto space-y-2">
            {failedItems.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-danger/20 bg-danger-soft/50 p-3 text-xs space-y-1"
              >
                <div className="flex items-center justify-between font-bold text-ink">
                  <span className="uppercase">{item.table}</span>
                  <span className="tabular-nums text-danger">
                    {language === 'hi' ? `कोशिश ${item.attempts}` : `Attempts: ${item.attempts}`}
                  </span>
                </div>
                <div className="text-danger break-words">
                  {item.last_error || (language === 'hi' ? 'नेटवर्क एरर' : 'Network error')}
                </div>
              </div>
            ))}
          </div>
        </div>
      </Modal>

      {/* Pending sync warning modal before logout */}
      <Modal
        open={logoutWarnOpen}
        onClose={() => setLogoutWarnOpen(false)}
        title={language === 'hi' ? 'सिंक बाकी है!' : 'Unsynced Data Warning'}
        closeLabel={t('cancel', language)}
        maxWidthClass="max-w-md"
        footer={
          <div className="flex flex-col sm:flex-row gap-2">
            <Button
              variant="primary"
              fullWidth
              onClick={async () => {
                await handleSync();
                setLogoutWarnOpen(false);
              }}
            >
              <RefreshCw className="w-4 h-4" />
              <span>{t('syncNow', language)}</span>
            </Button>
            <Button variant="danger" fullWidth onClick={confirmLogout}>
              <LogOut className="w-4 h-4" />
              <span>{t('logout', language)}</span>
            </Button>
          </div>
        }
      >
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-6 h-6 text-warning shrink-0 mt-0.5" />
          <p className="text-base text-ink">
            {language === 'hi'
              ? `${pendingCount} रिकॉर्ड अभी सर्वर पर सिंक नहीं हुए हैं। फिर भी डेटा इस डिवाइस पर सुरक्षित रहेगा। क्या आप पहले सिंक करना चाहते हैं?`
              : `${pendingCount} records have not been synced yet. Your data stays safe on this device. Would you like to sync first?`}
          </p>
        </div>
      </Modal>
    </div>
  );
}
