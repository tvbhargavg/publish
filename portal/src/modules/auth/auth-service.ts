import { API_ENDPOINTS } from "@/constants";
import { apiClient } from "@/lib/api-client";
import type { PublicConfig, User } from "@/types";

export const authService = {
  async getConfig(): Promise<PublicConfig> {
    const { data } = await apiClient.get<PublicConfig>(API_ENDPOINTS.CONFIG);
    return data;
  },

  async getSession(): Promise<{ user: User }> {
    const { data } = await apiClient.get<{ user: User }>(API_ENDPOINTS.SESSION);
    return data;
  },

  async login(payload: {
    email: string;
    password: string;
  }): Promise<{ user: User }> {
    const { data } = await apiClient.post<{ user: User }>(API_ENDPOINTS.LOGIN, {
      ...payload,
      mode: "web",
    });
    return data;
  },

  async register(payload: {
    name: string;
    email: string;
    password: string;
    password_confirmation: string;
  }): Promise<{ id: number; user: User }> {
    const { data } = await apiClient.post<{ id: number; user: User }>(
      API_ENDPOINTS.REGISTER,
      {
        ...payload,
        mode: "web",
      },
    );
    return data;
  },

  async logout(): Promise<void> {
    await apiClient.post(API_ENDPOINTS.LOGOUT);
  },

  async verifyEmail(params: {
    id: string;
    hash: string;
    expires: string;
    signature: string;
  }): Promise<{ verified: boolean }> {
    const { data } = await apiClient.get<{ verified: boolean }>(
      API_ENDPOINTS.VERIFY_EMAIL,
      { params },
    );
    return data;
  },

  async resendVerification(): Promise<{
    already_verified: boolean;
    sent: boolean;
  }> {
    const { data } = await apiClient.post<{
      already_verified: boolean;
      sent: boolean;
    }>(API_ENDPOINTS.RESEND_VERIFICATION);
    return data;
  },
};
