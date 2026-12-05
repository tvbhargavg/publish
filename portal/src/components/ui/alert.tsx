import * as React from "react";
import { cn } from "@/lib/utils";

export function Alert({
  className,
  variant = "info",
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  variant?: "info" | "success" | "warning" | "error";
}): React.ReactElement {
  const styles =
    variant === "success"
      ? "border-success/40 bg-success-bg text-success"
      : variant === "warning"
        ? "border-warning/40 bg-warning-bg text-warning"
        : variant === "error"
          ? "border-error/40 bg-error-bg text-error"
          : "border-border bg-muted text-foreground";

  return (
    <div
      role="alert"
      className={cn("rounded-xl border px-4 py-3 text-sm", styles, className)}
      {...props}
    />
  );
}
