import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { AuthForm } from "@/components/auth-form";
import { isBackendConfigured } from "@/lib/env";
import { getSessionUser } from "@/lib/auth/server";
import { isOwnerEmail, ownerExists } from "@/lib/owner";
import { signOut } from "@/app/actions/auth";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  await connection();
  if (!isBackendConfigured()) redirect("/setup");
  const user = await getSessionUser();
  if (user && (await isOwnerEmail(user.email))) redirect("/");
  if (user) {
    return (
      <div className="space-y-4 text-center">
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">This is a private app, and {user.email} is not its owner.</p>
        <form action={signOut}>
          <Button type="submit" variant="outline">Sign out</Button>
        </form>
      </div>
    );
  }
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : "/";
  const error = typeof sp.error === "string" ? sp.error : null;
  return (
    <>
      {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Sign-in failed. Please try again.</p>}
      <AuthForm mode="login" next={next} allowSignup={!(await ownerExists())} />
    </>
  );
}
