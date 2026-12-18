"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signIn, signUp, type AuthState } from "@/app/actions/auth";

export function AuthForm({ mode, next, allowSignup = true }: { mode: "login" | "signup"; next?: string; allowSignup?: boolean }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(mode === "login" ? signIn : signUp, undefined);
  return (
    <form action={action} className="glass space-y-5 p-7">
      <div>
        <h2 className="text-2xl">{mode === "login" ? "Sign in" : "Create your account"}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {mode === "login" ? "Welcome back. Your matches are waiting." : "A private workspace for your job search."}
        </p>
      </div>
      {mode === "signup" && (
        <div className="space-y-2">
          <Label htmlFor="full_name">Full name</Label>
          <Input id="full_name" name="full_name" autoComplete="name" required maxLength={120} />
        </div>
      )}
      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required maxLength={254} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">Password</Label>
        <Input id="password" name="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={8} maxLength={128} />
      </div>
      <input type="hidden" name="next" value={next ?? "/"} />
      {state?.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      {state?.message && <p role="status" className="rounded-lg bg-teal/10 px-3 py-2 text-sm text-teal-ink">{state.message}</p>}
      <Button type="submit" className="w-full" size="lg" disabled={pending}>
        {pending && <Loader2 className="animate-spin" />}
        {mode === "login" ? "Sign in" : "Create account"}
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        {mode === "login" ? (
          !allowSignup ? null : <>New here? <Link className="font-bold text-cyan-ink hover:underline" href="/signup">Create an account</Link></>
        ) : (
          <>Already registered? <Link className="font-bold text-cyan-ink hover:underline" href="/login">Sign in</Link></>
        )}
      </p>
    </form>
  );
}
