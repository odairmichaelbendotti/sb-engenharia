import type { Metadata } from "next";
import type { ReactNode } from "react";
import "../src/index.css";
import Providers from "./providers";

export const metadata: Metadata = {
  title: "SB Engenharia",
  description: "Gestão de obras, contratos, fiscalização e medições.",
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="pt-BR">
    <head>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      <link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700&display=swap" rel="stylesheet" />
    </head>
    <body><Providers>{children}</Providers></body>
  </html>;
}
