"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useTranslations } from "next-intl";
import { CopyBox } from "@/components/shared/copy-box";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ROUTES } from "@/constants";
import { formatBytes } from "@/lib/utils";
import { installService } from "@/modules/install/install-service";

function triggerFileDownload(file: string): void {
  const link = document.createElement("a");
  link.href = `/downloads/${encodeURIComponent(file)}`;
  link.download = file;
  link.click();
}

export default function InstallPage(): React.ReactElement {
  const t = useTranslations("install");
  const tc = useTranslations("common");
  const [isWindows, setIsWindows] = React.useState(false);

  React.useEffect(() => {
    const ua = navigator.userAgent || "";
    setIsWindows(/Windows/i.test(ua));
  }, []);

  const query = useQuery({
    queryKey: ["install-info"],
    queryFn: () => installService.getInfo(),
  });

  const base =
    query.data?.base ||
    (typeof window !== "undefined"
      ? window.location.origin
      : "http://localhost:3000");
  const server = query.data?.server || "localhost:4443";
  const tls = query.data?.tls ?? false;
  const examplePort = query.data?.example_port ?? 5003;

  const unixCard = (
    <Card key="unix">
      <CardHeader className="pb-2">
        <div className="flex items-center gap-2">
          <CardTitle>{t("unixTitle")}</CardTitle>
          {!isWindows ? (
            <Badge variant="primary">{t("recommended")}</Badge>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="grid gap-3">
        <CopyBox text={`curl -fsSL ${base}/install.sh | sh`} />
        <p className="text-xs text-muted-foreground">{t("unixHint")}</p>
      </CardContent>
    </Card>
  );

  const windowsCard = (
    <Card key="windows">
      <CardHeader className="pb-2">
        <div className="flex items-center gap-2">
          <CardTitle>{t("windowsTitle")}</CardTitle>
          {isWindows ? (
            <Badge variant="primary">{t("recommended")}</Badge>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="grid gap-3">
        <CopyBox text={`irm ${base}/install.ps1 | iex`} />
        <p className="text-xs text-muted-foreground">{t("windowsHint")}</p>
      </CardContent>
    </Card>
  );

  return (
    <div className="mx-auto grid max-w-3xl gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
      </div>

      {isWindows ? [windowsCard, unixCard] : [unixCard, windowsCard]}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle>{t("manualTitle")}</CardTitle>
          <p className="text-xs text-muted-foreground">{t("manualSubtitle")}</p>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="divide-y">
            {query.isLoading ? (
              <p className="py-3 text-sm text-muted-foreground">
                {tc("loading")}
              </p>
            ) : (
              (query.data?.items ?? []).map((item) => (
                <div
                  key={item.key}
                  className="flex flex-wrap items-center justify-between gap-3 py-2.5"
                >
                  <div>
                    <div className="text-sm font-semibold">{item.label}</div>
                    <div className="font-mono text-xs text-muted-foreground">
                      {item.file}
                      {item.size_bytes !== null
                        ? ` · ${formatBytes(item.size_bytes)}`
                        : ""}
                    </div>
                  </div>
                  {item.ready ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => triggerFileDownload(item.file)}
                    >
                      <Download className="size-3.5" />
                      {t("download")}
                    </Button>
                  ) : (
                    <Badge>{t("unavailable")}</Badge>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="grid gap-2.5 border-t pt-3">
            <p className="text-xs font-medium text-foreground">
              {t("manualStep1")}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("manualStep2Unix")}
            </p>
            <CopyBox text="chmod +x ~/Downloads/publish-* && sudo mv ~/Downloads/publish-* /usr/local/bin/publish" />
            <p className="text-xs text-muted-foreground">
              {t("manualStep2Win")}
            </p>
            <p className="text-xs text-muted-foreground">{t("manualStep3")}</p>
            <CopyBox text={`publish config server ${server}`} />
            {!tls ? <CopyBox text="publish config tls off" /> : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle>{t("nextTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <p className="text-xs text-muted-foreground">
            {t("nextStep1")}{" "}
            <Link href={ROUTES.TOKENS} className="text-primary hover:underline">
              Tokens
            </Link>
          </p>
          <CopyBox text="publish login" />

          <p className="mt-2 text-xs text-muted-foreground">
            {t("nextStep2", { port: examplePort })}
          </p>
          <CopyBox text={`publish http ${examplePort}`} />
          <p className="text-xs text-muted-foreground">{t("nextStep2Note")}</p>

          <p className="mt-2 text-xs text-muted-foreground">
            {t("hostHeaderHint")}
          </p>
          <CopyBox text={`publish http ${examplePort} --host-header rewrite`} />
        </CardContent>
      </Card>
    </div>
  );
}
