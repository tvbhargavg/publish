"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { tunnelsService } from "./tunnels-service";

export function useActiveTunnelsQuery(params: {
  q?: string;
  page?: number;
  per_page?: number;
}) {
  return useQuery({
    queryKey: ["tunnels", "active", params],
    queryFn: () => tunnelsService.listActive(params),
    refetchInterval: 10_000,
  });
}

export function useTunnelHistoryQuery(params: {
  q?: string;
  status?: string;
  period?: string;
  page?: number;
  per_page?: number;
}) {
  return useQuery({
    queryKey: ["tunnels", "history", params],
    queryFn: () => tunnelsService.listHistory(params),
  });
}

export function useUsageQuery() {
  return useQuery({
    queryKey: ["usage"],
    queryFn: () => tunnelsService.getUsage(),
    refetchInterval: 15_000,
  });
}

export function useDisconnectTunnelMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => tunnelsService.disconnect(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tunnels"] });
    },
  });
}
