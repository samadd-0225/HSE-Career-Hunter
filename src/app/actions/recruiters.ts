"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/data";
import { checkEmployerPage } from "@/lib/recruiters/discover";
import type { ActionResult } from "./profile";

/** Reads the employer's own careers page for recruitment addresses (robots.txt respected). */
export async function checkEmployerContacts(jobId: string): Promise<ActionResult> {
  if (!z.uuid().safeParse(jobId).success) return { ok: false, error: "Invalid job." };
  const { db, user } = await requireUser();
  try {
    const r = await checkEmployerPage(db, user.id, jobId);
    revalidatePath(`/jobs/${jobId}`);
    revalidatePath("/recruiters");
    return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.error };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "The careers page could not be checked." };
  }
}
