"use client";

import dynamic from "next/dynamic";
import PageAccess from "../../../src/components/Auth/PageAccess";

const Screen = dynamic(() => import("../../../src/screens/Approval/page"), { ssr: false });

export default function Page() {
  return <PageAccess permission={"canApproveUsers"}><Screen /></PageAccess>;
}
