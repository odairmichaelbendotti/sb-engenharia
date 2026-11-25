"use client";

import type { ReactNode } from "react";
import RequireRole from "./RequireRole";
import type { usePermission } from "../../hooks/usePermission";

type Permission = keyof ReturnType<typeof usePermission>;
export default function PageAccess({ permission, children }: { permission?: Permission | Permission[]; children: ReactNode }) {
  if (!permission) return children;
  return <RequireRole allow={(permissions) => (Array.isArray(permission) ? permission : [permission]).some((key) => permissions[key] === true)}>{children}</RequireRole>;
}
