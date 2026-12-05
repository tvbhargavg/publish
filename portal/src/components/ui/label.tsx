import * as React from "react";
import { cn } from "@/lib/utils";

export function Label({
  className,
  ...props
}: React.LabelHTMLAttributes<HTMLLabelElement>): React.ReactElement {
  return (
    <label
      className={cn(
        "text-xs font-medium text-muted-foreground select-none",
        className,
      )}
      {...props}
    />
  );
}
