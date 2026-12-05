import { API_ENDPOINTS } from "@/constants";
import { apiClient } from "@/lib/api-client";
import type { PaginationMeta, TunnelItem, UsageSummary } from "@/types";

export interface ActiveTunnelsResponse {
  data: TunnelItem[];
  meta: PaginationMeta;
  active_count: number;
  limit: number;
}

export interface TunnelHistoryResponse {
  data: TunnelItem[];
  meta: PaginationMeta;
}

export const tunnelsService = {
  async listActive(params: {
    q?: string;
    page?: number;
    per_page?: number;
  }): Promise<ActiveTunnelsResponse> {
    const { data } = await apiClient.get<ActiveTunnelsResponse>(
      API_ENDPOINTS.TUNNELS,
      { params },
    );
    return data;
  },

  async listHistory(params: {
    q?: string;
    status?: string;
    period?: string;
    page?: number;
    per_page?: number;
  }): Promise<TunnelHistoryResponse> {
    const { data } = await apiClient.get<TunnelHistoryResponse>(
      API_ENDPOINTS.TUNNELS_HISTORY,
      { params },
    );
    return data;
  },

  async disconnect(id: string): Promise<void> {
    await apiClient.delete(`${API_ENDPOINTS.TUNNELS}/${id}`);
  },

  async getUsage(): Promise<UsageSummary> {
    const { data } = await apiClient.get<UsageSummary>(API_ENDPOINTS.USAGE);
    return data;
  },
};
