"use client";

import * as React from "react";
import { type ColumnDef } from "@tanstack/react-table";
import { Plus, Trash2 } from "lucide-react";
import { useForm } from "react-hook-form";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { CopyBox } from "@/components/shared/copy-box";
import { DataTable } from "@/components/shared/data-table";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { extractApiError } from "@/lib/api-client";
import { validators } from "@/lib/validators";
import {
  useCreateReservationMutation,
  useDeleteReservationMutation,
  useReservationsQuery,
} from "@/modules/reservations/reservations-hooks";
import { useAuthStore } from "@/store/auth.store";
import type { ReservationItem } from "@/types";

interface ReserveValues {
  subdomain: string;
}

export default function ReservationsPage(): React.ReactElement {
  const t = useTranslations("reservations");
  const tc = useTranslations("common");
  const user = useAuthStore((s) => s.user);
  const cfg = useAuthStore((s) => s.config);

  const [search, setSearch] = React.useState("");
  const debouncedSearch = useDebouncedValue(search, 250);
  const [page, setPage] = React.useState(1);
  const [perPage, setPerPage] = React.useState(10);
  const [reserveOpen, setReserveOpen] = React.useState(false);
  const [releaseTarget, setReleaseTarget] =
    React.useState<ReservationItem | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);

  const query = useReservationsQuery({
    q: debouncedSearch || undefined,
    page,
    per_page: perPage,
  });
  const createMutation = useCreateReservationMutation();
  const deleteMutation = useDeleteReservationMutation();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ReserveValues>({
    defaultValues: { subdomain: "" },
  });

  const baseDomain = cfg?.base_domain ?? "localhost";
  const examplePort = cfg?.example_port ?? 5003;
  const used = query.data?.used ?? 0;
  const limit = query.data?.limit ?? user?.limits.max_reservations ?? 1;
  const full = used >= limit;

  const onReserve = async (values: ReserveValues) => {
    setFormError(null);
    try {
      await createMutation.mutateAsync(values.subdomain.trim().toLowerCase());
      toast.success(t("reserveSuccess"));
      setReserveOpen(false);
      reset();
    } catch (err) {
      setFormError(extractApiError(err).message);
    }
  };

  const handleRelease = async () => {
    if (!releaseTarget) return;
    try {
      await deleteMutation.mutateAsync(releaseTarget.id);
      toast.success(t("releaseSuccess"));
      setReleaseTarget(null);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  const columns = React.useMemo<ColumnDef<ReservationItem, unknown>[]>(
    () => [
      {
        accessorKey: "subdomain",
        header: t("colDomain"),
        cell: ({ row }) => (
          <span className="font-medium">
            {row.original.subdomain}.{baseDomain}
          </span>
        ),
      },
      {
        id: "command",
        header: t("colCommand"),
        cell: ({ row }) => {
          const cmd = user?.tunnel_access
            ? `publish http ${examplePort} --subdomain ${row.original.subdomain}`
            : `publish http ${examplePort}`;
          return <CopyBox text={cmd} className="max-w-md" />;
        },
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
              onClick={() => setReleaseTarget(row.original)}
              aria-label={t("release")}
              title={t("release")}
              className="text-muted-foreground hover:bg-error-bg hover:text-destructive"
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
        ),
      },
    ],
    [t, baseDomain, examplePort, user?.tunnel_access],
  );

  return (
    <div className="grid gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {user?.tunnel_access
            ? t("subtitlePremium")
            : t("subtitleFree", { limit, port: examplePort })}
        </p>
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
        actions={
          <>
            <span className="text-xs text-muted-foreground">
              {t("usedOfLimit", { used, limit })}
            </span>
            <Button
              type="button"
              size="sm"
              disabled={full}
              title={full ? t("limitReached") : t("reserve")}
              onClick={() => {
                setFormError(null);
                setReserveOpen(true);
              }}
            >
              <Plus className="size-4" />
              {t("reserve")}
            </Button>
          </>
        }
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

      <Dialog
        open={reserveOpen}
        onOpenChange={setReserveOpen}
        title={t("modalTitle")}
      >
        <form onSubmit={handleSubmit(onReserve)} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="subdomain-input">{t("subdomainLabel")}</Label>
            <div className="flex items-center gap-2">
              <Input
                id="subdomain-input"
                placeholder={t("subdomainPlaceholder")}
                maxLength={63}
                {...register("subdomain", { validate: validators.subdomain })}
              />
              <span className="shrink-0 text-sm text-muted-foreground">
                .{baseDomain}
              </span>
            </div>
            {errors.subdomain ? (
              <p className="text-xs text-destructive" role="alert">
                {errors.subdomain.message}
              </p>
            ) : null}
            <p className="text-xs text-muted-foreground">
              {t("subdomainHint")}
            </p>
          </div>

          {formError ? <Alert variant="error">{formError}</Alert> : null}

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setReserveOpen(false)}
            >
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {t("reserve")}
            </Button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={Boolean(releaseTarget)}
        onOpenChange={(open) => {
          if (!open) setReleaseTarget(null);
        }}
        title={t("releaseConfirmTitle")}
        description={t("releaseConfirmBody", {
          subdomain: releaseTarget
            ? `${releaseTarget.subdomain}.${baseDomain}`
            : "",
        })}
        confirmLabel={t("release")}
        loading={deleteMutation.isPending}
        onConfirm={handleRelease}
      />
    </div>
  );
}
