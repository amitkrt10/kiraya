import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import TenantPortal from "@/components/tenant-portal";

export default async function PortalPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("profiles").select("role,display_name").eq("id", user.id).maybeSingle();
  if (profile?.role !== "tenant") redirect("/dashboard");
  return <TenantPortal displayName={profile?.display_name || "Tenant"}/>;
}
