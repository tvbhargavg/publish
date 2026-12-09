"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { cn, formatBytes } from "@/lib/utils";

export type PayloadTab = "summary" | "headers" | "raw" | "binary";

function decodeBase64Bytes(b64: string): Uint8Array {
  if (!b64) return new Uint8Array(0);
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch {
    return new Uint8Array(0);
  }
}

function isBinaryBytes(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false;
  const sample = bytes.slice(0, 512);
  let ctrl = 0;
  for (let i = 0; i < sample.length; i += 1) {
    const b = sample[i];
    if (b === 0) return true;
    if (b < 32 && b !== 9 && b !== 10 && b !== 13) {
      ctrl += 1;
    }
  }
  return ctrl / sample.length > 0.1;
}

function decodeUtf8(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  try {
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  } catch {
    return "";
  }
}

function toHexDump(b64: string): string {
  const bytes = decodeBase64Bytes(b64);
  if (bytes.length === 0) return "";
  const lines: string[] = [];
  for (let i = 0; i < bytes.length; i += 16) {
    const slice = bytes.slice(i, i + 16);
    const hex = Array.from(slice)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join(" ");
    const ascii = Array.from(slice)
      .map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : "."))
      .join("");
    lines.push(
      `${i.toString(16).padStart(6, "0")}  ${hex.padEnd(47, " ")}  ${ascii}`,
    );
  }
  return lines.join("\n");
}

function tryPrettyJson(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
    return text;
  }
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return text;
  }
}

export function statusBadgeVariant(
  code: number,
): "success" | "primary" | "warning" | "destructive" {
  if (code >= 500) return "destructive";
  if (code >= 400) return "warning";
  if (code >= 300) return "primary";
  return "success";
}

interface PayloadSectionProps {
  title: React.ReactNode;
  badge?: {
    label: string;
    variant: "success" | "primary" | "warning" | "destructive";
  };
  startLine: string;
  headers: Record<string, string[]>;
  bodyB64: string;
  sizeBytes: number;
  truncated: boolean;
}

export function PayloadSection({
  title,
  badge,
  startLine,
  headers,
  bodyB64,
  sizeBytes,
  truncated,
}: PayloadSectionProps): React.ReactElement {
  const t = useTranslations("inspector");
  const [tab, setTab] = React.useState<PayloadTab>("summary");

  const tabs: Array<{ id: PayloadTab; label: string }> = [
    { id: "summary", label: t("tabSummary") },
    { id: "headers", label: t("tabHeaders") },
    { id: "raw", label: t("tabRaw") },
    { id: "binary", label: t("tabBinary") },
  ];

  const headerKeys = React.useMemo(
    () => Object.keys(headers).sort((a, b) => a.localeCompare(b)),
    [headers],
  );
  const rawBytes = React.useMemo(() => decodeBase64Bytes(bodyB64), [bodyB64]);
  const binaryPayload = React.useMemo(
    () => isBinaryBytes(rawBytes),
    [rawBytes],
  );
  const textBody = React.useMemo(
    () => (binaryPayload ? "" : decodeUtf8(rawBytes)),
    [binaryPayload, rawBytes],
  );
  const locationHeader = headers.Location?.[0] ?? headers.location?.[0] ?? null;
  const contentTypeHeader =
    headers["Content-Type"]?.[0] ?? headers["content-type"]?.[0] ?? null;
  const contentEncodingHeader =
    headers["Content-Encoding"]?.[0] ?? headers["content-encoding"]?.[0] ?? null;
  const binaryDetails = [
    contentTypeHeader,
    contentEncodingHeader ? `encoding: ${contentEncodingHeader}` : null,
    formatBytes(sizeBytes),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="overflow-hidden rounded-xl border bg-background">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {badge ? (
            <Badge variant={badge.variant}>{badge.label}</Badge>
          ) : null}
          <span className="font-mono text-xs font-semibold break-all">
            {title}
          </span>
          <span className="text-xs text-muted-foreground">
            {formatBytes(sizeBytes)}
          </span>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-muted p-0.5">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cn(
                "cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                tab === item.id
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="max-h-80 overflow-auto p-3.5 text-xs">
        {tab === "headers" ? (
          headerKeys.length === 0 ? (
            <p className="text-muted-foreground">{t("noHeaders")}</p>
          ) : (
            <table className="w-full border-collapse">
              <tbody>
                {headerKeys.map((k) => (
                  <tr key={k} className="border-b last:border-b-0">
                    <td className="w-48 py-1.5 pr-3 align-top font-semibold text-muted-foreground break-words">
                      {k}
                    </td>
                    <td className="py-1.5 font-mono break-all">
                      {headers[k].join(", ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        ) : null}

        {tab === "raw" ? (
          <pre className="font-mono leading-relaxed whitespace-pre-wrap break-words">
            {[
              startLine,
              ...headerKeys.map((k) => `${k}: ${headers[k].join(", ")}`),
              ...(binaryPayload
                ? ["", t("binaryBodyHint", { details: binaryDetails })]
                : textBody
                  ? ["", textBody]
                  : []),
            ].join("\n")}
          </pre>
        ) : null}

        {tab === "binary" ? (
          <pre className="font-mono leading-relaxed whitespace-pre-wrap break-words">
            {toHexDump(bodyB64) || t("emptyBody")}
          </pre>
        ) : null}

        {tab === "summary" ? (
          <div className="grid gap-2">
            {truncated ? (
              <p className="text-muted-foreground">
                {t("truncatedBody", { total: formatBytes(sizeBytes) })}
              </p>
            ) : null}
            {locationHeader ? (
              <p className="font-mono text-muted-foreground">
                Location: <span className="text-foreground">{locationHeader}</span>
              </p>
            ) : null}
            {binaryPayload ? (
              <p className="text-muted-foreground">
                {t("binaryBodyHint", { details: binaryDetails })}
              </p>
            ) : (
              <pre className="font-mono leading-relaxed whitespace-pre-wrap break-words">
                {tryPrettyJson(textBody) || t("emptyBody")}
              </pre>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
