"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, Menu, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@/constants";
import { cn } from "@/lib/utils";
import { useLogoutMutation } from "@/modules/auth/auth-hooks";
import { useAuthStore } from "@/store/auth.store";
import { BrandLogo } from "./brand-logo";
import { ThemeToggle } from "./theme-toggle";

export function AppHeader(): React.ReactElement {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const user = useAuthStore((s) => s.user);
  const logout = useLogoutMutation();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  const isVerified = Boolean(user?.email_verified_at);

  const links = React.useMemo(() => {
    if (!user || !isVerified) return [];
    const base: Array<{ href: string; label: string; match: string }> = [
      { href: ROUTES.DASHBOARD, label: t("tunnels"), match: ROUTES.DASHBOARD },
      { href: ROUTES.HISTORY, label: t("history"), match: ROUTES.HISTORY },
      { href: ROUTES.TOKENS, label: t("tokens"), match: ROUTES.TOKENS },
      {
        href: ROUTES.RESERVATIONS,
        label: t("subdomains"),
        match: ROUTES.RESERVATIONS,
      },
      { href: ROUTES.INSTALL, label: t("installCli"), match: ROUTES.INSTALL },
    ];
    if (user.is_admin) {
      base.push({
        href: ROUTES.ADMIN,
        label: t("admin"),
        match: ROUTES.ADMIN,
      });
    }
    return base;
  }, [user, isVerified, t]);

  return (
    <header className="sticky top-0 z-40 border-b bg-card/95 backdrop-blur">
      <div className="mx-auto flex min-h-14 max-w-6xl items-center gap-3 px-4">
        <Link
          href={user ? ROUTES.DASHBOARD : ROUTES.LOGIN}
          aria-label="Publish"
          className="transition-opacity hover:opacity-90"
        >
          <BrandLogo />
        </Link>

        {links.length > 0 ? (
          <nav
            aria-label="Main"
            className="hidden flex-1 items-center gap-1 md:flex"
          >
            {links.map((item) => {
              const active =
                item.match === ROUTES.ADMIN
                  ? pathname.startsWith(ROUTES.ADMIN)
                  : pathname === item.match;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap",
                    active
                      ? "bg-secondary text-secondary-foreground dark:text-primary"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        ) : (
          <div className="flex-1" />
        )}

        <div className="ml-auto flex items-center gap-1.5">
          <ThemeToggle />
          {user ? (
            <>
              <Link
                href={ROUTES.PROFILE}
                aria-label={t("profile")}
                title={`${user.name} · ${t("profile")}`}
                className={cn(
                  "grid size-8 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground uppercase transition hover:opacity-90",
                  pathname === ROUTES.PROFILE &&
                    "ring-2 ring-primary ring-offset-2 ring-offset-card",
                )}
              >
                {(user.name || user.email).slice(0, 1)}
              </Link>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => logout.mutate()}
                disabled={logout.isPending}
                aria-label={t("signOut")}
                title={t("signOut")}
              >
                <LogOut className="size-4" />
              </Button>
            </>
          ) : null}
          {links.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="md:hidden"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label="Menu"
            >
              {mobileOpen ? (
                <X className="size-4" />
              ) : (
                <Menu className="size-4" />
              )}
            </Button>
          ) : null}
        </div>
      </div>

      {mobileOpen && links.length > 0 ? (
        <nav
          aria-label="Mobile"
          className="flex flex-col gap-1 border-t px-4 py-2 md:hidden"
        >
          {links.map((item) => {
            const active =
              item.match === ROUTES.ADMIN
                ? pathname.startsWith(ROUTES.ADMIN)
                : pathname === item.match;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={cn(
                  "rounded-lg px-3 py-2 text-sm font-medium",
                  active
                    ? "bg-secondary text-secondary-foreground dark:text-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      ) : null}
    </header>
  );
}
