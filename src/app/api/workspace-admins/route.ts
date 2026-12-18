import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "landlord") return NextResponse.json({ error: "Landlord access required" }, { status: 403 });
  const { data: ownerId, error: ownerError } = await supabase.rpc("current_owner_id");
  if (ownerError || ownerId !== user.id) return NextResponse.json({ error: "Only the workspace owner can invite admins." }, { status: 403 });

  const body = await request.json().catch(() => null);
  const email = String(body?.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email === user.email?.toLowerCase() || email.endsWith("@tenant.kiraya.app")) {
    return NextResponse.json({ error: "Enter another person's valid email address." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: existing } = await admin.from("workspace_admins").select("id,status").eq("owner_id", user.id).eq("email", email).maybeSingle();
  if (existing?.status === "active") return NextResponse.json({ error: "This person already has admin access." }, { status: 409 });
  if (existing?.status === "pending") return NextResponse.json({ error: "An invitation for this email is already pending." }, { status: 409 });
  const { error } = existing
    ? await admin.from("workspace_admins").update({ user_id: null, status: "pending", invited_at: new Date().toISOString(), accepted_at: null, revoked_at: null }).eq("id", existing.id)
    : await admin.from("workspace_admins").insert({ owner_id: user.id, email, status: "pending" });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ success: true, email, loginUrl: new URL("/login", request.url).toString() });
}
