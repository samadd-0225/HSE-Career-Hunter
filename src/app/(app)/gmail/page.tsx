import { Mail, ShieldCheck } from "lucide-react";
import { PageHeader, PhaseNotice } from "@/components/shared/page-header";
import { requireUser } from "@/lib/data";
import { integrationStatuses } from "@/lib/env";

export const metadata = { title: "Gmail Integration" };

export default async function GmailPage() {
  await requireUser();
  const gmail = integrationStatuses().find((i) => i.key === "gmail")!;
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Gmail integration" title="Gmail drafts" description="The app will create drafts in your Gmail for you to review and send yourself. It will never send email on its own." />
      <section className="glass flex flex-col gap-4 p-6 sm:flex-row sm:items-center">
        <span className="grid size-12 place-items-center rounded-2xl bg-navy-deep text-yellow"><Mail /></span>
        <div className="flex-1">
          <p className="font-extrabold text-navy-deep">Status: not connected</p>
          <p className="text-sm text-muted-foreground">{gmail.detail}</p>
        </div>
      </section>
      <section className="glass space-y-2 p-6 text-sm">
        <h2 className="flex items-center gap-2 text-lg"><ShieldCheck className="size-5 text-teal-ink" />What it will be allowed to do</h2>
        <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
          <li>Only the <code className="rounded bg-muted px-1">gmail.compose</code> permission (create drafts). No reading your inbox.</li>
          <li>Create one draft per application, with your chosen CV attached and your portfolio link in the body.</li>
          <li>Never send. You open the draft in Gmail and press Send yourself.</li>
        </ul>
        <p className="pt-2 text-muted-foreground">Until then, every job page has Copy and Download buttons for the email text.</p>
      </section>
      <PhaseNotice phase={7}>Google OAuth, secure token storage and draft creation are built and tested in Phase 7.</PhaseNotice>
    </div>
  );
}
