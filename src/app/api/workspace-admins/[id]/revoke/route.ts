import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const { data: ownerId } = await supabase.rpc("current_owner_id");
  if (ownerId !== user.id) return NextResponse.json({ error: "Only the workspace owner can revoke admin access." }, { status: 403 });
  const { id } = await context.params;
  const admin = createAdminClient();
  const { data: membership } = await admin.from("workspace_admins").select("id").eq("id", id).eq("owner_id", user.id).maybeSingle();
  if (!membership) return NextResponse.json({ error: "Admin invitation not found." }, { status: 404 });
  const { error } = await admin.from("workspace_admins").update({ status: "revoked", revoked_at: new Date().toISOString() }).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ success: true });
}
