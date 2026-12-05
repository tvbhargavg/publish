"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { useTranslations } from "next-intl";
import { PasswordInput } from "@/components/shared/password-input";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ROUTES } from "@/constants";
import { extractApiError } from "@/lib/api-client";
import { validators } from "@/lib/validators";
import { usePublicConfigQuery } from "@/modules/auth/auth-hooks";
import { authService } from "@/modules/auth/auth-service";
import { useAuthStore } from "@/store/auth.store";

interface RegisterValues {
  name: string;
  email: string;
  password: string;
  password_confirmation: string;
}

export default function RegisterPage(): React.ReactElement {
  const t = useTranslations("auth");
  const router = useRouter();
  const setUser = useAuthStore((s) => s.setUser);
  const { data: cfg, isLoading } = usePublicConfigQuery();
  const [serverError, setServerError] = React.useState<string | null>(null);

  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({
    defaultValues: {
      name: "",
      email: "",
      password: "",
      password_confirmation: "",
    },
  });

  if (!isLoading && cfg && !cfg.allow_registration) {
    return (
      <Card>
        <CardContent className="pt-6 text-center">
          <p className="text-sm text-muted-foreground">
            {t("registrationDisabled")}
          </p>
          <Link
            href={ROUTES.LOGIN}
            className="mt-3 inline-block text-sm font-medium text-primary hover:underline"
          >
            {t("backToLogin")}
          </Link>
        </CardContent>
      </Card>
    );
  }

  const onSubmit = async (values: RegisterValues) => {
    setServerError(null);
    try {
      const { user } = await authService.register(values);
      setUser(user);
      router.replace(ROUTES.VERIFY_EMAIL);
    } catch (err) {
      setServerError(extractApiError(err).message);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-xl">{t("registerTitle")}</CardTitle>
        <p className="text-sm text-muted-foreground">
          {t("registerSubtitle", {
            tunnels: cfg?.free_max_tunnels ?? 1,
            reservations: cfg?.free_max_reservations ?? 1,
          })}
        </p>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="name">{t("name")}</Label>
            <Input
              id="name"
              autoComplete="name"
              autoFocus
              {...register("name", {
                validate: validators.required(t("name")),
              })}
            />
            {errors.name ? (
              <p className="text-xs text-destructive" role="alert">
                {errors.name.message}
              </p>
            ) : null}
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="email">{t("email")}</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              {...register("email", { validate: validators.email })}
            />
            {errors.email ? (
              <p className="text-xs text-destructive" role="alert">
                {errors.email.message}
              </p>
            ) : null}
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="password">{t("passwordMin")}</Label>
            <PasswordInput
              id="password"
              autoComplete="new-password"
              {...register("password", { validate: validators.password(10) })}
            />
            {errors.password ? (
              <p className="text-xs text-destructive" role="alert">
                {errors.password.message}
              </p>
            ) : null}
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="password_confirmation">
              {t("confirmPassword")}
            </Label>
            <PasswordInput
              id="password_confirmation"
              autoComplete="new-password"
              {...register("password_confirmation", {
                validate: (val) =>
                  val === getValues("password") || "Passwords do not match.",
              })}
            />
            {errors.password_confirmation ? (
              <p className="text-xs text-destructive" role="alert">
                {errors.password_confirmation.message}
              </p>
            ) : null}
          </div>

          {serverError ? <Alert variant="error">{serverError}</Alert> : null}

          <Button
            type="submit"
            size="lg"
            className="w-full"
            disabled={isSubmitting}
          >
            {t("registerButton")}
          </Button>
        </form>

        <p className="mt-4 text-center text-sm text-muted-foreground">
          {t("alreadyRegistered")}{" "}
          <Link
            href={ROUTES.LOGIN}
            className="font-medium text-primary hover:underline"
          >
            {t("signInLink")}
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
