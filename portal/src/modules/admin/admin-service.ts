import { API_ENDPOINTS } from "@/constants";
import { apiClient } from "@/lib/api-client";
import type {
  AuditLogItem,
  PaginationMeta,
  TunnelItem,
  UpstreamCheckResult,
  UpstreamRouteItem,
  User,
} from "@/types";

export interface AdminUsersResponse {
  data: User[];
  meta: PaginationMeta;
  total_users: number;
}

export interface AdminTunnelsResponse {
  data: TunnelItem[];
  meta: PaginationMeta;
}

export interface AdminAuditResponse {
  data: AuditLogItem[];
  meta: PaginationMeta;
  actions: string[];
}

export interface AdminUpstreamsResponse {
  data: UpstreamRouteItem[];
  meta: PaginationMeta;
}

export const adminService = {
  async listUsers(params: {
    q?: string;
    plan?: string;
    status?: string;
    verified?: string;
    page?: number;
    per_page?: number;
  }): Promise<AdminUsersResponse> {
    const { data } = await apiClient.get<AdminUsersResponse>(
      API_ENDPOINTS.ADMIN_USERS,
      { params },
    );
    return data;
  },

  async createUser(payload: {
    name: string;
    email: string;
    password: string;
  }): Promise<{ id: number; user: User }> {
    const { data } = await apiClient.post<{ id: number; user: User }>(
      API_ENDPOINTS.ADMIN_USERS,
      payload,
    );
    return data;
  },

  async updateUser(
    id: number,
    payload: {
      tunnel_access?: boolean;
      max_tunnels?: number;
      max_reservations?: number;
      disabled?: boolean;
    },
  ): Promise<void> {
    await apiClient.patch(`${API_ENDPOINTS.ADMIN_USERS}/${id}`, payload);
  },

  async listTunnels(params: {
    q?: string;
    page?: number;
    per_page?: number;
  }): Promise<AdminTunnelsResponse> {
    const { data } = await apiClient.get<AdminTunnelsResponse>(
      API_ENDPOINTS.ADMIN_TUNNELS,
      { params },
    );
    return data;
  },

  async disconnectTunnel(id: string): Promise<void> {
    await apiClient.delete(`${API_ENDPOINTS.ADMIN_TUNNELS}/${id}`);
  },

  async listAuditLogs(params: {
    q?: string;
    action?: string;
    page?: number;
    per_page?: number;
  }): Promise<AdminAuditResponse> {
    const { data } = await apiClient.get<AdminAuditResponse>(
      API_ENDPOINTS.ADMIN_AUDIT,
      { params },
    );
    return data;
  },

  async listUpstreams(params: {
    q?: string;
    status?: string;
    page?: number;
    per_page?: number;
  }): Promise<AdminUpstreamsResponse> {
    const { data } = await apiClient.get<AdminUpstreamsResponse>(
      API_ENDPOINTS.ADMIN_UPSTREAMS,
      { params },
    );
    return data;
  },

  async createUpstream(payload: {
    subdomain: string;
    target_url: string;
    preserve_host?: boolean;
    enabled?: boolean;
    description?: string | null;
  }): Promise<UpstreamRouteItem> {
    const { data } = await apiClient.post<UpstreamRouteItem>(
      API_ENDPOINTS.ADMIN_UPSTREAMS,
      payload,
    );
    return data;
  },

  async updateUpstream(
    id: number,
    payload: {
      subdomain?: string;
      target_url?: string;
      preserve_host?: boolean;
      enabled?: boolean;
      description?: string | null;
    },
  ): Promise<UpstreamRouteItem> {
    const { data } = await apiClient.patch<UpstreamRouteItem>(
      `${API_ENDPOINTS.ADMIN_UPSTREAMS}/${id}`,
      payload,
    );
    return data;
  },

  async deleteUpstream(id: number): Promise<void> {
    await apiClient.delete(`${API_ENDPOINTS.ADMIN_UPSTREAMS}/${id}`);
  },

  async checkUpstream(id: number): Promise<UpstreamCheckResult> {
    const { data } = await apiClient.post<UpstreamCheckResult>(
      `${API_ENDPOINTS.ADMIN_UPSTREAMS}/${id}/check`,
    );
    return data;
  },
};
