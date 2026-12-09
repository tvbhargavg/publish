"use client";

import * as React from "react";
import { useParams, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppHeader } from "@/components/shared/app-header";
import { TrafficInspector } from "@/components/shared/traffic-inspector";
import { usePublicConfigQuery } from "@/modules/auth/auth-hooks";

function PublicInspectBody(): React.ReactElement {
  const params = useParams<{ uuid: string }>();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  return <TrafficInspector scope="public" uuid={params.uuid} token={token} />;
}

export default function PublicInspectPage(): React.ReactElement {
  const t = useTranslations("common");
  const { data: cfg } = usePublicConfigQuery();

  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-8">
        <React.Suspense
          fallback={
            <p className="text-sm text-muted-foreground">{t("loading")}</p>
          }
        >
          <PublicInspectBody />
        </React.Suspense>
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
