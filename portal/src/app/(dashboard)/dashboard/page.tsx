"use client";

import * as React from "react";
import Link from "next/link";
import { type ColumnDef } from "@tanstack/react-table";
import { Activity, Unplug } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { CopyBox } from "@/components/shared/copy-box";
import { DataTable } from "@/components/shared/data-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ROUTES } from "@/constants";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { extractApiError } from "@/lib/api-client";
import { formatBytes, formatRelativeTime } from "@/lib/utils";
import {
  useActiveTunnelsQuery,
  useDisconnectTunnelMutation,
  useUsageQuery,
} from "@/modules/tunnels/tunnels-hooks";
import { useAuthStore } from "@/store/auth.store";
import type { TunnelItem } from "@/types";

export default function DashboardPage(): React.ReactElement {
  const t = useTranslations("tunnels");
  const ti = useTranslations("inspector");
  const user = useAuthStore((s) => s.user);
  const cfg = useAuthStore((s) => s.config);

  const [search, setSearch] = React.useState("");
  const debouncedSearch = useDebouncedValue(search, 250);
  const [page, setPage] = React.useState(1);
  const [perPage, setPerPage] = React.useState(10);
  const [disconnectTarget, setDisconnectTarget] =
    React.useState<TunnelItem | null>(null);

  const tunnelsQuery = useActiveTunnelsQuery({
    q: debouncedSearch || undefined,
    page,
    per_page: perPage,
  });
  const usageQuery = useUsageQuery();
  const disconnectMutation = useDisconnectTunnelMutation();

  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "http://localhost:3000";
  const examplePort = cfg?.example_port ?? 5003;

  const columns = React.useMemo<ColumnDef<TunnelItem, unknown>[]>(
    () => [
      {
        accessorKey: "url",
        header: t("colUrl"),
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
        accessorKey: "local_port",
        header: t("colPort"),
        cell: ({ row }) => (
          <span className="font-mono text-xs">{row.original.local_port}</span>
        ),
      },
      {
        accessorKey: "online",
        header: t("colStatus"),
        cell: ({ row }) => (
          <Badge variant={row.original.online ? "success" : "default"}>
            {row.original.online ? t("online") : t("connecting")}
          </Badge>
        ),
      },
      {
        accessorKey: "last_heartbeat",
        header: t("colHeartbeat"),
        cell: ({ row }) => formatRelativeTime(row.original.last_heartbeat),
      },
      {
        id: "traffic",
        header: ti("colTraffic"),
        cell: ({ row }) => {
          const reqs = row.original.stats?.requests ?? row.original.requests;
          const bytes =
            (row.original.stats?.bytes_in ?? row.original.bytes_in) +
            (row.original.stats?.bytes_out ?? row.original.bytes_out);
          return (
            <span className="text-xs text-muted-foreground">
              {ti("trafficSummary", {
                count: reqs,
                bytes: formatBytes(bytes),
              })}
            </span>
          );
        },
      },
      {
        accessorKey: "started_at",
        header: t("colStarted"),
        cell: ({ row }) => formatRelativeTime(row.original.started_at),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <div className="flex justify-end gap-1">
            <Link
              href={`${ROUTES.TUNNEL_DETAIL}/${row.original.id}`}
              aria-label={ti("inspectAction")}
              title={ti("inspectAction")}
              className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Activity className="size-4" />
            </Link>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => setDisconnectTarget(row.original)}
              aria-label={t("disconnect")}
              title={t("disconnect")}
              className="text-muted-foreground hover:bg-error-bg hover:text-destructive"
            >
              <Unplug className="size-4" />
            </Button>
          </div>
        ),
      },
    ],
    [t, ti],
  );

  const handleConfirmDisconnect = async () => {
    if (!disconnectTarget) return;
    try {
      await disconnectMutation.mutateAsync(disconnectTarget.id);
      toast.success(t("disconnectSuccess"));
      setDisconnectTarget(null);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  const activeCount = tunnelsQuery.data?.active_count ?? 0;
  const tunnelLimit = tunnelsQuery.data?.limit ?? user?.limits.max_tunnels ?? 1;
  const totalBytes =
    (usageQuery.data?.bytes_in ?? 0) + (usageQuery.data?.bytes_out ?? 0);

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("subtitle")}{" "}
          <Link href={ROUTES.INSTALL} className="text-primary hover:underline">
            {t("installLink")}
          </Link>
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <CardContent className="p-4">
            <div className="text-2xl font-bold">
              {activeCount} / {tunnelLimit}
            </div>
            <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
              <span>{t("activeTunnels")}</span>
              <Badge variant={user?.tunnel_access ? "primary" : "default"}>
                {user?.tunnel_access ? t("premium") : t("free")}
              </Badge>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="text-2xl font-bold">
              {(usageQuery.data?.requests ?? 0).toLocaleString()}
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              {t("requestsThisMonth")}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="text-2xl font-bold">{formatBytes(totalBytes)}</div>
            <div className="mt-1 text-xs text-muted-foreground">
              {t("trafficThisMonth")}{" "}
              {usageQuery.data?.monthly_bytes_limit
                ? t("trafficOfLimit", {
                    limit: formatBytes(usageQuery.data.monthly_bytes_limit),
                  })
                : ""}
            </div>
          </CardContent>
        </Card>
      </div>

      <DataTable
        data={tunnelsQuery.data?.data ?? []}
        columns={columns}
        meta={tunnelsQuery.data?.meta}
        loading={tunnelsQuery.isLoading}
        search={search}
        searchPlaceholder={t("searchPlaceholder")}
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
        emptyTitle={t("emptyTitle")}
        emptyText={t("emptyText")}
      />

      {activeCount === 0 && !debouncedSearch ? (
        <section className="grid gap-3">
          <h2 className="text-xs font-bold tracking-wider text-muted-foreground uppercase">
            {t("quickStartTitle")}
          </h2>
          <Card>
            <CardContent className="grid gap-4 p-5 text-sm">
              <div>
                <span className="font-semibold">{t("step1")}</span> (
                <Link
                  href={ROUTES.INSTALL}
                  className="text-primary hover:underline"
                >
                  {t("moreOptions")}
                </Link>
                )
              </div>
              <div className="grid gap-1.5">
                <span className="text-xs text-muted-foreground">
                  {t("linuxMac")}
                </span>
                <CopyBox text={`curl -fsSL ${origin}/install.sh | sh`} />
              </div>
              <div className="grid gap-1.5">
                <span className="text-xs text-muted-foreground">
                  {t("windowsPs")}
                </span>
                <CopyBox text={`irm ${origin}/install.ps1 | iex`} />
              </div>
              <div className="grid gap-1.5">
                <span className="font-semibold">
                  {t("step2")}{" "}
                  <Link
                    href={ROUTES.TOKENS}
                    className="text-primary hover:underline"
                  >
                    {t("tokensPage")}
                  </Link>
                </span>
                <CopyBox text="publish login" />
              </div>
              <div className="grid gap-1.5">
                <span className="font-semibold">
                  {t("step3", { port: examplePort })}
                </span>
                <CopyBox text={`publish http ${examplePort}`} />
              </div>
            </CardContent>
          </Card>
        </section>
      ) : null}

      <ConfirmDialog
        open={Boolean(disconnectTarget)}
        onOpenChange={(open) => {
          if (!open) setDisconnectTarget(null);
        }}
        title={t("disconnectConfirmTitle")}
        description={t("disconnectConfirmBody", {
          subdomain: disconnectTarget?.subdomain ?? "",
        })}
        confirmLabel={t("disconnect")}
        loading={disconnectMutation.isPending}
        onConfirm={handleConfirmDisconnect}
      />
    </div>
  );
}
