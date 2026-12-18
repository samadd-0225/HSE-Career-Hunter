import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Brand } from "@/components/brand";
import { isBackendConfigured } from "@/lib/env";

export const metadata: Metadata = { title: "Setup required" };

export default async function SetupPage() {
  await connection();
  if (isBackendConfigured()) redirect("/");
  return (
    <div className="mx-auto max-w-2xl px-5 py-14">
      <Brand href="/setup" />
      <div className="glass mt-8 space-y-4 p-7">
        <p className="eyebrow">Setup required</p>
        <h1 className="text-3xl">Connect your Neon project</h1>
        <p className="text-muted-foreground">
          The app needs a Neon database for your profile and saved jobs, Neon Auth for sign-in, and Neon Storage for CV files. Nothing is shown until they are connected, so no demo or invented data appears.
        </p>
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          <li>In the Neon console, create a project and turn on Auth for its branch.</li>
          <li>Copy <code className="rounded bg-muted px-1">.env.example</code> to <code className="rounded bg-muted px-1">.env.local</code> and fill in <code className="rounded bg-muted px-1">DATABASE_URL</code>, <code className="rounded bg-muted px-1">DATABASE_URL_POOLED</code>, <code className="rounded bg-muted px-1">NEON_AUTH_BASE_URL</code>, a random 32+ character <code className="rounded bg-muted px-1">NEON_AUTH_COOKIE_SECRET</code>, and the storage values.</li>
          <li>Run <code className="rounded bg-muted px-1">npm run db:migrate</code> to create the tables and security rules.</li>
          <li>Restart the app. Full steps are in the README.</li>
        </ol>
      </div>
    </div>
  );
}
