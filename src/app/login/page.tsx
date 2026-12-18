"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Building2, Eye, EyeOff, KeyRound, LockKeyhole, Mail, Sparkles } from "lucide-react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [role, setRole] = useState<"landlord" | "tenant">("landlord");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("error") === "oauth") {
      setMessage("Google sign-in could not finish. Check the Supabase Google provider settings and try again.");
    }
  }, []);

  async function signInWithGoogle() {
    setBusy(true); setMessage("");
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error) { setMessage(error.message); setBusy(false); }
  }

  async function submit(formData: FormData) {
    setBusy(true); setMessage("");
    const supabase = createClient();
    const password = String(formData.get("password") || "");
    const rawLogin = String(formData.get("login") || "").trim();
    try {
      if (mode === "signup") {
        const email = String(formData.get("email") || "").trim().toLowerCase();
        const name = String(formData.get("name") || "").trim();
        const { error } = await supabase.auth.signUp({ email, password, options: { data: { display_name: name } } });
        if (error) throw error;
        setMessage("Confirmation email requested. Check Spam; if it never arrives, use Google sign-in or ask the project owner to configure custom SMTP.");
      } else {
        const email = role === "tenant" ? `${rawLogin.toLowerCase()}@tenant.kiraya.app` : rawLogin.toLowerCase();
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        if (role === "landlord") {
          const inviteResponse = await fetch("/api/workspace-admins/accept", { method: "POST" });
          if (!inviteResponse.ok) {
            const result = await inviteResponse.json().catch(() => ({}));
            throw new Error(result.error || "Could not accept the workspace invitation.");
          }
        }
        window.location.assign("/");
      }
    } catch (e) { setMessage(e instanceof Error ? e.message : "Something went wrong. Please try again."); }
    finally { setBusy(false); }
  }

  return <main className="min-h-screen bg-[#f4f6f1] lg:grid lg:grid-cols-[1.08fr_.92fr]">
    <section className="relative hidden min-h-screen overflow-hidden bg-[#123b2c] px-14 py-12 text-white lg:flex lg:flex-col lg:justify-between">
      <div className="absolute -right-28 -top-24 h-[470px] w-[470px] rounded-full border border-white/10" />
      <div className="absolute -right-12 top-[-5px] h-[340px] w-[340px] rounded-full border border-white/10" />
      <div className="absolute -bottom-48 -left-40 h-[520px] w-[520px] rounded-full border border-white/10" />
      <Link href="/login" className="relative flex items-center gap-3 font-display text-xl font-extrabold tracking-tight"><span className="grid h-10 w-10 place-items-center rounded-xl bg-[#e4f17d] text-[#174835]"><Building2 size={21}/></span>kiraya</Link>
      <div className="relative max-w-xl pb-14">
        <div className="mb-7 flex items-center gap-2 text-xs font-semibold uppercase tracking-[.18em] text-[#c8d6c8]"><Sparkles size={14}/> A clearer way to rent</div>
        <h1 className="font-display text-5xl font-semibold leading-[1.12] tracking-[-.04em]">Less chasing.<br/>More peace of mind.</h1>
        <p className="mt-6 max-w-md text-base leading-7 text-[#c4d0c7]">Keep every home, lease and payment in one calm space. Give tenants a simple view of their own rental details.</p>
        <div className="mt-12 grid grid-cols-3 gap-6 border-t border-white/15 pt-6">
          {[['01','Your properties'],['02','Your rent ledger'],['03','Your tenant portal']].map(([n,l])=><div key={n}><div className="text-[10px] font-bold tracking-[.2em] text-[#e4f17d]">{n}</div><div className="mt-2 text-xs text-[#d0ddd4]">{l}</div></div>)}
        </div>
      </div>
      <div className="relative text-xs text-[#9eb3a5]">Thoughtfully built for the way you rent.</div>
    </section>
    <section className="flex min-h-screen items-center justify-center px-5 py-10 sm:px-10">
      <div className="w-full max-w-[410px]">
        <Link href="/login" className="mb-12 flex items-center gap-2 font-display text-lg font-extrabold tracking-tight lg:hidden"><span className="grid h-9 w-9 place-items-center rounded-xl bg-[#1d684d] text-white"><Building2 size={19}/></span>kiraya</Link>
        <div className="mb-9"><div className="mb-3 text-xs font-bold uppercase tracking-[.17em] text-[#1d684d]">Welcome to Kiraya</div><h2 className="font-display text-[32px] font-bold tracking-[-.04em]">{mode === "signup" ? "Create your account" : "Good to see you"}</h2><p className="mt-2 text-sm text-[#79837e]">{mode === "signup" ? "Start bringing your rentals together." : "Sign in to pick up where you left off."}</p></div>
        {mode === "login" && <div className="mb-6 flex rounded-xl bg-[#e9ede7] p-1">
          <button onClick={()=>{setRole("landlord");setMessage("");}} className={`flex-1 rounded-lg py-2.5 text-sm font-semibold transition ${role === "landlord" ? "bg-white text-[#1b2822] shadow-sm" : "text-[#748078]"}`}>Landlord</button>
          <button onClick={()=>{setRole("tenant");setMessage("");}} className={`flex-1 rounded-lg py-2.5 text-sm font-semibold transition ${role === "tenant" ? "bg-white text-[#1b2822] shadow-sm" : "text-[#748078]"}`}>Tenant</button>
        </div>}
        <form action={submit} className="space-y-4">
          {mode === "signup" && <div><label className="label">Your name</label><div className="relative"><input className="field pl-10" name="name" placeholder="Amit Kumar" required/><span className="absolute left-3.5 top-3 text-[#a1aaa3]"><Building2 size={16}/></span></div></div>}
          <div><label className="label">{role === "tenant" && mode === "login" ? "Login ID from your landlord" : "Email address"}</label><div className="relative"><input className="field pl-10" name={role === "tenant" && mode === "login" ? "login" : "email"} type={role === "tenant" && mode === "login" ? "text" : "email"} placeholder={role === "tenant" && mode === "login" ? "e.g. neha.4f2a" : "you@example.com"} required/><span className="absolute left-3.5 top-3 text-[#a1aaa3]">{role === "tenant" && mode === "login" ? <KeyRound size={16}/> : <Mail size={16}/>}</span></div></div>
          <div><label className="label">Password</label><div className="relative"><input className="field pl-10 pr-11" name="password" type={showPassword ? "text" : "password"} placeholder="Enter your password" minLength={8} required/><span className="absolute left-3.5 top-3 text-[#a1aaa3]"><LockKeyhole size={16}/></span><button type="button" className="absolute right-3.5 top-3 text-[#9ca69e]" onClick={()=>setShowPassword(!showPassword)}>{showPassword?<EyeOff size={16}/>:<Eye size={16}/>}</button></div></div>
          {message && <div className={`rounded-xl px-3.5 py-3 text-sm ${message.includes("Confirmation email requested") ? "bg-[#eff6eb] text-[#35633f]" : "bg-[#fff0ee] text-[#a54a3c]"}`}>{message}</div>}
          <button disabled={busy} className="btn-primary mt-2 w-full py-3.5 disabled:opacity-60">{busy ? "Please wait…" : mode === "signup" ? "Create landlord account" : "Sign in"}<ArrowRight size={16}/></button>
        </form>
        {role === "landlord" && <>
          <div className="my-5 flex items-center gap-3 text-[10px] font-semibold uppercase tracking-[.12em] text-[#a0aaa3]"><span className="h-px flex-1 bg-[#e5e9e2]"/>or continue with<span className="h-px flex-1 bg-[#e5e9e2]"/></div>
          <button type="button" disabled={busy} onClick={()=>void signInWithGoogle()} className="flex w-full items-center justify-center gap-3 rounded-xl border border-[#e1e7e0] bg-white py-3 text-sm font-semibold text-[#34433a] transition hover:bg-[#f9faf8] disabled:opacity-60"><span className="font-bold text-base">G</span>Continue with Google</button>
          {mode === "signup" && <p className="mt-2 text-center text-[11px] text-[#89938c]">Google will confirm your email when you sign in.</p>}
        </>}
        <div className="mt-7 text-center text-sm text-[#79837e]">{mode === "signup" ? "Already have an account?" : role === "landlord" ? "New to Kiraya?" : "Access is provided by your landlord."} {role === "landlord" && <button className="font-bold text-[#1d684d] hover:underline" onClick={()=>{setMode(mode === "signup" ? "login" : "signup");setMessage("");}}>{mode === "signup" ? "Sign in" : "Create an account"}</button>}</div>
        <p className="mt-14 text-center text-[11px] leading-5 text-[#9ca49e]">Your rental information stays private and accessible only to the people you authorize.</p>
      </div>
    </section>
  </main>;
}
