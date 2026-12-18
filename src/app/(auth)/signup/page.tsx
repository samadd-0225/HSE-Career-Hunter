import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { AuthForm } from "@/components/auth-form";
import { isSupabaseConfigured } from "@/lib/env";

export const metadata: Metadata = { title: "Create account" };

export default async function SignupPage() {
  await connection();
  if (!isSupabaseConfigured()) redirect("/setup");
  return <AuthForm mode="signup" />;
}
