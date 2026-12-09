"use client";

import * as React from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Link2,
  Pause,
  Play,
  RefreshCw,
  RotateCw,
  Trash2,
  Unlink,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { CopyBox } from "@/components/shared/copy-box";
import {
  PayloadSection,
  statusBadgeVariant,
} from "@/components/shared/payload-viewer";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ROUTES } from "@/constants";
import { extractApiError } from "@/lib/api-client";
import { cn, formatBytes, formatRelativeTime } from "@/lib/utils";
import {
  inspectService,
  type InspectScope,
} from "@/modules/inspect/inspect-service";
import type { InspectLogEntry } from "@/types";

interface TrafficInspectorProps {
  scope: InspectScope;
  uuid: string;
  token?: string;
  backHref?: string;
  headerTabs?: React.ReactNode;
}

export function TrafficInspector({
  scope,
  uuid,
  token,
  backHref,
  headerTabs,
}: TrafficInspectorProps): React.ReactElement {
  const t = useTranslations("inspector");
  const ta = useTranslations("admin");
  const qc = useQueryClient();

  const [filter, setFilter] = React.useState("");
  const [autoRefresh, setAutoRefresh] = React.useState(true);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);

  const queryKey = ["inspect", scope, uuid, token ?? ""];
  const query = useQuery({
    queryKey,
    queryFn: () => inspectService.fetchDetails(scope, uuid, token),
    refetchInterval: autoRefresh ? 3000 : false,
    retry: scope === "public" ? false : 1,
  });

  const requests = React.useMemo(
    () => query.data?.requests ?? [],
    [query.data?.requests],
  );

  React.useEffect(() => {
    if (requests.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !requests.some((r) => r.id === selectedId)) {
      setSelectedId(requests[0].id);
    }
  }, [requests, selectedId]);

  const clearMutation = useMutation({
    mutationFn: () => inspectService.clearLogs(scope, uuid, token),
    onSuccess: () => {
      setSelectedId(null);
      qc.invalidateQueries({ queryKey });
      toast.success(t("clearSuccess"));
    },
    onError: (err) => toast.error(extractApiError(err).message),
  });

  const replayMutation = useMutation({
    mutationFn: (requestId: string) =>
      inspectService.replayRequest(scope, uuid, requestId, token),
    onSuccess: (res) => {
      if (res.entry?.id) {
        setSelectedId(res.entry.id);
      }
      qc.invalidateQueries({ queryKey });
      toast.success(t("replaySuccess"));
    },
    onError: (err) => toast.error(extractApiError(err).message),
  });

  const shareMutation = useMutation({
    mutationFn: () => {
      if (scope === "public") {
        throw new Error("Unsupported");
      }
      return inspectService.enableShare(scope, uuid);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey });
      toast.success(t("shareEnabled"));
    },
    onError: (err) => toast.error(extractApiError(err).message),
  });

  const revokeMutation = useMutation({
    mutationFn: () => {
      if (scope === "public") {
        throw new Error("Unsupported");
      }
      return inspectService.revokeShare(scope, uuid);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey });
      toast.success(t("shareRevoked"));
    },
    onError: (err) => toast.error(extractApiError(err).message),
  });

  const filteredRequests = React.useMemo(() => {
    const term = filter.trim().toLowerCase();
    if (!term) return requests;
    return requests.filter(
      (item) =>
        item.method.toLowerCase().includes(term) ||
        item.path.toLowerCase().includes(term) ||
        String(item.status).includes(term),
    );
  }, [filter, requests]);

  const selected: InspectLogEntry | null =
    requests.find((r) => r.id === selectedId) ?? filteredRequests[0] ?? null;

  if (query.isError) {
    return (
      <div className="grid gap-4">
        {backHref ? (
          <div>
            <Link
              href={backHref}
              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="size-4" />
              {t("backToList")}
            </Link>
          </div>
        ) : null}
        <Alert variant="error">
          <div className="grid gap-1">
            <p className="font-semibold">
              {scope === "public"
                ? t("invalidShareTitle")
                : extractApiError(query.error).message}
            </p>
            {scope === "public" ? (
              <p className="text-xs">{t("invalidShareHint")}</p>
            ) : null}
          </div>
        </Alert>
      </div>
    );
  }

  const route = query.data?.route;
  const stats = query.data?.stats;
  const origin =
    typeof window !== "undefined" ? window.location.origin : "";
  const shareUrl =
    route?.share_token && origin
      ? `${origin}${ROUTES.INSPECT}/${route.uuid}?token=${encodeURIComponent(route.share_token)}`
      : null;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          {backHref ? (
            <Link
              href={backHref}
              className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="size-4" />
              {t("backToList")}
            </Link>
          ) : null}
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight">
              {scope === "admin-upstream" || scope === "admin-tunnel"
                ? ta("title")
                : t("title")}
            </h1>
            {route ? (
              <Badge variant={route.online ? "success" : "default"}>
                {route.status}
              </Badge>
            ) : null}
          </div>
          {route ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <span>
                {t("publicUrl")}:{" "}
                <a
                  href={route.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-primary hover:underline"
                >
                  {route.url}
                </a>
              </span>
              <span>
                {t("targetLabel")}:{" "}
                <code className="font-mono text-xs text-foreground">
                  {route.target}
                </code>
              </span>
            </div>
          ) : null}
        </div>
        <Badge variant="default">{t("retentionNote")}</Badge>
      </div>

      {headerTabs}

      {stats ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardContent className="pt-4">
              <div className="text-xs font-medium text-muted-foreground">
                {t("statRequests")}
              </div>
              <div className="mt-1 text-2xl font-bold">{stats.requests}</div>
              <div className="mt-1 text-xs text-muted-foreground">
                {t("statCodes", {
                  s2: stats.status_2xx,
                  s3: stats.status_3xx,
                  s4: stats.status_4xx,
                  s5: stats.status_5xx,
                })}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="text-xs font-medium text-muted-foreground">
                {t("statTrafficIn")}
              </div>
              <div className="mt-1 text-2xl font-bold">
                {formatBytes(stats.bytes_in)}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {t("requestPayloads")}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="text-xs font-medium text-muted-foreground">
                {t("statTrafficOut")}
              </div>
              <div className="mt-1 text-2xl font-bold">
                {formatBytes(stats.bytes_out)}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {t("responsePayloads")}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="text-xs font-medium text-muted-foreground">
                {t("statBuffered")}
              </div>
              <div className="mt-1 text-2xl font-bold">{requests.length}</div>
              <div className="mt-1 text-xs text-muted-foreground">
                {stats.last_request_at > 0
                  ? t("lastHit", {
                      ago: formatRelativeTime(
                        new Date(stats.last_request_at * 1000).toISOString(),
                      ),
                    })
                  : t("waitingTraffic")}
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {scope !== "public" && route ? (
        <Card>
          <CardContent className="grid gap-3 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">{t("shareTitle")}</h2>
                <p className="text-xs text-muted-foreground">
                  {t("shareHint")}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={route.share_enabled ? "outline" : "default"}
                  disabled={shareMutation.isPending}
                  onClick={() => shareMutation.mutate()}
                >
                  {route.share_enabled ? (
                    <RotateCw className="size-3.5" />
                  ) : (
                    <Link2 className="size-3.5" />
                  )}
                  {route.share_enabled ? t("shareRotate") : t("shareEnable")}
                </Button>
                {route.share_enabled ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={revokeMutation.isPending}
                    onClick={() => revokeMutation.mutate()}
                  >
                    <Unlink className="size-3.5" />
                    {t("shareRevoke")}
                  </Button>
                ) : null}
              </div>
            </div>
            {shareUrl ? (
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="grid gap-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    {t("portalShareLink")}
                  </span>
                  <CopyBox text={shareUrl} />
                </div>
                {route.inspector_port_url ? (
                  <div className="grid gap-1">
                    <span className="text-xs font-medium text-muted-foreground">
                      {t("port4040Link")}
                    </span>
                    <CopyBox text={route.inspector_port_url} />
                  </div>
                ) : null}
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
          <Input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t("filterPlaceholder")}
            className="max-w-sm"
          />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setAutoRefresh((v) => !v)}
            >
              {autoRefresh ? (
                <Pause className="size-3.5" />
              ) : (
                <Play className="size-3.5" />
              )}
              {autoRefresh ? t("autoRefreshOn") : t("autoRefreshOff")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void query.refetch()}
            >
              <RefreshCw
                className={cn("size-3.5", query.isFetching && "animate-spin")}
              />
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={clearMutation.isPending || requests.length === 0}
              onClick={() => clearMutation.mutate()}
            >
              <Trash2 className="size-3.5" />
              {t("clearRequests")}
            </Button>
          </div>
        </div>

        <div className="grid lg:grid-cols-[minmax(300px,38%)_1fr]">
          <div className="max-h-[65vh] overflow-y-auto border-b lg:border-r lg:border-b-0">
            <div className="flex items-center justify-between border-b bg-muted/30 px-4 py-2 text-xs font-semibold text-muted-foreground">
              <span>{t("allRequests")}</span>
              <span>{filteredRequests.length}</span>
            </div>

            {filteredRequests.length === 0 ? (
              <div className="p-8 text-center text-sm text-muted-foreground">
                {t("emptyRequests")}
              </div>
            ) : (
              <div>
                {filteredRequests.map((entry) => {
                  const isActive = selected?.id === entry.id;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => setSelectedId(entry.id)}
                      className={cn(
                        "flex w-full cursor-pointer items-center gap-2.5 border-b px-4 py-2.5 text-left text-xs transition-colors hover:bg-muted/50",
                        isActive &&
                          "border-l-2 border-l-primary bg-primary/5",
                      )}
                    >
                      <span className="min-w-0 flex-1 truncate font-mono font-semibold">
                        {entry.method} {entry.path}
                      </span>
                      <Badge variant={statusBadgeVariant(entry.status)}>
                        {entry.status}
                      </Badge>
                      <span className="w-16 shrink-0 text-right font-mono text-muted-foreground">
                        {entry.duration_ms.toFixed(1)}ms
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="max-h-[65vh] overflow-y-auto p-4">
            {!selected ? (
              <div className="py-12 text-center text-sm text-muted-foreground">
                {t("selectPrompt")}
              </div>
            ) : (
              <div className="grid gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <div className="flex flex-wrap items-center gap-3">
                    <span>{formatRelativeTime(selected.timestamp)}</span>
                    <span>
                      {t("duration")}:{" "}
                      <strong className="text-foreground">
                        {selected.duration_ms.toFixed(2)}ms
                      </strong>
                    </span>
                    <span>
                      {t("clientIp")}:{" "}
                      <code className="font-mono text-foreground">
                        {selected.client_ip || "—"}
                      </code>
                    </span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={replayMutation.isPending}
                    onClick={() => replayMutation.mutate(selected.id)}
                  >
                    <RotateCw
                      className={cn(
                        "size-3.5",
                        replayMutation.isPending && "animate-spin",
                      )}
                    />
                    {replayMutation.isPending ? t("replaying") : t("replay")}
                  </Button>
                </div>

                <PayloadSection
                  title={`${selected.method} ${selected.path}`}
                  startLine={`${selected.method} ${selected.path} ${selected.protocol || "HTTP/1.1"}`}
                  headers={selected.request_headers}
                  bodyB64={selected.request_body}
                  sizeBytes={selected.request_size}
                  truncated={selected.request_truncated}
                />

                <PayloadSection
                  title=""
                  badge={{
                    label: selected.status_text || String(selected.status),
                    variant: statusBadgeVariant(selected.status),
                  }}
                  startLine={`${selected.protocol || "HTTP/1.1"} ${selected.status_text || selected.status}`}
                  headers={selected.response_headers}
                  bodyB64={selected.response_body}
                  sizeBytes={selected.response_size}
                  truncated={selected.response_truncated}
                />
              </div>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
