"use client";

import * as React from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ColumnDef } from "@tanstack/react-table";
import { Activity, Eye, Pencil, Plus, Power, Trash2 } from "lucide-react";
import { useForm } from "react-hook-form";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { DataTable } from "@/components/shared/data-table";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SelectField } from "@/components/ui/select";
import { ROUTES } from "@/constants";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { extractApiError } from "@/lib/api-client";
import { formatBytes } from "@/lib/utils";
import { validators } from "@/lib/validators";
import { adminService } from "@/modules/admin/admin-service";
import { AdminTabs } from "@/modules/admin/components/admin-tabs";
import { useAuthStore } from "@/store/auth.store";
import type { UpstreamRouteItem } from "@/types";

interface UpstreamFormValues {
  subdomain: string;
  target_url: string;
  description: string;
  preserve_host: boolean;
  enabled: boolean;
}

const DEFAULT_VALUES: UpstreamFormValues = {
  subdomain: "",
  target_url: "",
  description: "",
  preserve_host: false,
  enabled: true,
};

export default function AdminUpstreamsPage(): React.ReactElement {
  const t = useTranslations("admin");
  const tc = useTranslations("common");
  const ti = useTranslations("inspector");
  const qc = useQueryClient();
  const cfg = useAuthStore((s) => s.config);

  const [search, setSearch] = React.useState("");
  const debouncedSearch = useDebouncedValue(search, 250);
  const [status, setStatus] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [perPage, setPerPage] = React.useState(10);

  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<UpstreamRouteItem | null>(null);
  const [formErr, setFormErr] = React.useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] =
    React.useState<UpstreamRouteItem | null>(null);
  const [checkingId, setCheckingId] = React.useState<number | null>(null);

  const query = useQuery({
    queryKey: [
      "admin",
      "upstreams",
      { q: debouncedSearch, status, page, perPage },
    ],
    queryFn: () =>
      adminService.listUpstreams({
        q: debouncedSearch || undefined,
        status: status || undefined,
        page,
        per_page: perPage,
      }),
  });

  const form = useForm<UpstreamFormValues>({ defaultValues: DEFAULT_VALUES });
  const watchedSubdomain = form.watch("subdomain");

  const openCreate = () => {
    setEditing(null);
    setFormErr(null);
    form.reset(DEFAULT_VALUES);
    setDialogOpen(true);
  };

  const openEdit = (route: UpstreamRouteItem) => {
    setEditing(route);
    setFormErr(null);
    form.reset({
      subdomain: route.subdomain,
      target_url: route.target_url,
      description: route.description ?? "",
      preserve_host: route.preserve_host,
      enabled: route.enabled,
    });
    setDialogOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: (values: UpstreamFormValues) => {
      const payload = {
        subdomain: values.subdomain.trim().toLowerCase(),
        target_url: values.target_url.trim(),
        description: values.description.trim() || null,
        preserve_host: values.preserve_host,
        enabled: values.enabled,
      };
      return editing
        ? adminService.updateUpstream(editing.id, payload)
        : adminService.createUpstream(payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "upstreams"] });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: (route: UpstreamRouteItem) =>
      adminService.updateUpstream(route.id, { enabled: !route.enabled }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "upstreams"] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => adminService.deleteUpstream(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "upstreams"] });
    },
  });

  const handleSave = async (values: UpstreamFormValues) => {
    setFormErr(null);
    try {
      await saveMutation.mutateAsync(values);
      toast.success(editing ? t("upstreamUpdated") : t("upstreamCreated"));
      setDialogOpen(false);
    } catch (err) {
      setFormErr(extractApiError(err).message);
    }
  };

  const handleToggle = React.useCallback(
    async (route: UpstreamRouteItem) => {
      try {
        await toggleMutation.mutateAsync(route);
        toast.success(t("upstreamUpdated"));
      } catch (err) {
        toast.error(extractApiError(err).message);
      }
    },
    [toggleMutation, t],
  );

  const handleCheck = React.useCallback(
    async (route: UpstreamRouteItem) => {
      setCheckingId(route.id);
      try {
        const res = await adminService.checkUpstream(route.id);
        if (!res.reachable) {
          toast.error(
            t("upstreamUnreachable", {
              error: res.error ?? "Connection failed",
            }),
          );
        } else if (res.location) {
          toast.success(
            t("upstreamRedirect", {
              status: res.status ?? 0,
              location: res.location,
              ms: res.latency_ms,
            }),
          );
        } else {
          toast.success(
            t("upstreamReachable", {
              status: res.status ?? 0,
              ms: res.latency_ms,
            }),
          );
        }
      } catch (err) {
        toast.error(extractApiError(err).message);
      } finally {
        setCheckingId(null);
      }
    },
    [t],
  );

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      toast.success(t("upstreamDeleted"));
      setDeleteTarget(null);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  const columns = React.useMemo<ColumnDef<UpstreamRouteItem, unknown>[]>(
    () => [
      {
        accessorKey: "url",
        header: t("colRouteDomain"),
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
        accessorKey: "target_url",
        header: t("colTarget"),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-foreground">
            {row.original.target_url}
          </span>
        ),
      },
      {
        accessorKey: "description",
        header: t("colDescription"),
        cell: ({ row }) => row.original.description ?? "—",
      },
      {
        accessorKey: "enabled",
        header: t("colRouteState"),
        cell: ({ row }) => (
          <Badge variant={row.original.enabled ? "success" : "default"}>
            {row.original.enabled
              ? t("upstreamEnabled")
              : t("upstreamDisabled")}
          </Badge>
        ),
      },
      {
        id: "traffic",
        header: ti("colTraffic"),
        cell: ({ row }) => {
          const reqs = row.original.stats?.requests ?? 0;
          const bytes =
            (row.original.stats?.bytes_in ?? 0) +
            (row.original.stats?.bytes_out ?? 0);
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
        id: "actions",
        header: tc("actions"),
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex justify-end gap-1">
              <Link
                href={`${ROUTES.ADMIN_UPSTREAMS}/${item.uuid}`}
                aria-label={ti("inspectAction")}
                title={ti("inspectAction")}
                className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Eye className="size-4" />
              </Link>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={checkingId === item.id}
                aria-label={t("upstreamTestReachability")}
                title={t("upstreamTestReachability")}
                onClick={() => void handleCheck(item)}
              >
                <Activity className="size-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={toggleMutation.isPending}
                aria-label={
                  item.enabled ? t("disableRoute") : t("enableRoute")
                }
                title={item.enabled ? t("disableRoute") : t("enableRoute")}
                onClick={() => void handleToggle(item)}
              >
                <Power className="size-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t("editUpstream")}
                title={t("editUpstream")}
                onClick={() => openEdit(item)}
              >
                <Pencil className="size-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={tc("delete")}
                title={tc("delete")}
                onClick={() => setDeleteTarget(item)}
                className="text-muted-foreground hover:bg-error-bg hover:text-destructive"
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          );
        },
      },
    ],
    [
      checkingId,
      handleCheck,
      handleToggle,
      t,
      tc,
      ti,
      toggleMutation.isPending,
    ],
  );

  const previewSub =
    watchedSubdomain.trim().toLowerCase() || t("upstreamSubdomainPlaceholder");
  const baseDomain = cfg?.base_domain ?? "localhost";
  const previewUrl = `${cfg?.tls ? "https" : "http"}://${previewSub}.${baseDomain}`;

  return (
    <div className="grid gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("upstreamsSubtitle")}
        </p>
      </div>

      <AdminTabs />

      <DataTable
        data={query.data?.data ?? []}
        columns={columns}
        meta={query.data?.meta}
        loading={query.isLoading}
        search={search}
        searchPlaceholder={t("searchUpstreamsPlaceholder")}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        filters={
          <SelectField
            ariaLabel={t("colRouteState")}
            value={status}
            onValueChange={(val) => {
              setStatus(val);
              setPage(1);
            }}
            options={[
              { value: "", label: t("upstreamAnyStatus") },
              { value: "enabled", label: t("upstreamEnabled") },
              { value: "disabled", label: t("upstreamDisabled") },
            ]}
          />
        }
        actions={
          <Button type="button" size="sm" onClick={openCreate}>
            <Plus className="size-4" />
            {t("createUpstream")}
          </Button>
        }
        hasActiveFilters={Boolean(debouncedSearch || status)}
        onResetFilters={() => {
          setSearch("");
          setStatus("");
          setPage(1);
        }}
        onPageChange={setPage}
        onPerPageChange={(n) => {
          setPerPage(n);
          setPage(1);
        }}
        emptyTitle={t("noUpstreamsTitle")}
        emptyText={t("noUpstreamsText")}
      />

      <Dialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        title={editing ? t("editUpstream") : t("createUpstream")}
      >
        <form onSubmit={form.handleSubmit(handleSave)} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="up-subdomain">
              {t("upstreamSubdomainLabel")}
            </Label>
            <Input
              id="up-subdomain"
              placeholder={t("upstreamSubdomainPlaceholder")}
              {...form.register("subdomain", {
                validate: validators.subdomain,
              })}
            />
            {form.formState.errors.subdomain ? (
              <p className="text-xs text-destructive" role="alert">
                {form.formState.errors.subdomain.message}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                {t("upstreamUrlPreview", { url: previewUrl })}
              </p>
            )}
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="up-target">{t("upstreamTargetLabel")}</Label>
            <Input
              id="up-target"
              placeholder={t("upstreamTargetPlaceholder")}
              {...form.register("target_url", {
                validate: validators.upstreamTarget,
              })}
            />
            {form.formState.errors.target_url ? (
              <p className="text-xs text-destructive" role="alert">
                {form.formState.errors.target_url.message}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                {t("upstreamTargetHint")}
              </p>
            )}
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="up-desc">{t("upstreamDescriptionLabel")}</Label>
            <Input
              id="up-desc"
              placeholder={t("upstreamDescriptionPlaceholder")}
              maxLength={200}
              {...form.register("description")}
            />
          </div>

          <label className="flex items-center gap-2.5 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              {...form.register("preserve_host")}
            />
            <span>{t("upstreamPreserveHost")}</span>
          </label>

          <label className="flex items-center gap-2.5 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              {...form.register("enabled")}
            />
            <span>{t("upstreamEnabledLabel")}</span>
          </label>

          {formErr ? <Alert variant="error">{formErr}</Alert> : null}

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDialogOpen(false)}
            >
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {editing ? tc("save") : t("createUpstream")}
            </Button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={t("deleteUpstreamTitle")}
        description={t("deleteUpstreamText", {
          subdomain: deleteTarget?.subdomain ?? "",
          target: deleteTarget?.target_url ?? "",
        })}
        confirmLabel={tc("delete")}
        loading={deleteMutation.isPending}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
