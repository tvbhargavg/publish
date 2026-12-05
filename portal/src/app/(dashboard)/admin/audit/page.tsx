"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { type ColumnDef } from "@tanstack/react-table";
import { useTranslations } from "next-intl";
import { DataTable } from "@/components/shared/data-table";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { formatDateTime } from "@/lib/utils";
import { adminService } from "@/modules/admin/admin-service";
import { AdminTabs } from "@/modules/admin/components/admin-tabs";
import type { AuditLogItem } from "@/types";

export default function AdminAuditPage(): React.ReactElement {
  const t = useTranslations("admin");
  const [search, setSearch] = React.useState("");
  const debouncedSearch = useDebouncedValue(search, 250);
  const [page, setPage] = React.useState(1);
  const [perPage, setPerPage] = React.useState(10);

  const query = useQuery({
    queryKey: ["admin", "audit", { q: debouncedSearch, page, perPage }],
    queryFn: () =>
      adminService.listAuditLogs({
        q: debouncedSearch || undefined,
        page,
        per_page: perPage,
      }),
  });

  const columns = React.useMemo<ColumnDef<AuditLogItem, unknown>[]>(
    () => [
      {
        accessorKey: "created_at",
        header: t("colTime"),
        cell: ({ row }) => (
          <span className="font-mono text-xs">
            {formatDateTime(row.original.created_at, true)}
          </span>
        ),
      },
      {
        accessorKey: "actor_email",
        header: t("colActor"),
        cell: ({ row }) => row.original.actor_email ?? "—",
      },
      {
        accessorKey: "action",
        header: t("colAction"),
        cell: ({ row }) => (
          <span className="font-mono text-xs font-medium">
            {row.original.action}
          </span>
        ),
      },
      {
        id: "target",
        header: t("colTarget"),
        cell: ({ row }) =>
          row.original.target_type || row.original.target_id
            ? `${row.original.target_type ?? ""} ${row.original.target_id ?? ""}`.trim()
            : "—",
      },
      {
        accessorKey: "ip",
        header: t("colIp"),
        cell: ({ row }) => (
          <span className="font-mono text-xs">{row.original.ip ?? "—"}</span>
        ),
      },
    ],
    [t],
  );

  return (
    <div className="grid gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("auditSubtitle")}
        </p>
      </div>

      <AdminTabs />

      <DataTable
        data={query.data?.data ?? []}
        columns={columns}
        meta={query.data?.meta}
        loading={query.isLoading}
        search={search}
        searchPlaceholder={t("searchAuditPlaceholder")}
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
        emptyTitle={t("noAuditTitle")}
        emptyText={t("noAuditText")}
      />
    </div>
  );
}
