import { API_ENDPOINTS } from "@/constants";
import { apiClient } from "@/lib/api-client";
import type { InstallInfo } from "@/types";

export const installService = {
  async getInfo(): Promise<InstallInfo> {
    const { data } = await apiClient.get<InstallInfo>(API_ENDPOINTS.INSTALL);
    return data;
  },
};
