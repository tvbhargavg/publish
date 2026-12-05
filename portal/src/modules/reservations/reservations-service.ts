import { API_ENDPOINTS } from "@/constants";
import { apiClient } from "@/lib/api-client";
import type { PaginationMeta, ReservationItem } from "@/types";

export interface ReservationsResponse {
  data: ReservationItem[];
  meta: PaginationMeta;
  used: number;
  limit: number;
}

export const reservationsService = {
  async list(params: {
    q?: string;
    page?: number;
    per_page?: number;
  }): Promise<ReservationsResponse> {
    const { data } = await apiClient.get<ReservationsResponse>(
      API_ENDPOINTS.RESERVATIONS,
      { params },
    );
    return data;
  },

  async create(subdomain: string): Promise<ReservationItem> {
    const { data } = await apiClient.post<ReservationItem>(
      API_ENDPOINTS.RESERVATIONS,
      { subdomain },
    );
    return data;
  },

  async remove(id: number): Promise<void> {
    await apiClient.delete(`${API_ENDPOINTS.RESERVATIONS}/${id}`);
  },
};
