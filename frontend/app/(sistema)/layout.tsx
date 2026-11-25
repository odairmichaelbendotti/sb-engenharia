"use client";

import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import RequireAuth from "../../src/components/Auth/RequireAuth";

const AppLayout = dynamic(() => import("../../src/components/Layouts/AppLayout"), { ssr: false });

export default function SystemLayout({ children }: { children: ReactNode }) {
  return <RequireAuth><AppLayout>{children}</AppLayout></RequireAuth>;
}
