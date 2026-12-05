"use client";

import * as React from "react";
import { AppHeader } from "@/components/shared/app-header";
import { usePublicConfigQuery } from "@/modules/auth/auth-hooks";

export default function AuthLayout({
  children,
}: Readonly<{ children: React.ReactNode }>): React.ReactElement {
  const { data: cfg } = usePublicConfigQuery();

  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader />
      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-md">{children}</div>
      </main>
      <footer className="pb-6 text-center text-xs text-muted-foreground">
        Publish
        {cfg?.support_email ? (
          <>
            {" "}
            · Need help?{" "}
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
