"use client";

import dynamic from "next/dynamic";
import PageAccess from "../../../src/components/Auth/PageAccess";

const Screen = dynamic(() => import("../../../src/pages/Fiscalizacao/page"), { ssr: false });

export default function Page() {
  return <PageAccess permission={"canManageFiscalizacao"}><Screen /></PageAccess>;
}
