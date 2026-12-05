"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { reservationsService } from "./reservations-service";

export function useReservationsQuery(params: {
  q?: string;
  page?: number;
  per_page?: number;
}) {
  return useQuery({
    queryKey: ["reservations", params],
    queryFn: () => reservationsService.list(params),
  });
}

export function useCreateReservationMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (subdomain: string) => reservationsService.create(subdomain),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["reservations"] });
    },
  });
}

export function useDeleteReservationMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => reservationsService.remove(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["reservations"] });
    },
  });
}
