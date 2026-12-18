import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { AuthForm } from "@/components/auth-form";
import { isBackendConfigured } from "@/lib/env";
import { getSessionUser } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Create account" };

export default async function SignupPage() {
  await connection();
  if (!isBackendConfigured()) redirect("/setup");
  if (await getSessionUser()) redirect("/");
  return <AuthForm mode="signup" />;
}
