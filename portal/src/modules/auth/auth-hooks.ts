"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { ROUTES } from "@/constants";
import { useAuthStore } from "@/store/auth.store";
import { authService } from "./auth-service";

export function usePublicConfigQuery() {
  const setConfig = useAuthStore((s) => s.setConfig);
  return useQuery({
    queryKey: ["public-config"],
    queryFn: async () => {
      const cfg = await authService.getConfig();
      setConfig(cfg);
      return cfg;
    },
    staleTime: 60_000,
  });
}

export function useLogoutMutation() {
  const router = useRouter();
  const qc = useQueryClient();
  const clear = useAuthStore((s) => s.clear);

  return useMutation({
    mutationFn: () => authService.logout(),
    onSettled: () => {
      clear();
      qc.clear();
      router.replace(ROUTES.LOGIN);
    },
  });
}
