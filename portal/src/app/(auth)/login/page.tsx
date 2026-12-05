"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";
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

interface LoginValues {
  email: string;
  password: string;
}

export default function LoginPage(): React.ReactElement {
  const t = useTranslations("auth");
  const router = useRouter();
  const setUser = useAuthStore((s) => s.setUser);
  const { setTheme } = useTheme();
  const { data: cfg } = usePublicConfigQuery();
  const [serverError, setServerError] = React.useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    defaultValues: { email: "", password: "" },
  });

  const onSubmit = async (values: LoginValues) => {
    setServerError(null);
    try {
      const { user } = await authService.login(values);
      setUser(user);
      if (user.theme) setTheme(user.theme);
      router.replace(
        user.email_verified_at ? ROUTES.DASHBOARD : ROUTES.VERIFY_EMAIL,
      );
    } catch (err) {
      setServerError(extractApiError(err).message);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-xl">{t("signInTitle")}</CardTitle>
        <p className="text-sm text-muted-foreground">{t("signInSubtitle")}</p>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="email">{t("email")}</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              autoFocus
              {...register("email", { validate: validators.email })}
            />
            {errors.email ? (
              <p className="text-xs text-destructive" role="alert">
                {errors.email.message}
              </p>
            ) : null}
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="password">{t("password")}</Label>
            <PasswordInput
              id="password"
              autoComplete="current-password"
              {...register("password", {
                validate: validators.required(t("password")),
              })}
            />
            {errors.password ? (
              <p className="text-xs text-destructive" role="alert">
                {errors.password.message}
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
            {t("signInButton")}
          </Button>
        </form>

        {cfg?.allow_registration ? (
          <p className="mt-4 text-center text-sm text-muted-foreground">
            {t("noAccount")}{" "}
            <Link
              href={ROUTES.REGISTER}
              className="font-medium text-primary hover:underline"
            >
              {t("createOne")}
            </Link>
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
