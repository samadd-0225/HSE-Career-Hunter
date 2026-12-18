import { Brand } from "@/components/brand";
import { ShieldCheck, Search, FileText, Send } from "lucide-react";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="mx-auto grid min-h-screen max-w-6xl items-center gap-10 px-5 py-10 lg:grid-cols-2">
      <div className="hidden lg:block">
        <Brand href="/login" />
        <p className="eyebrow mt-10 flex items-center gap-3">
          <span className="inline-block h-0.5 w-6 bg-yellow" />Environmental | Health | Safety
        </p>
        <h1 className="title-gradient mt-3 text-5xl leading-[1.05]">Find the HSE roles that fit you best.</h1>
        <p className="mt-4 max-w-md text-muted-foreground">
          One place to discover vacancies, see how well each one matches your profile, and prepare tailored applications. Only 70%+ matches are shown by default.
        </p>
        <div className="navy-panel mt-8 grid max-w-md gap-4 p-6">
          {[
            [Search, "Job APIs, company boards and pasted LinkedIn posts"],
            [ShieldCheck, "Transparent scoring with mandatory-requirement checks"],
            [FileText, "Tailored cover letters with your portfolio link"],
            [Send, "Gmail drafts only. Nothing is ever sent automatically"],
          ].map(([Icon, text], i) => {
            const I = Icon as typeof Search;
            return (
              <div key={i} className="flex items-center gap-3 text-sm text-white/85">
                <span className="grid size-8 place-items-center rounded-lg bg-yellow/15 text-yellow"><I className="size-4" /></span>
                {text as string}
              </div>
            );
          })}
        </div>
      </div>
      <div className="mx-auto w-full max-w-md">
        <div className="mb-6 lg:hidden"><Brand href="/login" /></div>
        {children}
      </div>
    </div>
  );
}
