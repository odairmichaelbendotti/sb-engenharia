"use client";

import { Suspense, type ReactNode } from "react";
import { NavigationGuardProvider } from "nextjs-nav-guard";
import { Toaster } from "sonner";

export default function Providers({ children }: { children: ReactNode }) {
  return <Suspense fallback={null}>
    <NavigationGuardProvider>{children}<Toaster richColors position="top-right" /></NavigationGuardProvider>
  </Suspense>;
}
