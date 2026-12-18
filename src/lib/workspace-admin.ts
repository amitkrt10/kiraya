import { createAdminClient } from "@/lib/supabase/admin";

export async function acceptWorkspaceAdminInvite(userId: string, email: string) {
  const admin = createAdminClient();
  const normalizedEmail = email.trim().toLowerCase();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", userId).maybeSingle();
  if (profile?.role === "tenant") return { accepted: false, reason: "tenant_account" as const };

  const { data: invitations, error } = await admin.from("workspace_admins")
    .select("id,owner_id")
    .eq("email", normalizedEmail)
    .eq("status", "pending");
  if (error) throw error;
  if (!invitations?.length) return { accepted: false };
  if (invitations.length > 1) return { accepted: false, reason: "multiple_invitations" as const };

  const invitation = invitations[0];
  const { data: existing } = await admin.from("workspace_admins")
    .select("id,owner_id")
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();
  if (existing && existing.owner_id !== invitation.owner_id) {
    return { accepted: false, reason: "already_admin" as const };
  }

  const { error: membershipError } = await admin.from("workspace_admins")
    .update({ user_id: userId, status: "active", accepted_at: new Date().toISOString(), revoked_at: null })
    .eq("id", invitation.id)
    .eq("status", "pending");
  if (membershipError) throw membershipError;
  const { error: profileError } = await admin.from("profiles").update({ role: "landlord" }).eq("id", userId);
  if (profileError) throw profileError;
  return { accepted: true, ownerId: invitation.owner_id };
}
