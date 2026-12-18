import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import Dashboard from "@/components/dashboard";

export default async function DashboardPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("profiles").select("role,display_name").eq("id", user.id).maybeSingle();
  if (profile?.role === "tenant") redirect("/portal");
  return <Dashboard displayName={profile?.display_name || user.email?.split("@")[0] || "Landlord"} email={user.email || ""}/>;
}
