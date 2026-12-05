"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { PasswordInput } from "@/components/shared/password-input";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { extractApiError } from "@/lib/api-client";
import { cn, formatDate } from "@/lib/utils";
import { validators } from "@/lib/validators";
import { profileService } from "@/modules/profile/profile-service";
import { useAuthStore } from "@/store/auth.store";
import type { ThemePref } from "@/types";

interface ProfileFormValues {
  name: string;
}

interface PasswordFormValues {
  current_password: string;
  password: string;
  password_confirmation: string;
}

export default function ProfilePage(): React.ReactElement | null {
  const t = useTranslations("profile");
  const ta = useTranslations("auth");
  const tn = useTranslations("nav");
  const tc = useTranslations("common");
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const cfg = useAuthStore((s) => s.config);
  const setUser = useAuthStore((s) => s.setUser);
  const { setTheme } = useTheme();

  const [profileErr, setProfileErr] = React.useState<string | null>(null);
  const [pwErr, setPwErr] = React.useState<string | null>(null);

  const profileForm = useForm<ProfileFormValues>({
    values: {
      name: user?.name ?? "",
    },
  });

  const pwForm = useForm<PasswordFormValues>({
    defaultValues: {
      current_password: "",
      password: "",
      password_confirmation: "",
    },
  });

  if (!user) return null;

  const onProfileSubmit = async (values: ProfileFormValues) => {
    setProfileErr(null);
    try {
      const res = await profileService.updateProfile({ name: values.name });
      setUser(res.user);
      toast.success(t("profileSaved"));
    } catch (err) {
      setProfileErr(extractApiError(err).message);
    }
  };

  const onPasswordSubmit = async (values: PasswordFormValues) => {
    setPwErr(null);
    try {
      await profileService.updatePassword(values);
      pwForm.reset();
      toast.success(t("passwordChanged"));
    } catch (err) {
      setPwErr(extractApiError(err).message);
    }
  };

  const handleThemeSelect = async (next: ThemePref) => {
    const updatedUser = { ...user, theme: next };
    setTheme(next);
    setUser(updatedUser);
    qc.setQueryData(["session"], { user: updatedUser });
    try {
      await profileService.updateTheme(next);
      toast.success(t("appearanceSaved"));
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  return (
    <div className="mx-auto grid max-w-2xl gap-4">
      <Card>
        <CardContent className="flex flex-wrap items-center gap-4 p-5">
          <div className="grid size-14 shrink-0 place-items-center rounded-full bg-primary text-xl font-bold text-primary-foreground uppercase">
            {(user.name || user.email).slice(0, 1)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-lg font-bold">{user.name}</div>
            <div className="truncate text-sm text-muted-foreground">
              {user.email}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant={user.tunnel_access ? "primary" : "default"}>
              {user.tunnel_access ? "premium" : "free"}
            </Badge>
            <Badge variant={user.email_verified_at ? "success" : "warning"}>
              {user.email_verified_at ? t("verified") : t("unverified")}
            </Badge>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle>{t("accountTitle")}</CardTitle>
          <p className="text-xs text-muted-foreground">{t("accountHint")}</p>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={profileForm.handleSubmit(onProfileSubmit)}
            className="grid max-w-md gap-4"
          >
            <div className="grid gap-1.5">
              <Label htmlFor="prof-name">{ta("name")}</Label>
              <Input
                id="prof-name"
                maxLength={100}
                autoComplete="name"
                {...profileForm.register("name", {
                  validate: validators.required(ta("name")),
                })}
              />
              {profileForm.formState.errors.name ? (
                <p className="text-xs text-destructive" role="alert">
                  {profileForm.formState.errors.name.message}
                </p>
              ) : null}
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="prof-email">{ta("email")}</Label>
              <Input
                id="prof-email"
                type="email"
                value={user.email}
                disabled
                readOnly
                className="bg-muted/60 text-muted-foreground opacity-80"
              />
            </div>

            <p className="text-xs text-muted-foreground">
              {t("emailUnchangeableHint")}
            </p>

            {profileErr ? <Alert variant="error">{profileErr}</Alert> : null}

            <div>
              <Button
                type="submit"
                size="sm"
                disabled={profileForm.formState.isSubmitting}
              >
                {tc("saveChanges")}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle>{t("passwordTitle")}</CardTitle>
          <p className="text-xs text-muted-foreground">{t("passwordHint")}</p>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={pwForm.handleSubmit(onPasswordSubmit)}
            className="grid max-w-md gap-4"
          >
            <div className="grid gap-1.5">
              <Label htmlFor="cur-pw">{t("currentPassword")}</Label>
              <PasswordInput
                id="cur-pw"
                autoComplete="current-password"
                {...pwForm.register("current_password", {
                  validate: validators.required(t("currentPassword")),
                })}
              />
              {pwForm.formState.errors.current_password ? (
                <p className="text-xs text-destructive" role="alert">
                  {pwForm.formState.errors.current_password.message}
                </p>
              ) : null}
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="new-pw">{t("newPassword")}</Label>
              <PasswordInput
                id="new-pw"
                autoComplete="new-password"
                {...pwForm.register("password", {
                  validate: validators.password(10),
                })}
              />
              {pwForm.formState.errors.password ? (
                <p className="text-xs text-destructive" role="alert">
                  {pwForm.formState.errors.password.message}
                </p>
              ) : null}
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="rep-pw">{t("repeatPassword")}</Label>
              <PasswordInput
                id="rep-pw"
                autoComplete="new-password"
                {...pwForm.register("password_confirmation", {
                  validate: (v) =>
                    v === pwForm.getValues("password") ||
                    "Passwords do not match.",
                })}
              />
              {pwForm.formState.errors.password_confirmation ? (
                <p className="text-xs text-destructive" role="alert">
                  {pwForm.formState.errors.password_confirmation.message}
                </p>
              ) : null}
            </div>

            {pwErr ? <Alert variant="error">{pwErr}</Alert> : null}

            <div>
              <Button
                type="submit"
                size="sm"
                disabled={pwForm.formState.isSubmitting}
              >
                {t("updatePassword")}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle>{t("appearanceTitle")}</CardTitle>
          <p className="text-xs text-muted-foreground">{t("appearanceHint")}</p>
        </CardHeader>
        <CardContent>
          <div
            className="inline-flex overflow-hidden rounded-lg border"
            role="group"
            aria-label="Theme"
          >
            {(["light", "dark", "system"] as const).map((opt, idx) => {
              const selected = (user.theme || "system") === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => handleThemeSelect(opt)}
                  aria-pressed={selected}
                  className={cn(
                    "cursor-pointer px-4 py-2 text-sm font-medium transition-colors",
                    idx > 0 && "border-l",
                    selected
                      ? "bg-primary text-primary-foreground"
                      : "bg-card text-foreground hover:bg-muted",
                  )}
                >
                  {tn(opt)}
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle>{t("planTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="divide-y text-sm">
            <div className="flex items-center justify-between py-2.5">
              <span className="text-muted-foreground">
                {t("tunnelsAtOnce")}
              </span>
              <span className="font-semibold">{user.limits.max_tunnels}</span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-muted-foreground">
                {t("reservedSubdomains")}
              </span>
              <span className="font-semibold">
                {user.limits.max_reservations}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-muted-foreground">{t("memberSince")}</span>
              <span className="font-semibold">
                {formatDate(user.created_at)}
              </span>
            </div>
          </div>

          {!user.tunnel_access ? (
            <p className="text-xs text-muted-foreground">
              {t("upgradeHint")}
              {cfg?.support_email ? (
                <>
                  {" "}
                  Contact{" "}
                  <a
                    href={`mailto:${cfg.support_email}`}
                    className="text-primary hover:underline"
                  >
                    {cfg.support_email}
                  </a>
                  .
                </>
              ) : null}
            </p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
