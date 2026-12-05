import * as React from "react";
import { cn } from "@/lib/utils";

export function BrandMark({
  className,
}: {
  className?: string;
}): React.ReactElement {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn("size-7 shrink-0", className)}
    >
      <defs>
        <linearGradient
          id="brand-mark-bg"
          x1="8"
          y1="6"
          x2="56"
          y2="58"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#2563EB" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>
        <linearGradient
          id="brand-mark-beam"
          x1="16"
          y1="32"
          x2="50"
          y2="32"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.72" />
          <stop offset="100%" stopColor="#FFFFFF" />
        </linearGradient>
      </defs>
      <rect
        x="4"
        y="4"
        width="56"
        height="56"
        rx="16"
        fill="url(#brand-mark-bg)"
      />
      <path
        d="M21 44V26C21 19.9249 25.9249 15 32 15C38.0751 15 43 19.9249 43 26V44"
        stroke="white"
        strokeOpacity="0.28"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      <path
        d="M27.5 44V28.5C27.5 24.9101 30.4101 22 34 22C37.5899 22 40.5 24.9101 40.5 28.5C40.5 32.0899 37.5899 35 34 35H17"
        stroke="url(#brand-mark-beam)"
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="17" cy="35" r="3" fill="white" />
      <circle cx="46" cy="20" r="3" fill="#93C5FD" />
    </svg>
  );
}

export function BrandLogo({
  className,
}: {
  className?: string;
}): React.ReactElement {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <BrandMark />
      <span className="text-lg font-bold tracking-tight text-foreground">
        Publish
      </span>
    </span>
  );
}
