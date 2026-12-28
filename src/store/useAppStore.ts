import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Language, Role } from '@/types/domain';

interface SessionUser {
  id: string;
  name: string;
  role: Role;
}

interface AppState {
  restaurantId: string | null;
  currentUser: SessionUser | null;
  language: Language;
  isOnline: boolean;
  soundEnabled: boolean;
  setRestaurantId: (id: string) => void;
  setCurrentUser: (user: SessionUser | null) => void;
  setLanguage: (lang: Language) => void;
  toggleLanguage: () => void;
  setOnline: (online: boolean) => void;
  toggleSound: () => void;
  logout: () => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      restaurantId: null,
      currentUser: null,
      language: 'hi',
      isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
      soundEnabled: true,
      setRestaurantId: (id) => set({ restaurantId: id }),
      setCurrentUser: (user) => set({ currentUser: user }),
      setLanguage: (language) => set({ language }),
      toggleLanguage: () => set((s) => ({ language: s.language === 'hi' ? 'en' : 'hi' })),
      setOnline: (isOnline) => set({ isOnline }),
      toggleSound: () => set((s) => ({ soundEnabled: !s.soundEnabled })),
      logout: () => set({ currentUser: null }),
    }),
    {
      name: 'dhaba-dost-state',
      partialize: (s) => ({
        restaurantId: s.restaurantId,
        currentUser: s.currentUser,
        language: s.language,
        soundEnabled: s.soundEnabled,
      }),
    }
  )
);
