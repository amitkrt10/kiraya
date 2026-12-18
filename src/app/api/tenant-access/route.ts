import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "landlord") return NextResponse.json({ error: "Landlord access required" }, { status: 403 });

  const body = await request.json().catch(() => null);
  const tenantId = String(body?.tenantId || "");
  const loginId = String(body?.loginId || "").trim().toLowerCase();
  const password = String(body?.password || "");
  if (!tenantId || !/^[a-z0-9][a-z0-9._-]{2,30}$/.test(loginId) || password.length < 10) {
    return NextResponse.json({ error: "Use a 3–31 character login ID and a password with at least 10 characters." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: tenant } = await supabase.from("tenants").select("id,owner_id").eq("id", tenantId).maybeSingle();
  if (!tenant) return NextResponse.json({ error: "Tenant not found" }, { status: 404 });
  const { data: prior } = await admin.from("tenant_access").select("id,user_id,active").eq("tenant_id", tenantId).maybeSingle();
  if (prior?.active) return NextResponse.json({ error: "This tenant already has active portal access." }, { status: 409 });

  if (prior) {
    const { error: userError } = await admin.auth.admin.updateUserById(prior.user_id, {
      email: `${loginId}@tenant.kiraya.app`, password, email_confirm: true, ban_duration: "none",
    });
    if (userError) return NextResponse.json({ error: userError.message }, { status: 400 });
    const { error: accessError } = await admin.from("tenant_access").update({ login_id: loginId, active: true, revoked_at: null }).eq("id", prior.id);
    if (accessError) return NextResponse.json({ error: accessError.message }, { status: 400 });
    return NextResponse.json({ loginId });
  }

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: `${loginId}@tenant.kiraya.app`, password, email_confirm: true,
    user_metadata: { display_name: "Kiraya tenant" },
  });
  if (createError || !created.user) return NextResponse.json({ error: createError?.message || "Could not create tenant account" }, { status: 400 });

  const { error: profileError } = await admin.from("profiles").update({ role: "tenant" }).eq("id", created.user.id);
  const { error: accessError } = await admin.from("tenant_access").insert({ user_id: created.user.id, owner_id: tenant.owner_id, tenant_id: tenantId, login_id: loginId });
  if (profileError || accessError) {
    await admin.auth.admin.deleteUser(created.user.id);
    return NextResponse.json({ error: accessError?.message || profileError?.message || "Could not link tenant account" }, { status: 400 });
  }
  return NextResponse.json({ loginId });
}
