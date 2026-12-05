"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ColumnDef } from "@tanstack/react-table";
import { Pencil, Plus } from "lucide-react";
import { useForm } from "react-hook-form";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { DataTable } from "@/components/shared/data-table";
import { PasswordInput } from "@/components/shared/password-input";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SelectField } from "@/components/ui/select";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { extractApiError } from "@/lib/api-client";
import { formatDate } from "@/lib/utils";
import { validators } from "@/lib/validators";
import { adminService } from "@/modules/admin/admin-service";
import { AdminTabs } from "@/modules/admin/components/admin-tabs";
import { useAuthStore } from "@/store/auth.store";
import type { User } from "@/types";

interface CreateUserValues {
  name: string;
  email: string;
  password: string;
}

interface ManageUserValues {
  tunnel_access: boolean;
  max_tunnels: string;
  max_reservations: string;
  disabled: boolean;
}

export default function AdminUsersPage(): React.ReactElement {
  const t = useTranslations("admin");
  const ta = useTranslations("auth");
  const tc = useTranslations("common");
  const qc = useQueryClient();
  const me = useAuthStore((s) => s.user);
  const cfg = useAuthStore((s) => s.config);

  const [search, setSearch] = React.useState("");
  const debouncedSearch = useDebouncedValue(search, 250);
  const [plan, setPlan] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [verified, setVerified] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [perPage, setPerPage] = React.useState(10);

  const [createOpen, setCreateOpen] = React.useState(false);
  const [createErr, setCreateErr] = React.useState<string | null>(null);
  const [manageTarget, setManageTarget] = React.useState<User | null>(null);
  const [manageErr, setManageErr] = React.useState<string | null>(null);

  const query = useQuery({
    queryKey: [
      "admin",
      "users",
      { q: debouncedSearch, plan, status, verified, page, perPage },
    ],
    queryFn: () =>
      adminService.listUsers({
        q: debouncedSearch || undefined,
        plan: plan || undefined,
        status: status || undefined,
        verified: verified || undefined,
        page,
        per_page: perPage,
      }),
  });

  const createMutation = useMutation({
    mutationFn: (payload: CreateUserValues) => adminService.createUser(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "users"] });
    },
  });

  const updateMutation = useMutation({
    mutationFn: (args: {
      id: number;
      payload: {
        tunnel_access: boolean;
        max_tunnels: number;
        max_reservations: number;
        disabled: boolean;
      };
    }) => adminService.updateUser(args.id, args.payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "users"] });
    },
  });

  const createForm = useForm<CreateUserValues>({
    defaultValues: { name: "", email: "", password: "" },
  });

  const manageForm = useForm<ManageUserValues>({
    values: {
      tunnel_access: manageTarget?.tunnel_access ?? false,
      max_tunnels: String(manageTarget?.max_tunnels ?? 4),
      max_reservations: String(manageTarget?.max_reservations ?? 3),
      disabled: Boolean(manageTarget?.disabled_at),
    },
  });

  const onCreateSubmit = async (values: CreateUserValues) => {
    setCreateErr(null);
    try {
      await createMutation.mutateAsync(values);
      toast.success(t("userCreated"));
      setCreateOpen(false);
      createForm.reset();
    } catch (err) {
      setCreateErr(extractApiError(err).message);
    }
  };

  const onManageSubmit = async (values: ManageUserValues) => {
    if (!manageTarget) return;
    setManageErr(null);
    try {
      await updateMutation.mutateAsync({
        id: manageTarget.id,
        payload: {
          tunnel_access: values.tunnel_access,
          max_tunnels: Number.parseInt(values.max_tunnels, 10),
          max_reservations: Number.parseInt(values.max_reservations, 10),
          disabled: values.disabled,
        },
      });
      toast.success(t("userUpdated"));
      setManageTarget(null);
    } catch (err) {
      setManageErr(extractApiError(err).message);
    }
  };

  const columns = React.useMemo<ColumnDef<User, unknown>[]>(
    () => [
      {
        accessorKey: "email",
        header: t("colUser"),
        cell: ({ row }) => (
          <div>
            <div className="font-semibold">{row.original.email}</div>
            {row.original.name ? (
              <div className="text-xs text-muted-foreground">
                {row.original.name}
              </div>
            ) : null}
          </div>
        ),
      },
      {
        id: "plan",
        header: t("colPlan"),
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5">
            {row.original.is_admin ? <Badge>admin</Badge> : null}
            <Badge variant={row.original.tunnel_access ? "primary" : "default"}>
              {row.original.tunnel_access ? "premium" : "free"}
            </Badge>
          </div>
        ),
      },
      {
        id: "tunnels",
        header: t("colTunnels"),
        cell: ({ row }) => row.original.limits.max_tunnels,
      },
      {
        id: "subdomains",
        header: t("colSubdomains"),
        cell: ({ row }) => row.original.limits.max_reservations,
      },
      {
        id: "verified",
        header: t("colEmail"),
        cell: ({ row }) => (
          <Badge
            variant={row.original.email_verified_at ? "success" : "warning"}
          >
            {row.original.email_verified_at ? "verified" : "unverified"}
          </Badge>
        ),
      },
      {
        id: "status",
        header: t("colStatus"),
        cell: ({ row }) => (
          <Badge variant={row.original.disabled_at ? "destructive" : "success"}>
            {row.original.disabled_at ? "disabled" : "active"}
          </Badge>
        ),
      },
      {
        accessorKey: "created_at",
        header: t("colJoined"),
        cell: ({ row }) => formatDate(row.original.created_at),
      },
      {
        id: "actions",
        header: tc("actions"),
        cell: ({ row }) => (
          <div className="flex justify-end">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Manage ${row.original.email}`}
              title={t("editUser")}
              onClick={() => {
                setManageErr(null);
                setManageTarget(row.original);
              }}
            >
              <Pencil className="size-4" />
            </Button>
          </div>
        ),
      },
    ],
    [t, tc],
  );

  const freeTunnels = cfg?.free_max_tunnels ?? 1;
  const freeReservations = cfg?.free_max_reservations ?? 1;

  return (
    <div className="grid gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("usersSubtitle", { freeTunnels, freeReservations })}
        </p>
      </div>

      <AdminTabs />

      <DataTable
        data={query.data?.data ?? []}
        columns={columns}
        meta={query.data?.meta}
        loading={query.isLoading}
        search={search}
        searchPlaceholder={t("searchUsersPlaceholder")}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        filters={
          <>
            <SelectField
              ariaLabel={t("colPlan")}
              value={plan}
              onValueChange={(val) => {
                setPlan(val);
                setPage(1);
              }}
              options={[
                { value: "", label: t("allPlans") },
                { value: "free", label: t("planFree") },
                { value: "premium", label: t("planPremium") },
                { value: "admin", label: t("planAdmin") },
              ]}
            />
            <SelectField
              ariaLabel={t("colStatus")}
              value={status}
              onValueChange={(val) => {
                setStatus(val);
                setPage(1);
              }}
              options={[
                { value: "", label: t("anyStatus") },
                { value: "active", label: t("statusActive") },
                { value: "disabled", label: t("statusDisabled") },
              ]}
            />
            <SelectField
              ariaLabel={t("colEmail")}
              value={verified}
              onValueChange={(val) => {
                setVerified(val);
                setPage(1);
              }}
              options={[
                { value: "", label: t("anyEmailState") },
                { value: "yes", label: t("emailVerified") },
                { value: "no", label: t("emailUnverified") },
              ]}
            />
          </>
        }
        actions={
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setCreateErr(null);
              setCreateOpen(true);
            }}
          >
            <Plus className="size-4" />
            {t("createUser")}
          </Button>
        }
        hasActiveFilters={Boolean(
          debouncedSearch || plan || status || verified,
        )}
        onResetFilters={() => {
          setSearch("");
          setPlan("");
          setStatus("");
          setVerified("");
          setPage(1);
        }}
        onPageChange={setPage}
        onPerPageChange={(n) => {
          setPerPage(n);
          setPage(1);
        }}
        emptyTitle={t("noUsersTitle")}
        emptyText={t("noUsersText")}
      />

      <Dialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title={t("createUser")}
      >
        <form
          onSubmit={createForm.handleSubmit(onCreateSubmit)}
          className="grid gap-4"
        >
          <div className="grid gap-1.5">
            <Label htmlFor="cu-name">{ta("name")}</Label>
            <Input
              id="cu-name"
              {...createForm.register("name", {
                validate: validators.required(ta("name")),
              })}
            />
            {createForm.formState.errors.name ? (
              <p className="text-xs text-destructive" role="alert">
                {createForm.formState.errors.name.message}
              </p>
            ) : null}
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="cu-email">{ta("email")}</Label>
            <Input
              id="cu-email"
              type="email"
              {...createForm.register("email", { validate: validators.email })}
            />
            {createForm.formState.errors.email ? (
              <p className="text-xs text-destructive" role="alert">
                {createForm.formState.errors.email.message}
              </p>
            ) : null}
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="cu-pw">{ta("passwordMin")}</Label>
            <PasswordInput
              id="cu-pw"
              {...createForm.register("password", {
                validate: validators.password(10),
              })}
            />
            {createForm.formState.errors.password ? (
              <p className="text-xs text-destructive" role="alert">
                {createForm.formState.errors.password.message}
              </p>
            ) : null}
          </div>

          <p className="text-xs text-muted-foreground">{t("createUserHint")}</p>
          {createErr ? <Alert variant="error">{createErr}</Alert> : null}

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCreateOpen(false)}
            >
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {t("createUser")}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(manageTarget)}
        onOpenChange={(open) => {
          if (!open) setManageTarget(null);
        }}
        title={t("editUser")}
      >
        <form
          onSubmit={manageForm.handleSubmit(onManageSubmit)}
          className="grid gap-4"
        >
          <div className="text-sm font-semibold">{manageTarget?.email}</div>

          <label className="flex items-center gap-2.5 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              {...manageForm.register("tunnel_access")}
            />
            <span>{t("premiumPlan")}</span>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="mu-tunnels">{t("premiumTunnels")}</Label>
              <Input
                id="mu-tunnels"
                type="number"
                min={0}
                max={1000}
                {...manageForm.register("max_tunnels", {
                  validate: validators.intRange(0, 1000),
                })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="mu-res">{t("premiumSubdomains")}</Label>
              <Input
                id="mu-res"
                type="number"
                min={0}
                max={1000}
                {...manageForm.register("max_reservations", {
                  validate: validators.intRange(0, 1000),
                })}
              />
            </div>
          </div>

          <p className="text-xs text-muted-foreground">
            {t("freeFallbackHint", { freeTunnels, freeReservations })}
          </p>

          {manageTarget && manageTarget.id !== me?.id ? (
            <label className="flex items-center gap-2.5 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                {...manageForm.register("disabled")}
              />
              <span>{t("disableAccount")}</span>
            </label>
          ) : null}

          {manageErr ? <Alert variant="error">{manageErr}</Alert> : null}

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setManageTarget(null)}
            >
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={updateMutation.isPending}>
              {tc("saveChanges")}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
