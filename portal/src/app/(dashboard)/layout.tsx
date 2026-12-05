"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { AppHeader } from "@/components/shared/app-header";
import { ROUTES } from "@/constants";
import { usePublicConfigQuery } from "@/modules/auth/auth-hooks";
import { authService } from "@/modules/auth/auth-service";
import { useAuthStore } from "@/store/auth.store";

export default function DashboardLayout({
  children,
}: Readonly<{ children: React.ReactNode }>): React.ReactElement | null {
  const t = useTranslations("common");
  const router = useRouter();
  const pathname = usePathname();
  const { setTheme } = useTheme();
  const setUser = useAuthStore((s) => s.setUser);
  const { data: cfg } = usePublicConfigQuery();

  const sessionQuery = useQuery({
    queryKey: ["session"],
    queryFn: () => authService.getSession(),
    retry: false,
  });

  const lastSyncedTheme = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (sessionQuery.isError) {
      setUser(null);
      router.replace(`${ROUTES.LOGIN}?expired=1`);
      return;
    }
    const u = sessionQuery.data?.user;
    if (!u) return;
    setUser(u);
    if (u.theme && lastSyncedTheme.current !== u.theme) {
      lastSyncedTheme.current = u.theme;
      setTheme(u.theme);
    }
    if (!u.email_verified_at && pathname !== ROUTES.PROFILE) {
      router.replace(ROUTES.VERIFY_EMAIL);
      return;
    }
    if (pathname.startsWith(ROUTES.ADMIN) && !u.is_admin) {
      router.replace(ROUTES.DASHBOARD);
    }
  }, [
    sessionQuery.isError,
    sessionQuery.data,
    pathname,
    router,
    setUser,
    setTheme,
  ]);

  if (sessionQuery.isLoading || !sessionQuery.data?.user) {
    return (
      <div className="flex min-h-screen flex-col">
        <AppHeader />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 text-sm text-muted-foreground">
          {t("loading")}
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-8">
        {children}
      </main>
      <footer className="pb-7 text-center text-xs text-muted-foreground">
        {t("appName")}
        {cfg?.support_email ? (
          <>
            {" "}
            · {t("needHelp")}{" "}
            <a
              href={`mailto:${cfg.support_email}`}
              className="text-primary underline-offset-2 hover:underline"
            >
              {cfg.support_email}
            </a>
          </>
        ) : null}
      </footer>
    </div>
  );
}
