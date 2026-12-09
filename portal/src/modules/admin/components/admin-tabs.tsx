"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { ROUTES } from "@/constants";
import { cn } from "@/lib/utils";

export function AdminTabs(): React.ReactElement {
  const t = useTranslations("admin");
  const pathname = usePathname();

  const tabs = [
    { href: ROUTES.ADMIN, label: t("tabUsers") },
    { href: ROUTES.ADMIN_TUNNELS, label: t("tabTunnels") },
    { href: ROUTES.ADMIN_UPSTREAMS, label: t("tabUpstreams") },
    { href: ROUTES.ADMIN_AUDIT, label: t("tabAudit") },
  ];

  return (
    <div className="mb-4 border-b">
      <div className="flex gap-1 overflow-x-auto overflow-y-hidden">
        {tabs.map((tab) => {
          const active = pathname === tab.href;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={cn(
                "relative px-3.5 py-2.5 text-sm font-semibold whitespace-nowrap transition-colors",
                active
                  ? "text-primary after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-primary"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
