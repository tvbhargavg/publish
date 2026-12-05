"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { tokensService } from "./tokens-service";

export function useTokensQuery(params: {
  q?: string;
  status?: string;
  page?: number;
  per_page?: number;
}) {
  return useQuery({
    queryKey: ["tokens", params],
    queryFn: () => tokensService.list(params),
  });
}

export function useCreateTokenMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { name: string; expires_days?: number }) =>
      tokensService.create(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tokens"] });
    },
  });
}

export function useRevokeTokenMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => tokensService.revoke(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tokens"] });
    },
  });
}
