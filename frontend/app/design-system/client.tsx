"use client";
import dynamic from "next/dynamic";
const Screen = dynamic(() => import("../../src/pages/DesignSystem/page"), { ssr: false });
export default function DesignSystemClient() { return <Screen />; }
