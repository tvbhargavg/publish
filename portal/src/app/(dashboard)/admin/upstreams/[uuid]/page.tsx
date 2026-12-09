"use client";

import * as React from "react";
import { useParams } from "next/navigation";
import { TrafficInspector } from "@/components/shared/traffic-inspector";
import { ROUTES } from "@/constants";
import { AdminTabs } from "@/modules/admin/components/admin-tabs";

export default function AdminUpstreamInspectPage(): React.ReactElement {
  const params = useParams<{ uuid: string }>();
  return (
    <TrafficInspector
      scope="admin-upstream"
      uuid={params.uuid}
      backHref={ROUTES.ADMIN_UPSTREAMS}
      headerTabs={<AdminTabs />}
    />
  );
}
