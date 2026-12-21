/** Application pipeline statuses, in pipeline order. */
export const STATUSES = [
  "discovered",
  "under_review",
  "shortlisted",
  "draft_prepared",
  "awaiting_approval",
  "applied",
  "interview",
  "assessment",
  "offer",
  "rejected",
  "withdrawn",
  "expired",
] as const;
export type AppStatus = (typeof STATUSES)[number];

export const STATUS_LABEL: Record<AppStatus, string> = {
  discovered: "Discovered",
  under_review: "Under review",
  shortlisted: "Shortlisted",
  draft_prepared: "Draft prepared",
  awaiting_approval: "Awaiting approval",
  applied: "Applied",
  interview: "Interview",
  assessment: "Assessment",
  offer: "Offer",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
  expired: "Expired",
};

export const STATUS_HINT: Record<AppStatus, string> = {
  discovered: "Found by the search.",
  under_review: "You are reading the advert.",
  shortlisted: "Worth applying to.",
  draft_prepared: "Application text saved.",
  awaiting_approval: "Gmail draft ready for you to check and send.",
  applied: "You confirmed you submitted it.",
  interview: "Interview arranged.",
  assessment: "Test or assessment stage.",
  offer: "Offer received.",
  rejected: "Not successful.",
  withdrawn: "You withdrew.",
  expired: "The vacancy closed.",
};

/** Board columns: closed statuses are grouped so the board stays readable. */
export const BOARD_COLUMNS: { key: string; label: string; statuses: AppStatus[] }[] = [
  { key: "considering", label: "Considering", statuses: ["discovered", "under_review", "shortlisted"] },
  { key: "preparing", label: "Preparing", statuses: ["draft_prepared", "awaiting_approval"] },
  { key: "applied", label: "Applied", statuses: ["applied"] },
  { key: "in_process", label: "Interview / assessment", statuses: ["interview", "assessment"] },
  { key: "offer", label: "Offer", statuses: ["offer"] },
  { key: "closed", label: "Closed", statuses: ["rejected", "withdrawn", "expired"] },
];

export const CLOSED: AppStatus[] = ["rejected", "withdrawn", "expired", "offer"];

export function isStatus(v: unknown): v is AppStatus {
  return typeof v === "string" && (STATUSES as readonly string[]).includes(v);
}

/** Applied and every later stage: these jobs leave the job lists for the Applied list. */
export const APPLIED_OR_LATER: AppStatus[] = ["applied", "interview", "assessment", "offer", "rejected", "withdrawn"];

export function isAppliedStatus(s: string): boolean {
  return (APPLIED_OR_LATER as string[]).includes(s);
}

/** Statuses after applying; reaching them implies the user applied. */
export const AFTER_APPLIED: AppStatus[] = ["interview", "assessment", "offer", "rejected"];

/**
 * Checks a status change. Marking Applied needs the user's explicit
 * confirmation and a date that is not in the future.
 */
export function checkStatusChange(
  to: AppStatus,
  opts: { confirmApplied?: boolean; appliedAt?: string | null; currentAppliedAt?: string | null; now?: Date },
): { ok: true; appliedAt: string | null } | { ok: false; error: string } {
  const now = opts.now ?? new Date();
  if (to === "applied") {
    if (!opts.confirmApplied) return { ok: false, error: "Confirm that you submitted the application before marking it Applied." };
    if (!opts.appliedAt || !/^\d{4}-\d{2}-\d{2}$/.test(opts.appliedAt)) return { ok: false, error: "Add the date you applied." };
    const d = new Date(`${opts.appliedAt}T12:00:00Z`);
    if (Number.isNaN(d.getTime())) return { ok: false, error: "That date is not valid." };
    if (d.getTime() > now.getTime() + 36 * 3600 * 1000) return { ok: false, error: "The application date can't be in the future." };
    return { ok: true, appliedAt: d.toISOString() };
  }
  return { ok: true, appliedAt: opts.currentAppliedAt ?? null };
}

export function followUpDue(followUpAt: string | null, now = new Date()): boolean {
  return !!followUpAt && Date.parse(followUpAt) <= now.getTime();
}
