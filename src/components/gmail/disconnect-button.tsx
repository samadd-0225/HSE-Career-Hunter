"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Unplug } from "lucide-react";
import { Button } from "@/components/ui/button";
import { disconnectGmail } from "@/app/actions/gmail";

export function DisconnectGmailButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await disconnectGmail();
          if (r.ok) toast.success(r.message ?? "Disconnected.");
          else toast.error(r.error);
          router.refresh();
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" /> : <Unplug />}Disconnect Gmail
    </Button>
  );
}
