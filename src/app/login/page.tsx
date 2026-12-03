import type { Metadata } from "next";
import App from "@/components/app";
import { schoolName } from "@/lib/domain";

export const metadata: Metadata = { title: `Sign in · ${schoolName}` };

export default function LoginPage() {
  return <App />;
}
