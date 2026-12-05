import { API_ENDPOINTS } from "@/constants";
import { apiClient } from "@/lib/api-client";
import type { PaginationMeta, TokenItem } from "@/types";

export interface TokensResponse {
  data: TokenItem[];
  meta: PaginationMeta;
}

export const tokensService = {
  async list(params: {
    q?: string;
    status?: string;
    page?: number;
    per_page?: number;
  }): Promise<TokensResponse> {
    const { data } = await apiClient.get<TokensResponse>(API_ENDPOINTS.TOKENS, {
      params,
    });
    return data;
  },

  async create(payload: {
    name: string;
    expires_days?: number;
  }): Promise<{ id: number; token: string }> {
    const { data } = await apiClient.post<{ id: number; token: string }>(
      API_ENDPOINTS.TOKENS,
      payload,
    );
    return data;
  },

  async revoke(id: number): Promise<void> {
    await apiClient.delete(`${API_ENDPOINTS.TOKENS}/${id}`);
  },
};
