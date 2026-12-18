import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Brand } from "@/components/brand";
import { isSupabaseConfigured } from "@/lib/env";

export const metadata: Metadata = { title: "Setup required" };

export default async function SetupPage() {
  await connection();
  if (isSupabaseConfigured()) redirect("/");
  return (
    <div className="mx-auto max-w-2xl px-5 py-14">
      <Brand href="/setup" />
      <div className="glass mt-8 space-y-4 p-7">
        <p className="eyebrow">Setup required</p>
        <h1 className="text-3xl">Connect a Supabase project</h1>
        <p className="text-muted-foreground">
          The app needs a Supabase database for sign-in, your profile, CV storage and saved jobs. Nothing is shown until it is connected, so no demo or invented data appears.
        </p>
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          <li>Create a free project at supabase.com.</li>
          <li>Run the SQL files in <code className="rounded bg-muted px-1">supabase/migrations/</code> in order (SQL editor, or <code className="rounded bg-muted px-1">supabase db push</code>).</li>
          <li>Copy <code className="rounded bg-muted px-1">.env.example</code> to <code className="rounded bg-muted px-1">.env.local</code> and fill in <code className="rounded bg-muted px-1">NEXT_PUBLIC_SUPABASE_URL</code> and <code className="rounded bg-muted px-1">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>.</li>
          <li>Restart the app. Full steps are in the README.</li>
        </ol>
      </div>
    </div>
  );
}
