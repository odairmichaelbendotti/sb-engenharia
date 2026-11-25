"use client";

import dynamic from "next/dynamic";
const Screen = dynamic(() => import("../../src/screens/auth/SignIn/page"), { ssr: false });
export default function Page() { return <Screen />; }
