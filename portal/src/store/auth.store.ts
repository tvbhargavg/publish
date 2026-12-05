import { create } from "zustand";
import type { PublicConfig, User } from "@/types";

interface AuthState {
  user: User | null;
  config: PublicConfig | null;
  setUser: (user: User | null) => void;
  setConfig: (config: PublicConfig | null) => void;
  clear: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  config: null,
  setUser: (user) => set({ user }),
  setConfig: (config) => set({ config }),
  clear: () => set({ user: null }),
}));
