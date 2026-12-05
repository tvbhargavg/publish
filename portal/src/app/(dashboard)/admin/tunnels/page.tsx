"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ColumnDef } from "@tanstack/react-table";
import { Unplug } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { DataTable } from "@/components/shared/data-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { extractApiError } from "@/lib/api-client";
import { formatRelativeTime } from "@/lib/utils";
import { adminService } from "@/modules/admin/admin-service";
import { AdminTabs } from "@/modules/admin/components/admin-tabs";
import type { TunnelItem } from "@/types";

export default function AdminTunnelsPage(): React.ReactElement {
  const t = useTranslations("admin");
  const tt = useTranslations("tunnels");
  const qc = useQueryClient();

  const [search, setSearch] = React.useState("");
  const debouncedSearch = useDebouncedValue(search, 250);
  const [page, setPage] = React.useState(1);
  const [perPage, setPerPage] = React.useState(10);
  const [disconnectTarget, setDisconnectTarget] =
    React.useState<TunnelItem | null>(null);

  const query = useQuery({
    queryKey: ["admin", "tunnels", { q: debouncedSearch, page, perPage }],
    queryFn: () =>
      adminService.listTunnels({
        q: debouncedSearch || undefined,
        page,
        per_page: perPage,
      }),
    refetchInterval: 10_000,
  });

  const disconnectMutation = useMutation({
    mutationFn: (id: string) => adminService.disconnectTunnel(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "tunnels"] });
    },
  });

  const columns = React.useMemo<ColumnDef<TunnelItem, unknown>[]>(
    () => [
      {
        accessorKey: "user",
        header: t("colUser"),
        cell: ({ row }) => row.original.user ?? "—",
      },
      {
        accessorKey: "url",
        header: tt("colUrl"),
        cell: ({ row }) => (
          <a
            href={row.original.url}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-primary hover:underline"
          >
            {row.original.url}
          </a>
        ),
      },
      {
        accessorKey: "online",
        header: tt("colStatus"),
        cell: ({ row }) => (
          <Badge variant={row.original.online ? "success" : "default"}>
            {row.original.online ? tt("online") : tt("connecting")}
          </Badge>
        ),
      },
      {
        accessorKey: "started_at",
        header: tt("colStarted"),
        cell: ({ row }) => formatRelativeTime(row.original.started_at),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <div className="flex justify-end">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={tt("disconnect")}
              title={tt("disconnect")}
              onClick={() => setDisconnectTarget(row.original)}
              className="text-muted-foreground hover:bg-error-bg hover:text-destructive"
            >
              <Unplug className="size-4" />
            </Button>
          </div>
        ),
      },
    ],
    [t, tt],
  );

  const handleConfirm = async () => {
    if (!disconnectTarget) return;
    try {
      await disconnectMutation.mutateAsync(disconnectTarget.id);
      toast.success(tt("disconnectSuccess"));
      setDisconnectTarget(null);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  return (
    <div className="grid gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("tunnelsSubtitle")}
        </p>
      </div>

      <AdminTabs />

      <DataTable
        data={query.data?.data ?? []}
        columns={columns}
        meta={query.data?.meta}
        loading={query.isLoading}
        search={search}
        searchPlaceholder={t("searchTunnelsPlaceholder")}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        hasActiveFilters={Boolean(debouncedSearch)}
        onResetFilters={() => {
          setSearch("");
          setPage(1);
        }}
        onPageChange={setPage}
        onPerPageChange={(n) => {
          setPerPage(n);
          setPage(1);
        }}
        emptyTitle={t("noTunnelsTitle")}
        emptyText={t("noTunnelsText")}
      />

      <ConfirmDialog
        open={Boolean(disconnectTarget)}
        onOpenChange={(open) => {
          if (!open) setDisconnectTarget(null);
        }}
        title={tt("disconnectConfirmTitle")}
        description={tt("disconnectConfirmBody", {
          subdomain: disconnectTarget?.subdomain ?? "",
        })}
        confirmLabel={tt("disconnect")}
        loading={disconnectMutation.isPending}
        onConfirm={handleConfirm}
      />
    </div>
  );
}
