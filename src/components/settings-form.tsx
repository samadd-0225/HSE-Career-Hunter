"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { savePreferences } from "@/app/actions/profile";
import type { Preferences } from "@/lib/profile";

const lines = (v: string) => v.split("\n").map((s) => s.trim()).filter(Boolean);

export function SettingsForm({ prefs }: { prefs: Preferences }) {
  const router = useRouter();
  const [min, setMin] = useState(prefs.minimum_match_score);
  const [showBelow, setShowBelow] = useState(prefs.show_below_minimum);
  const [preferred, setPreferred] = useState(prefs.preferred_countries.join("\n"));
  const [excluded, setExcluded] = useState(prefs.excluded_countries.join("\n"));
  const [emailNotes, setEmailNotes] = useState(prefs.email_notifications);
  const [pending, start] = useTransition();

  return (
    <form
      className="glass space-y-6 p-5 sm:p-6"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await savePreferences({ minimum_match_score: min, show_below_minimum: showBelow, preferred_countries: lines(preferred), excluded_countries: lines(excluded), email_notifications: emailNotes });
          if (res.ok) toast.success(res.message ?? "Saved");
          else toast.error(res.error);
          router.refresh();
        });
      }}
    >
      <div className="space-y-2">
        <Label htmlFor="min">Minimum match score: <b className="text-navy-deep">{min}%</b></Label>
        <input id="min" type="range" min={50} max={95} step={5} value={min} onChange={(e) => setMin(Number(e.target.value))} className="w-full accent-[var(--gold)]" />
        <p className="text-xs text-muted-foreground">Best Matches, the dashboard and the Application Writer only show jobs at or above this. Default 70%.</p>
      </div>
      <label className="flex items-center gap-3 text-sm">
        <Switch checked={showBelow} onCheckedChange={setShowBelow} />
        Show lower-scoring jobs in All Opportunities by default
      </label>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="preferred">Target countries, in priority order</Label>
          <Textarea id="preferred" rows={10} value={preferred} onChange={(e) => setPreferred(e.target.value)} />
          <p className="text-xs text-muted-foreground">One per line. Higher in the list scores higher for location. Other countries are still searched.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="excluded">Excluded countries</Label>
          <Textarea id="excluded" rows={10} value={excluded} onChange={(e) => setExcluded(e.target.value)} />
        </div>
      </div>
      <label className="flex items-center gap-3 text-sm">
        <Switch checked={emailNotes} onCheckedChange={setEmailNotes} />
        Email me about strong new matches (sending is built in Phase 8; this saves your choice)
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Save />}Save settings</Button>
        <p className="text-xs text-muted-foreground">Mode: drafts only. Nothing is ever sent automatically.</p>
      </div>
    </form>
  );
}
