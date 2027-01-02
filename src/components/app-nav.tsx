"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard, Search, Star, Briefcase, Users, PenLine, ClipboardList, Activity, Plug, UserRound, Mail, Settings, Menu, Bell, CheckSquare,
} from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Brand } from "@/components/brand";
import { cn } from "@/lib/utils";

export const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/discover", label: "Discover Jobs", icon: Search },
  { href: "/matches", label: "Best Matches", icon: Star },
  { href: "/opportunities", label: "All Opportunities", icon: Briefcase },
  { href: "/applied", label: "Applied Jobs", icon: CheckSquare },
  { href: "/recruiters", label: "Recruiters", icon: Users },
  { href: "/writer", label: "Application Writer", icon: PenLine },
  { href: "/applications", label: "My Applications", icon: ClipboardList },
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/monitoring", label: "Monitoring Centre", icon: Activity },
  { href: "/sources", label: "Job Sources", icon: Plug },
  { href: "/profile", label: "My CV & Profile", icon: UserRound },
  { href: "/gmail", label: "Gmail Integration", icon: Mail },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

function NavList({ onNavigate, counts, minScore }: { onNavigate?: () => void; counts?: Record<string, number>; minScore: number }) {
  const pathname = usePathname();
  return (
    <nav className="space-y-1" aria-label="Main">
      {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
        const active = href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");
        const count = counts?.[href];
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] font-semibold transition-colors",
              active ? "bg-navy-deep text-white shadow-card" : "text-ink/80 hover:bg-white hover:text-navy-deep",
            )}
          >
            <Icon className={cn("size-[18px]", active ? "text-yellow" : "text-muted-foreground group-hover:text-cyan-ink")} />
            <span className="flex-1">{href === "/matches" ? `${label} (${minScore}%+)` : label}</span>
            {count ? (
              <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", active ? "bg-yellow text-navy-deep" : "bg-yellow/20 text-yellow-ink")}>{count}</span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}

export function Sidebar({ counts, minScore }: { counts?: Record<string, number>; minScore: number }) {
  return (
    <aside className="sticky top-0 hidden h-screen w-[270px] shrink-0 flex-col gap-6 border-r border-border bg-white/70 px-4 py-6 backdrop-blur-md lg:flex">
      <div className="px-2"><Brand /></div>
      <div className="flex-1 overflow-y-auto"><NavList counts={counts} minScore={minScore} /></div>
    </aside>
  );
}

export function MobileNav({ counts, minScore }: { counts?: Record<string, number>; minScore: number }) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="outline" size="icon" className="lg:hidden" aria-label="Open menu">
          <Menu />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="w-[290px] bg-white p-4">
        <SheetHeader className="px-1">
          <SheetTitle><Brand /></SheetTitle>
        </SheetHeader>
        <NavList counts={counts} minScore={minScore} onNavigate={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}
