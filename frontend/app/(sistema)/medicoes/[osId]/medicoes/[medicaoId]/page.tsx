"use client";

import dynamic from "next/dynamic";
import PageAccess from "../../../../../../src/components/Auth/PageAccess";

const Screen = dynamic(() => import("../../../../../../src/screens/Medicoes/MedicaoPage"), { ssr: false });

export default function Page() {
  return <PageAccess permission={"canViewEngenharia"}><Screen /></PageAccess>;
}
