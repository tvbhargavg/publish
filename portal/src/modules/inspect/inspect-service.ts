import { API_ENDPOINTS } from "@/constants";
import { apiClient } from "@/lib/api-client";
import type {
  InspectLogEntry,
  InspectResponse,
  ShareTokenResult,
} from "@/types";

export type InspectScope = "tunnel" | "admin-tunnel" | "admin-upstream" | "public";

function basePathFor(scope: InspectScope, uuid: string): string {
  switch (scope) {
    case "tunnel":
      return `${API_ENDPOINTS.TUNNELS}/${uuid}`;
    case "admin-tunnel":
      return `${API_ENDPOINTS.ADMIN_TUNNELS}/${uuid}`;
    case "admin-upstream":
      return `${API_ENDPOINTS.ADMIN_UPSTREAMS}/${uuid}`;
    case "public":
      return `${API_ENDPOINTS.INSPECT}/${uuid}`;
  }
}

export const inspectService = {
  async fetchDetails(
    scope: InspectScope,
    uuid: string,
    token?: string,
  ): Promise<InspectResponse> {
    const base = basePathFor(scope, uuid);
    const url = scope === "public" ? base : `${base}/inspect`;
    const { data } = await apiClient.get<InspectResponse>(url, {
      ...(token ? { headers: { "X-Inspect-Token": token } } : {}),
    });
    return data;
  },

  async clearLogs(
    scope: InspectScope,
    uuid: string,
    token?: string,
  ): Promise<void> {
    const base = basePathFor(scope, uuid);
    const url = scope === "public" ? `${base}/clear` : `${base}/inspect/clear`;
    await apiClient.post(
      url,
      {},
      { ...(token ? { headers: { "X-Inspect-Token": token } } : {}) },
    );
  },

  async replayRequest(
    scope: InspectScope,
    uuid: string,
    requestId: string,
    token?: string,
  ): Promise<{ ok: boolean; entry?: InspectLogEntry | null }> {
    const base = basePathFor(scope, uuid);
    const url =
      scope === "public" ? `${base}/replay` : `${base}/inspect/replay`;
    const { data } = await apiClient.post<{
      ok: boolean;
      entry?: InspectLogEntry | null;
    }>(
      url,
      { request_id: requestId },
      { ...(token ? { headers: { "X-Inspect-Token": token } } : {}) },
    );
    return data;
  },

  async enableShare(
    scope: Exclude<InspectScope, "public">,
    uuid: string,
  ): Promise<ShareTokenResult> {
    const { data } = await apiClient.post<ShareTokenResult>(
      `${basePathFor(scope, uuid)}/share`,
    );
    return data;
  },

  async revokeShare(
    scope: Exclude<InspectScope, "public">,
    uuid: string,
  ): Promise<void> {
    await apiClient.delete(`${basePathFor(scope, uuid)}/share`);
  },
};
