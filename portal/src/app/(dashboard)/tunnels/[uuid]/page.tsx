"use client";

import * as React from "react";
import { useParams } from "next/navigation";
import { TrafficInspector } from "@/components/shared/traffic-inspector";
import { ROUTES } from "@/constants";

export default function TunnelInspectPage(): React.ReactElement {
  const params = useParams<{ uuid: string }>();
  return (
    <TrafficInspector
      scope="tunnel"
      uuid={params.uuid}
      backHref={ROUTES.DASHBOARD}
    />
  );
}
