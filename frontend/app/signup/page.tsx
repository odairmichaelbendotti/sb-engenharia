"use client";

import dynamic from "next/dynamic";
const Screen = dynamic(() => import("../../src/screens/auth/SignUp/page"), { ssr: false });
export default function Page() { return <Screen />; }
