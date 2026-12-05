"use client";

import * as React from "react";
import { type ColumnDef } from "@tanstack/react-table";
import { useTranslations } from "next-intl";
import { DataTable } from "@/components/shared/data-table";
import { Badge } from "@/components/ui/badge";
import { SelectField } from "@/components/ui/select";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { formatBytes, formatDateTime } from "@/lib/utils";
import { useTunnelHistoryQuery } from "@/modules/tunnels/tunnels-hooks";
import type { TunnelItem } from "@/types";

export default function HistoryPage(): React.ReactElement {
  const t = useTranslations("history");
  const [search, setSearch] = React.useState("");
  const debouncedSearch = useDebouncedValue(search, 250);
  const [status, setStatus] = React.useState("");
  const [period, setPeriod] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [perPage, setPerPage] = React.useState(10);

  const query = useTunnelHistoryQuery({
    q: debouncedSearch || undefined,
    status: status || undefined,
    period: period || undefined,
    page,
    per_page: perPage,
  });

  const columns = React.useMemo<ColumnDef<TunnelItem, unknown>[]>(
    () => [
      {
        accessorKey: "subdomain",
        header: t("colSubdomain"),
        cell: ({ row }) => (
          <span className="font-medium">{row.original.subdomain}</span>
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
        accessorKey: "status",
        header: t("colStatus"),
        cell: ({ row }) => (
          <Badge
            variant={row.original.status === "active" ? "success" : "default"}
          >
            {row.original.status}
          </Badge>
        ),
      },
      {
        accessorKey: "started_at",
        header: t("colStarted"),
        cell: ({ row }) => formatDateTime(row.original.started_at),
      },
      {
        accessorKey: "closed_at",
        header: t("colClosed"),
        cell: ({ row }) => formatDateTime(row.original.closed_at),
      },
      {
        accessorKey: "close_reason",
        header: t("colReason"),
        cell: ({ row }) => row.original.close_reason ?? "—",
      },
      {
        accessorKey: "requests",
        header: t("colRequests"),
        cell: ({ row }) => row.original.requests.toLocaleString(),
      },
      {
        accessorKey: "bytes_in",
        header: t("colIn"),
        cell: ({ row }) => formatBytes(row.original.bytes_in),
      },
      {
        accessorKey: "bytes_out",
        header: t("colOut"),
        cell: ({ row }) => formatBytes(row.original.bytes_out),
      },
    ],
    [t],
  );

  const hasFilters = Boolean(debouncedSearch || status || period);

  return (
    <div className="grid gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
      </div>

      <DataTable
        data={query.data?.data ?? []}
        columns={columns}
        meta={query.data?.meta}
        loading={query.isLoading}
        search={search}
        searchPlaceholder={t("searchPlaceholder")}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        filters={
          <>
            <SelectField
              ariaLabel={t("colStatus")}
              value={status}
              onValueChange={(val) => {
                setStatus(val);
                setPage(1);
              }}
              options={[
                { value: "", label: t("allStatuses") },
                { value: "active", label: t("active") },
                { value: "closed", label: t("closed") },
              ]}
            />
            <SelectField
              ariaLabel="Period"
              value={period}
              onValueChange={(val) => {
                setPeriod(val);
                setPage(1);
              }}
              options={[
                { value: "", label: t("allTime") },
                { value: "7", label: t("last7Days") },
                { value: "30", label: t("last30Days") },
                { value: "90", label: t("last90Days") },
              ]}
            />
          </>
        }
        hasActiveFilters={hasFilters}
        onResetFilters={() => {
          setSearch("");
          setStatus("");
          setPeriod("");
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
    </div>
  );
}
