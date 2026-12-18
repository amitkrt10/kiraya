import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { acceptWorkspaceAdminInvite } from "@/lib/workspace-admin";

export async function POST() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  try {
    const result = await acceptWorkspaceAdminInvite(user.id, user.email);
    if (result.reason === "tenant_account") return NextResponse.json({ error: "Tenant accounts cannot accept a landlord admin invitation." }, { status: 403 });
    if (result.reason === "multiple_invitations") return NextResponse.json({ error: "Ask the workspace owner to resolve duplicate invitations." }, { status: 409 });
    if (result.reason === "already_admin") return NextResponse.json({ error: "This account already has admin access to another workspace." }, { status: 409 });
    return NextResponse.json({ accepted: result.accepted });
  } catch {
    return NextResponse.json({ error: "Could not activate the admin invitation." }, { status: 500 });
  }
}
