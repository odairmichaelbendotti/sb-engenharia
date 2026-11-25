"use client";
import dynamic from "next/dynamic";
const Screen = dynamic(() => import("../../src/screens/DesignSystem/page"), { ssr: false });
export default function DesignSystemClient() { return <Screen />; }
