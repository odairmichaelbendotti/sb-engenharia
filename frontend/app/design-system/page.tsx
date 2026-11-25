import { notFound } from "next/navigation";
import DesignSystemClient from "./client";
export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <DesignSystemClient />;
}
