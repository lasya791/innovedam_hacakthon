import { create } from 'zustand';
import { queryClient } from '../lib/queryClient';

export interface AppUser {
  id: string;
  email: string;
  name: string;
  appRole: 'ADMIN' | 'MANAGER' | 'TEAM_LEAD' | 'STAFF' | 'EXTERNAL';
  accountStatus?: 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'OFFBOARDED';
  organizationId?: string | null;
  organizationName?: string | null;
  team?: string | null;
  supervisedTeams?: string[];
  personId?: string | null;
  authProvider?: string;
}

export type WorkspaceTab =
  | 'timeline'
  | 'directory'
  | 'tasks'
  | 'meetings'
  | 'chat'
  | 'whiteboard'
  | 'admin'
  | 'evaluate';

interface AppState {
  token: string | null;
  user: AppUser | null;
  selectedProjectId: string;
  asOf: string;
  sidebarOpen: boolean;
  activeTab: WorkspaceTab;
  theme: 'dark' | 'light';
  setAuth: (token: string, user: AppUser) => void;
  logout: () => void;
  setSelectedProjectId: (id: string) => void;
  setAsOf: (dateStr: string) => void;
  setSidebarOpen: (open: boolean) => void;
  setActiveTab: (tab: WorkspaceTab) => void;
  toggleTheme: () => void;
}

function readStoredUser(): AppUser | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem('nexus_user');
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && parsed.id ? (parsed as AppUser) : null;
  } catch {
    localStorage.removeItem('nexus_user');
    localStorage.removeItem('nexus_token');
    return null;
  }
}

const savedToken = typeof window !== 'undefined' ? localStorage.getItem('nexus_token') : null;
const savedUser = readStoredUser();
const savedTheme = (typeof window !== 'undefined' ? localStorage.getItem('onestop_theme') : null) as
  | 'dark'
  | 'light'
  | null;

export const useAppStore = create<AppState>((set, get) => ({
  token: savedToken && savedUser ? savedToken : null,
  user: savedToken && savedUser ? savedUser : null,
  selectedProjectId: 'P001',
  asOf: '2026-10-15T23:59',
  sidebarOpen: true,
  activeTab: 'timeline',
  theme: savedTheme === 'light' ? 'light' : 'dark',
  setAuth: (token, user) => {
    const prevUserId = get().user?.id;
    if (prevUserId && prevUserId !== user.id) {
      queryClient.clear();
    }
    localStorage.setItem('nexus_token', token);
    localStorage.setItem('nexus_user', JSON.stringify(user));
    set({ token, user });
  },
  logout: () => {
    localStorage.removeItem('nexus_token');
    localStorage.removeItem('nexus_user');
    queryClient.clear();
    set({ token: null, user: null });
  },
  setSelectedProjectId: (selectedProjectId) => set({ selectedProjectId }),
  setAsOf: (asOf) => set({ asOf }),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  setActiveTab: (activeTab) => set({ activeTab }),
  toggleTheme: () =>
    set((s) => {
      const next = s.theme === 'dark' ? 'light' : 'dark';
      localStorage.setItem('onestop_theme', next);
      return { theme: next };
    }),
}));
