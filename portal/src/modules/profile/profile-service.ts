import { API_ENDPOINTS } from "@/constants";
import { apiClient } from "@/lib/api-client";
import type { ThemePref, User } from "@/types";

export const profileService = {
  async updateProfile(payload: {
    name: string;
  }): Promise<{ user: User; email_changed: boolean }> {
    const { data } = await apiClient.patch<{
      user: User;
      email_changed: boolean;
    }>(API_ENDPOINTS.PROFILE, payload);
    return data;
  },

  async updatePassword(payload: {
    current_password: string;
    password: string;
    password_confirmation: string;
  }): Promise<void> {
    await apiClient.put(API_ENDPOINTS.PROFILE_PASSWORD, payload);
  },

  async updateTheme(theme: ThemePref): Promise<void> {
    await apiClient.put(API_ENDPOINTS.PROFILE_THEME, { theme });
  },
};
