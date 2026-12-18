import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const { id } = await context.params;
  const admin = createAdminClient();
  const { data: link } = await admin.from("tenant_access").select("id,user_id,owner_id").eq("id", id).eq("owner_id", user.id).maybeSingle();
  if (!link) return NextResponse.json({ error: "Access record not found" }, { status: 404 });
  const { error } = await admin.from("tenant_access").update({ active: false, revoked_at: new Date().toISOString() }).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  await admin.auth.admin.updateUserById(link.user_id, { ban_duration: "876000h" });
  return NextResponse.json({ success: true });
}
