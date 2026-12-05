"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { API_ENDPOINTS } from "@/constants";
import { apiClient } from "@/lib/api-client";
import { useAuthStore } from "@/store/auth.store";
import type { ThemePref } from "@/types";

export function ThemeToggle(): React.ReactElement {
  const t = useTranslations("nav");
  const qc = useQueryClient();
  const { resolvedTheme, setTheme } = useTheme();
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => setMounted(true), []);

  const isDark = mounted && resolvedTheme === "dark";

  const handleToggle = () => {
    const next: ThemePref = isDark ? "light" : "dark";
    setTheme(next);
    if (user) {
      const updatedUser = { ...user, theme: next };
      setUser(updatedUser);
      qc.setQueryData(["session"], { user: updatedUser });
      apiClient
        .put(API_ENDPOINTS.PROFILE_THEME, { theme: next })
        .catch(() => {});
    }
  };

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      onClick={handleToggle}
      aria-label={t("toggleTheme")}
      title={t("toggleTheme")}
    >
      {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </Button>
  );
}
