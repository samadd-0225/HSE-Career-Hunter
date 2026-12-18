import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { AuthForm } from "@/components/auth-form";
import { isBackendConfigured } from "@/lib/env";
import Link from "next/link";
import { getSessionUser } from "@/lib/auth/server";
import { ownerExists } from "@/lib/owner";

export const metadata: Metadata = { title: "Create account" };

export default async function SignupPage() {
  await connection();
  if (!isBackendConfigured()) redirect("/setup");
  if (await getSessionUser()) redirect("/");
  if (await ownerExists()) {
    return (
      <div className="space-y-4 text-center">
        <p className="text-sm text-muted-foreground">This is a private app and its owner already has an account, so sign-up is closed.</p>
        <Link className="font-bold text-cyan-ink hover:underline" href="/login">Sign in</Link>
      </div>
    );
  }
  return <AuthForm mode="signup" />;
}
