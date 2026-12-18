"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getAuth, isAuthConfigured } from "@/lib/auth/server";
import { isOwnerEmail } from "@/lib/owner";

export type AuthState = { error?: string; message?: string } | undefined;

const credentials = z.object({
  email: z.email("Enter a valid email address.").max(254),
  password: z.string().min(8, "Use at least 8 characters.").max(128),
});

function safeNext(next: FormDataEntryValue | null): string {
  const v = typeof next === "string" ? next : "/";
  return v.startsWith("/") && !v.startsWith("//") ? v : "/";
}

function authError(error: { message?: string; code?: string; status?: number } | null | undefined): string {
  if (!error) return "Something went wrong. Please try again.";
  if (error.code === "INVALID_EMAIL_OR_PASSWORD" || error.status === 401) return "Email or password is incorrect.";
  if (error.code === "USER_ALREADY_EXISTS" || error.code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL") return "An account with this email already exists. Sign in instead.";
  if (error.code === "EMAIL_NOT_VERIFIED") return "Confirm your email first: check your inbox, then sign in.";
  return error.message || "Something went wrong. Please try again.";
}

export async function signIn(_prev: AuthState, formData: FormData): Promise<AuthState> {
  if (!isAuthConfigured()) redirect("/setup");
  const parsed = credentials.safeParse({ email: formData.get("email"), password: formData.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { error } = await getAuth().signIn.email({ email: parsed.data.email, password: parsed.data.password });
  if (error) return { error: authError(error) };
  redirect(safeNext(formData.get("next")));
}

export async function signUp(_prev: AuthState, formData: FormData): Promise<AuthState> {
  if (!isAuthConfigured()) redirect("/setup");
  const parsed = credentials
    .extend({ full_name: z.string().trim().min(2, "Enter your name.").max(120) })
    .safeParse({ email: formData.get("email"), password: formData.get("password"), full_name: formData.get("full_name") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  // Personal app: only the owner can have an account.
  if (!(await isOwnerEmail(parsed.data.email))) return { error: "This is a private app. Sign-up is closed." };
  const { data, error } = await getAuth().signUp.email({
    email: parsed.data.email,
    password: parsed.data.password,
    name: parsed.data.full_name,
  });
  if (error) return { error: authError(error) };
  // With "verify email at sign-up" on in Neon Auth, there is no session yet.
  if (!(data as { token?: string | null } | null)?.token) return { message: "Check your inbox and confirm your email, then sign in." };
  redirect("/profile");
}

export async function signOut() {
  if (isAuthConfigured()) await getAuth().signOut();
  redirect("/login");
}
