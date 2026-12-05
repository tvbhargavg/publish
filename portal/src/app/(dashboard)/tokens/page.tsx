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
import { SelectField } from "@/components/ui/select";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { extractApiError } from "@/lib/api-client";
import { formatDate, formatRelativeTime } from "@/lib/utils";
import { validators } from "@/lib/validators";
import {
  useCreateTokenMutation,
  useRevokeTokenMutation,
  useTokensQuery,
} from "@/modules/tokens/tokens-hooks";
import type { TokenItem } from "@/types";

interface CreateTokenValues {
  name: string;
  expires_days: string;
}

export default function TokensPage(): React.ReactElement {
  const t = useTranslations("tokens");
  const tc = useTranslations("common");
  const [search, setSearch] = React.useState("");
  const debouncedSearch = useDebouncedValue(search, 250);
  const [status, setStatus] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [perPage, setPerPage] = React.useState(10);

  const [createOpen, setCreateOpen] = React.useState(false);
  const [createdToken, setCreatedToken] = React.useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = React.useState<TokenItem | null>(
    null,
  );
  const [formError, setFormError] = React.useState<string | null>(null);

  const tokensQuery = useTokensQuery({
    q: debouncedSearch || undefined,
    status: status || undefined,
    page,
    per_page: perPage,
  });
  const createMutation = useCreateTokenMutation();
  const revokeMutation = useRevokeTokenMutation();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateTokenValues>({
    defaultValues: { name: "", expires_days: "" },
  });

  const onCreate = async (values: CreateTokenValues) => {
    setFormError(null);
    try {
      const expiresDays = values.expires_days.trim()
        ? Number.parseInt(values.expires_days, 10)
        : undefined;
      const res = await createMutation.mutateAsync({
        name: values.name.trim(),
        expires_days: expiresDays,
      });
      setCreateOpen(false);
      reset();
      setCreatedToken(res.token);
    } catch (err) {
      setFormError(extractApiError(err).message);
    }
  };

  const handleRevoke = async () => {
    if (!revokeTarget) return;
    try {
      await revokeMutation.mutateAsync(revokeTarget.id);
      toast.success(t("revokeSuccess"));
      setRevokeTarget(null);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  const columns = React.useMemo<ColumnDef<TokenItem, unknown>[]>(
    () => [
      {
        accessorKey: "name",
        header: t("colName"),
        cell: ({ row }) => (
          <span className="font-medium">{row.original.name}</span>
        ),
      },
      {
        accessorKey: "created_at",
        header: t("colCreated"),
        cell: ({ row }) => formatDate(row.original.created_at),
      },
      {
        accessorKey: "last_used_at",
        header: t("colLastUsed"),
        cell: ({ row }) =>
          row.original.last_used_at
            ? formatRelativeTime(row.original.last_used_at)
            : tc("never"),
      },
      {
        accessorKey: "expires_at",
        header: t("colExpires"),
        cell: ({ row }) =>
          row.original.expires_at
            ? formatDate(row.original.expires_at)
            : tc("never"),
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
              onClick={() => setRevokeTarget(row.original)}
              aria-label={t("revoke")}
              title={t("revoke")}
              className="text-muted-foreground hover:bg-error-bg hover:text-destructive"
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
        ),
      },
    ],
    [t, tc],
  );

  return (
    <div className="grid gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
      </div>

      <DataTable
        data={tokensQuery.data?.data ?? []}
        columns={columns}
        meta={tokensQuery.data?.meta}
        loading={tokensQuery.isLoading}
        search={search}
        searchPlaceholder={t("searchPlaceholder")}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        filters={
          <SelectField
            ariaLabel={tc("status")}
            value={status}
            onValueChange={(val) => {
              setStatus(val);
              setPage(1);
            }}
            options={[
              { value: "", label: t("allTokens") },
              { value: "active", label: t("active") },
              { value: "expired", label: t("expired") },
            ]}
          />
        }
        actions={
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setFormError(null);
              setCreateOpen(true);
            }}
          >
            <Plus className="size-4" />
            {t("newToken")}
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
        emptyTitle={t("emptyTitle")}
        emptyText={t("emptyText")}
      />

      <Dialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title={t("createModalTitle")}
      >
        <form onSubmit={handleSubmit(onCreate)} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="token-name">{t("nameLabel")}</Label>
            <Input
              id="token-name"
              placeholder={t("namePlaceholder")}
              maxLength={64}
              {...register("name", {
                validate: validators.required(t("nameLabel")),
              })}
            />
            {errors.name ? (
              <p className="text-xs text-destructive" role="alert">
                {errors.name.message}
              </p>
            ) : null}
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="expires-days">{t("expiresDaysLabel")}</Label>
            <Input
              id="expires-days"
              type="number"
              min={1}
              max={3650}
              placeholder={tc("never")}
              {...register("expires_days", {
                validate: validators.intRange(1, 3650, true),
              })}
            />
            {errors.expires_days ? (
              <p className="text-xs text-destructive" role="alert">
                {errors.expires_days.message}
              </p>
            ) : null}
          </div>

          {formError ? <Alert variant="error">{formError}</Alert> : null}

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCreateOpen(false)}
            >
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {t("createButton")}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(createdToken)}
        onOpenChange={(open) => {
          if (!open) setCreatedToken(null);
        }}
        title={t("createdModalTitle")}
      >
        <div className="grid gap-3">
          <p className="text-sm font-medium">{t("createdModalWarning")}</p>
          {createdToken ? <CopyBox text={createdToken} /> : null}
          <p className="text-xs text-muted-foreground">
            {t("createdModalHint")}
          </p>
          <CopyBox text="publish login" />
          <div className="mt-2 flex justify-end">
            <Button type="button" onClick={() => setCreatedToken(null)}>
              {t("done")}
            </Button>
          </div>
        </div>
      </Dialog>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onOpenChange={(open) => {
          if (!open) setRevokeTarget(null);
        }}
        title={t("revokeConfirmTitle")}
        description={t("revokeConfirmBody", {
          name: revokeTarget?.name ?? "",
        })}
        confirmLabel={t("revoke")}
        loading={revokeMutation.isPending}
        onConfirm={handleRevoke}
      />
    </div>
  );
}
