"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ROUTES } from "@/constants";
import { extractApiError } from "@/lib/api-client";
import { authService } from "@/modules/auth/auth-service";
import { useAuthStore } from "@/store/auth.store";

function VerifyEmailInner(): React.ReactElement {
  const t = useTranslations("auth");
  const router = useRouter();
  const searchParams = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const [status, setStatus] = React.useState<
    "idle" | "verifying" | "verified" | "error"
  >("idle");
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [resending, setResending] = React.useState(false);

  const id = searchParams.get("id");
  const hash = searchParams.get("hash");
  const expires = searchParams.get("expires");
  const signature = searchParams.get("signature");

  React.useEffect(() => {
    if (user === null) {
      authService
        .getSession()
        .then(({ user: u }) => setUser(u))
        .catch(() => {});
    }
  }, [user, setUser]);

  React.useEffect(() => {
    if (!id || !hash || !expires || !signature) return;
    let active = true;
    setStatus("verifying");
    authService
      .verifyEmail({ id, hash, expires, signature })
      .then(async () => {
        if (!active) return;
        setStatus("verified");
        toast.success(t("verifiedSuccess"));
        try {
          const { user: refreshed } = await authService.getSession();
          setUser(refreshed);
          router.replace(ROUTES.DASHBOARD);
        } catch {
          // User clicked link without active session
        }
      })
      .catch((err) => {
        if (!active) return;
        setStatus("error");
        setErrorMsg(extractApiError(err).message);
      });
    return () => {
      active = false;
    };
  }, [id, hash, expires, signature, router, setUser, t]);

  const handleResend = async () => {
    setResending(true);
    try {
      const res = await authService.resendVerification();
      if (res.already_verified) {
        toast.success(t("alreadyVerified"));
        router.replace(ROUTES.DASHBOARD);
      } else if (res.sent) {
        toast.success(t("resendSuccess"));
      } else {
        toast.warning(t("resendFailed"));
      }
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setResending(false);
    }
  };

  if (id && hash && expires && signature) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t("verifyTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          {status === "verifying" ? (
            <p className="text-sm text-muted-foreground">{t("verifying")}</p>
          ) : null}
          {status === "verified" ? (
            <>
              <Alert variant="success">{t("verifiedSuccess")}</Alert>
              <Link href={ROUTES.DASHBOARD}>
                <Button className="w-full">{t("backToDashboard")}</Button>
              </Link>
            </>
          ) : null}
          {status === "error" ? (
            <>
              <Alert variant="error">{errorMsg || t("verifiedError")}</Alert>
              <Link href={ROUTES.LOGIN}>
                <Button variant="outline" className="w-full">
                  {t("backToLogin")}
                </Button>
              </Link>
            </>
          ) : null}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-xl">{t("verifyTitle")}</CardTitle>
        <p className="text-sm text-muted-foreground">
          {t("verifySubtitle", { email: user?.email ?? "your email" })}
        </p>
      </CardHeader>
      <CardContent className="grid gap-4">
        <Button
          type="button"
          size="lg"
          className="w-full"
          onClick={handleResend}
          disabled={resending}
        >
          {t("resendButton")}
        </Button>
        <p className="text-xs text-muted-foreground">
          {t("wrongAddress")}{" "}
          <Link href={ROUTES.PROFILE} className="text-primary hover:underline">
            {t("changeInProfile")}
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}

export default function VerifyEmailPage(): React.ReactElement {
  return (
    <React.Suspense fallback={null}>
      <VerifyEmailInner />
    </React.Suspense>
  );
}
