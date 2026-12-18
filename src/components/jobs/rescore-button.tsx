"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { rescoreAllJobs, rescoreJob } from "@/app/actions/jobs";

export function RescoreButton({ jobId, label = "Analyse", size = "sm", variant = "outline" }: { jobId?: string; label?: string; size?: "sm" | "default"; variant?: "outline" | "default" }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Button
      size={size}
      variant={variant}
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = jobId ? await rescoreJob(jobId) : await rescoreAllJobs();
          if (res.ok) toast.success(res.message ?? "Done");
          else toast.error(res.error);
          router.refresh();
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" /> : <RefreshCw />}
      {label}
    </Button>
  );
}
