"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, ArrowUpRight, BarChart3, Building2, CalendarDays, Check, CircleHelp, CreditCard, DoorOpen, FileText, Home, KeyRound, LogOut, Menu, Pencil, Plus, Search, Settings2, ShieldCheck, Sparkles, StickyNote, Trash2, Users, X, Zap } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { KirayaLogo } from "@/components/kiraya-logo";
import { Reports } from "@/components/reports";
import { MonthlyBilling } from "@/components/monthly-billing";
import { DueBreakdown, dueBalance, dueMoney } from "@/components/due-breakdown";
import { ExitCalculator, SettlementBreakdown } from "@/components/exit-calculator";
import { money, shortDate } from "@/lib/money";

type Tab = "overview" | "properties" | "tenants" | "leases" | "payments" | "reports" | "meters" | "exits" | "notes" | "team";
type Row = Record<string, any>;
const UNIT_TYPES = ["1BHK", "2BHK", "3BHK", "Office", "Warehouse", "Godown", "Other"];
const tabs: { id: Tab; label: string; icon: typeof Home }[] = [
  { id:"overview",label:"Overview",icon:Home }, { id:"properties",label:"Properties",icon:Building2 },
  { id:"tenants",label:"Tenants",icon:Users }, { id:"leases",label:"Leases & rent",icon:FileText },
  { id:"meters",label:"Meters & billing",icon:Zap }, { id:"payments",label:"Payments",icon:CreditCard },
  { id:"reports",label:"Reports",icon:BarChart3 },
  { id:"exits",label:"Move-outs",icon:LogOut }, { id:"notes",label:"Notes",icon:StickyNote },
  { id:"team",label:"Admin access",icon:Users },
];

export default function Dashboard({ displayName, email }: { displayName: string; email: string }) {
  const supabase = useMemo(() => createClient(), []);
  const [tab, setTab] = useState<Tab>("overview");
  const [leaseView,setLeaseView]=useState<"leases"|"deposits">("leases");
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [rows, setRows] = useState<Record<string, Row[]>>({});
  const [modal, setModal] = useState<DashboardModal|null>(null);
  const [target, setTarget] = useState<Row|null>(null);
  const [viewSettlement, setViewSettlement] = useState<{record:Row;label:string}|null>(null);
  const [toast, setToast] = useState("");
  const [search, setSearch] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [credentials, setCredentials] = useState<{loginId:string;password:string}|null>(null);
  const [accessLinks, setAccessLinks] = useState<Row[]>([]);
  const [ownerId, setOwnerId] = useState("");
  const [userId, setUserId] = useState("");

  const refresh = useCallback(async () => {
    setBusy(true);
    const names = ["properties","units","tenants","leases","rent_charges","payments","meter_readings","deposit_transactions","tenant_access","tenant_exits","notes","workspace_admins"];
    async function loadHistoryTable(name:string) {
      const data:Row[]=[];
      for(let offset=0;;offset+=500){
        const page=await supabase.from(name).select("*").order("id").range(offset,offset+499);
        if(page.error||!page.data)break;
        data.push(...page.data);
        if(page.data.length<500)break;
      }
      return {data};
    }
    const [results, authResult, ownerResult] = await Promise.all([
      Promise.all(names.map((name) => ["properties","units","tenants","leases","rent_charges","payments","meter_readings","deposit_transactions","tenant_exits"].includes(name) ? loadHistoryTable(name) : supabase.from(name).select("*").limit(500))),
      supabase.auth.getUser(),
      supabase.rpc("current_owner_id"),
    ]);
    const next: Record<string,Row[]> = {};
    results.forEach((r,i) => { next[names[i]] = r.data || []; });
    setUserId(authResult.data.user?.id || ""); setOwnerId(ownerResult.data || "");
    setRows(next); setAccessLinks(next.tenant_access || []); setBusy(false);
  }, [supabase]);
  useEffect(() => { void refresh(); }, [refresh]);

  const props = rows.properties || [], units = rows.units || [], tenants = rows.tenants || [], leases = rows.leases || [];
  const charges = rows.rent_charges || [], payments = rows.payments || [];
  const activeLeases = leases.filter(l=>l.status === "active");
  const greeting = new Intl.DateTimeFormat("en-IN",{weekday:"long",month:"long",day:"numeric"}).format(new Date());

  function say(text:string) { setToast(text); window.setTimeout(()=>setToast(""),3500); }
  async function signOut() { await supabase.auth.signOut(); window.location.assign("/login"); }
  function openModal(name: typeof modal, row:Row|null=null) { setTarget(row); setCredentials(null); setModal(name); }

  async function save(formData:FormData) {
    setSaving(true);
    try {
      const get=(key:string)=>String(formData.get(key)||"").trim();
      const { data:{user} } = await supabase.auth.getUser();
      if (!user) throw new Error("Please sign in again.");
      const {data:workspaceOwnerId,error:ownerError}=await supabase.rpc("current_owner_id");
      if(ownerError||!workspaceOwnerId)throw new Error("Could not load your workspace.");
      if (modal === "property") {
        const { data:p,error }=await supabase.from("properties").insert({owner_id:workspaceOwnerId,name:get("name"),address:get("address"),city:get("city"),property_type:get("property_type")}).select().single();
        if(error)throw error;
        const unitType=get("unit_type")||"1BHK";
        const { error:unitError }=await supabase.from("units").insert({owner_id:workspaceOwnerId,property_id:p.id,label:get("unit"),unit_type:unitType,bedrooms:bedroomsFor(unitType),electricity_rate:Number(get("electricity_rate")||0),monthly_maintenance:Number(get("monthly_maintenance")||0)});
        if(unitError)throw unitError;
        say("Property added to your portfolio.");
      } else if (modal === "property-edit") {
        const {error}=await supabase.from("properties").update({name:get("name"),address:get("address"),city:get("city")||null,property_type:get("property_type")}).eq("id",target?.id);
        if(error)throw error; say("Property updated.");
      } else if (modal === "unit-add") {
        const unitType=get("unit_type")||"Other";
        const {error}=await supabase.from("units").insert({owner_id:workspaceOwnerId,property_id:target?.id,label:get("label"),unit_type:unitType,bedrooms:bedroomsFor(unitType),electricity_rate:Number(get("electricity_rate")||0),monthly_maintenance:Number(get("monthly_maintenance")||0),status:get("status")||"vacant"});
        if(error)throw error; say("Unit added.");
      } else if (modal === "unit-edit") {
        const activeLease=leases.some(l=>l.unit_id===target?.id&&l.status==="active");
        const unitType=get("unit_type")||"Other";
        const updates:Row={label:get("label"),unit_type:unitType,bedrooms:bedroomsFor(unitType),electricity_rate:Number(get("electricity_rate")||0),monthly_maintenance:Number(get("monthly_maintenance")||0)};
        if(!activeLease)updates.status=get("status");
        const {error}=await supabase.from("units").update(updates).eq("id",target?.id);
        if(error)throw error; say("Unit updated.");
      } else if (modal === "tenant") {
        const {data:tenant,error}=await supabase.from("tenants").insert({owner_id:workspaceOwnerId,name:get("name"),email:get("email")||null,phone:get("phone")||null,notes:get("notes")||null}).select().single(); if(error)throw error;
        if(get("unit_id")){const handover=await supabase.rpc("start_lease_with_deposit",{p_unit_id:get("unit_id"),p_tenant_id:tenant.id,p_start_date:get("start_date"),p_end_date:get("end_date")||null,p_monthly_rent:Number(get("monthly_rent")),p_deposit_amount:Number(get("deposit_amount")),p_initial_received:Number(get("initial_received")),p_move_in_reading:Number(get("move_in_reading"))});if(handover.error){setModal(null);await refresh();throw new Error("Tenant saved, but handover could not be recorded. Create the lease from Leases & rent.");}say("Tenant and handover recorded.");}else say("Tenant added.");
      } else if (modal === "tenant-edit") {
        const {error}=await supabase.from("tenants").update({name:get("name"),email:get("email")||null,phone:get("phone")||null,notes:get("notes")||null}).eq("id",target?.id).eq("owner_id",workspaceOwnerId);
        if(error)throw error; say("Tenant updated.");
      } else if (modal === "lease-edit") {
        const {error}=await supabase.rpc("update_lease_with_deposit",{p_lease_id:target?.id,p_start_date:get("start_date"),p_end_date:get("end_date")||null,p_monthly_rent:Number(get("monthly_rent")),p_deposit_amount:Number(get("deposit_amount")),p_notes:get("notes")||null});
        if(error)throw error; say("Lease terms updated. Existing bills remain unchanged.");
      } else if (modal === "lease") {
        const {data:leaseId,error}=await supabase.rpc("start_lease_with_deposit",{p_unit_id:get("unit_id"),p_tenant_id:get("tenant_id"),p_start_date:get("start_date"),p_end_date:get("end_date")||null,p_monthly_rent:Number(get("monthly_rent")),p_deposit_amount:Number(get("deposit_amount")),p_initial_received:Number(get("initial_received")),p_move_in_reading:Number(get("move_in_reading"))});
        if(error)throw error; if(!leaseId)throw new Error("Lease could not be started.");
        say("Handover recorded with the agreed deposit and starting meter reading.");
      } else if (modal === "charge") {
        const l=leases.find(v=>v.id===get("lease_id")); if(!l)throw new Error("Choose a lease.");
        const period=get("period_start"); const date=new Date(`${period}T00:00:00`); const end=new Date(date.getFullYear(),date.getMonth()+1,0).toISOString().slice(0,10);
        const {error}=await supabase.from("rent_charges").insert({owner_id:workspaceOwnerId,lease_id:l.id,tenant_id:l.tenant_id,label:get("label")||"Rent",period_start:`${period}-01`,period_end:end,due_date:get("due_date"),amount:Number(get("amount"))}); if(error)throw error; say("Charge added to the rent ledger.");
      } else if (modal === "moveout-payment") {
        const {error}=await supabase.rpc("record_moveout_payment",{p_lease_id:get("lease_id"),p_amount:Number(get("amount")),p_date:get("paid_on"),p_method:get("method"),p_reference:get("reference")||null,p_notes:get("notes")||null});
        if(error)throw error; say("Move-out payment recorded.");
      } else if (modal === "payment") {
        const l=leases.find(v=>v.id===get("lease_id"));
        const paymentAmount=Number(get("amount"));
        const {error}=await supabase.from("payments").insert({owner_id:workspaceOwnerId,tenant_id:l?.tenant_id||get("tenant_id"),lease_id:l?.id||null,paid_on:get("paid_on"),amount:paymentAmount,method:get("method"),reference:get("reference")||null,notes:get("notes")||null}); if(error)throw error;
        if(l) {
          let remaining=paymentAmount;
          const {data:dueRows}=await supabase.from("rent_charges").select("id,amount,paid_amount").eq("lease_id",l.id).eq("status","due").order("due_date");
          for(const charge of dueRows||[]) {
            if(remaining<=0)break;
            const balance=Math.max(0,Number(charge.amount)-Number(charge.paid_amount||0));
            const allocation=Math.min(balance,remaining); const paidAmount=Number(charge.paid_amount||0)+allocation;
            await supabase.from("rent_charges").update({paid_amount:paidAmount,status:paidAmount>=Number(charge.amount)?"paid":"due"}).eq("id",charge.id);
            remaining-=allocation;
          }
        }
        say("Payment recorded.");
      } else if (modal === "meter") {
        const l=leases.find(v=>v.id===get("lease_id")); if(!l)throw new Error("Choose a lease.");
        const {error}=await supabase.from("meter_readings").insert({owner_id:workspaceOwnerId,lease_id:l.id,reading_type:get("reading_type"),reading_value:Number(get("reading_value")),reading_date:get("reading_date"),notes:get("notes")||null}); if(error)throw error; say("Meter reading saved.");
      } else if (modal === "deposit") {
        const l=leases.find(v=>v.id===get("lease_id")); if(!l)throw new Error("Choose a lease.");
        const {error}=await supabase.from("deposit_transactions").insert({owner_id:workspaceOwnerId,lease_id:l.id,tenant_id:l.tenant_id,transaction_type:get("transaction_type"),amount:Number(get("amount")),transaction_date:get("transaction_date"),notes:get("notes")||null}); if(error)throw error; say("Deposit entry recorded.");
      } else if (modal === "deposit-edit") {
        const {error}=await supabase.from("deposit_transactions").update({transaction_type:get("transaction_type"),amount:Number(get("amount")),transaction_date:get("transaction_date"),notes:get("notes")||null}).eq("id",target?.id).eq("owner_id",workspaceOwnerId);
        if(error)throw error; say("Deposit entry updated.");
      } else if (modal === "access") {
        const loginId=get("login_id"), password=get("password");
        const response=await fetch("/api/tenant-access",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({tenantId:target?.id,loginId,password})});
        const result=await response.json(); if(!response.ok)throw new Error(result.error||"Could not issue access.");
        setCredentials({loginId,password}); await refresh(); say("Tenant portal access is ready.");
      } else if (modal === "exit") {
        const {error}=await supabase.rpc("close_lease",{p_lease_id:target?.id,p_exit_date:get("exit_date"),p_notes:get("notes")||null}); if(error)throw error; say("Move-out recorded and unit marked vacant.");
      } else if (modal === "note") {
        const {error}=await supabase.from("notes").insert({owner_id:workspaceOwnerId,tenant_id:get("tenant_id")||null,property_id:get("property_id")||null,title:get("title"),body:get("body")||null}); if(error)throw error; say("Note saved.");
      } else if (modal === "admin-invite") {
        const response=await fetch("/api/workspace-admins",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:get("email")})});
        const result=await response.json(); if(!response.ok)throw new Error(result.error||"Could not create admin invitation.");
        say("Invitation created. Ask them to sign in with Google using that email.");
      }
      if(modal !== "access") { setModal(null); await refresh(); }
    } catch(e) { say(e instanceof Error ? e.message : "Could not save. Please try again."); }
    finally { setSaving(false); }
  }

  async function editSettlement(record:Row) {
    if(record.state==="closed"){
      if(!window.confirm("Reopen this lease and reverse its settlement before editing?"))return;
      const {error}=await supabase.rpc("reopen_exit_settlement",{p_id:record.id,p_delete:false});
      if(error){say(error.message);return;}
      await refresh();record={...record,state:"draft"};
    }
    setViewSettlement(null);openModal("exit",record);
  }
  async function deleteSettlement(record:Row) {
    if(record.state==="closed"){
      if(!window.confirm("Delete this settlement and reverse its charges and deposit adjustments? The lease will reopen."))return;
      const {error}=await supabase.rpc("reopen_exit_settlement",{p_id:record.id,p_delete:true});
      if(error){say(error.message);return;}
      setViewSettlement(null);await refresh();say("Settlement deleted and lease reopened.");return;
    }
    if(!window.confirm("Delete this draft settlement?"))return;
    const {data,error}=await supabase.from("tenant_exits").delete().eq("id",record.id).eq("state","draft").select("id");
    if(error||!data?.length){say(error?.message||"Draft could not be deleted.");return;}
    setViewSettlement(null);await refresh();say("Draft settlement deleted.");
  }
  async function closeSettlement(record:Row) {
    if(!window.confirm("Close this lease and apply the settlement to its balances?"))return;
    const {data,error}=await supabase.rpc("close_saved_exit_settlement",{p_id:record.id});
    if(error){say(error.message);return;}
    setViewSettlement(null);await refresh();say("Lease closed and settlement applied.");
  }
  async function completeRefund(record:Row) {
    if(!window.confirm("Confirm the refund has been paid and mark the settlement complete?"))return;
    const {error}=await supabase.rpc("complete_exit_refund",{p_id:record.id});
    if(error){say(error.message);return;}
    setViewSettlement(null);await refresh();say("Refund recorded and settlement completed.");
  }
  async function revoke(access:Row) {
    const response=await fetch(`/api/tenant-access/${access.id}/revoke`,{method:"POST"}); const result=await response.json();
    if(!response.ok) { say(result.error||"Could not revoke access."); return; }
    say("Tenant portal access revoked."); await refresh();
  }

  async function revokeAdmin(member:Row) {
    const response=await fetch(`/api/workspace-admins/${member.id}/revoke`,{method:"POST"}); const result=await response.json();
    if(!response.ok) { say(result.error||"Could not revoke admin access."); return; }
    say("Admin access revoked."); await refresh();
  }

  async function deleteProperty(property:Row) {
    const propertyUnits=units.filter(u=>u.property_id===property.id);
    if(leases.some(l=>l.property_id===property.id)) { say("This property has lease history. It cannot be deleted so rental records stay intact."); return; }
    if(!window.confirm(`Delete “${property.name}” and its ${propertyUnits.length} unit${propertyUnits.length===1?"":"s"}? This cannot be undone.`)) return;
    const {error}=await supabase.from("properties").delete().eq("id",property.id);
    if(error) { say(error.message); return; }
    say("Property deleted."); await refresh();
  }

  async function deleteUnit(unit:Row) {
    if(leases.some(l=>l.unit_id===unit.id)) { say("This unit has lease history. It cannot be deleted so rental records stay intact."); return; }
    if(!window.confirm(`Delete unit “${unit.label}”? This cannot be undone.`)) return;
    const {error}=await supabase.from("units").delete().eq("id",unit.id);
    if(error) { say(error.message); return; }
    say("Unit deleted."); await refresh();
  }

  const title=tabs.find(t=>t.id===tab)?.label || "Overview";
  const filtered=(list:Row[], keys:string[])=>list.filter(row=>keys.some(key=>String(row[key]||"").toLowerCase().includes(search.toLowerCase())));
  return <div className="min-h-screen bg-[#f5f6f2]">
    <aside className={`fixed inset-y-0 left-0 z-30 flex w-[248px] flex-col bg-[#fff] px-4 pb-4 pt-5 shadow-[1px_0_0_#e8ebe5] transition-transform md:translate-x-0 ${menuOpen?"translate-x-0":"-translate-x-full"}`}>
      <div className="flex items-center justify-between px-2"><KirayaLogo className="text-[#176449]"/><button className="md:hidden" onClick={()=>setMenuOpen(false)}><X size={18}/></button></div>
      <div className="mt-9 px-3 text-[10px] font-bold uppercase tracking-[.16em] text-[#a0aaa3]">Workspace</div>
      <nav className="mt-2 space-y-1">{tabs.filter(t=>t.id!=="team"||ownerId===userId).map(({id,label,icon:Icon})=><button key={id} onClick={()=>{setTab(id);setSearch("");setMenuOpen(false);}} className={`flex w-full items-center gap-3 rounded-[11px] px-3 py-[10px] text-left text-[13px] font-medium transition ${tab===id?"bg-[#eaf2ec] text-[#1d684d]":"text-[#66736b] hover:bg-[#f6f7f4] hover:text-[#23352d]"}`}><Icon size={17} strokeWidth={tab===id?2.2:1.8}/>{label}</button>)}</nav>
      <div className="mt-auto rounded-2xl bg-[#f4f6f2] p-4"><div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#e7edcf] text-[#49663b]"><Sparkles size={16}/></div><div className="mt-3 text-[13px] font-bold">Your rentals, in sync</div><p className="mt-1.5 text-[11px] leading-[1.55] text-[#758078]">Share a private tenant portal for rent updates and requests.</p><button onClick={()=>setTab("tenants")} className="mt-3 flex items-center gap-1 text-[11px] font-bold text-[#1d684d]">Set up tenant access <ArrowRight size={12}/></button></div>
      <div className="mt-4 flex items-center gap-3 border-t border-[#edf0eb] px-2 pt-4"><span className="grid h-9 w-9 place-items-center rounded-full bg-[#e9eee8] text-sm font-bold text-[#315944]">{displayName.slice(0,1).toUpperCase()}</span><div className="min-w-0 flex-1"><div className="truncate text-xs font-bold">{displayName}</div><div className="truncate text-[10px] text-[#8a948d]">Landlord account</div></div><button title="Sign out" onClick={signOut} className="text-[#8e9891] hover:text-[#1d684d]"><LogOut size={16}/></button></div>
    </aside>
    {menuOpen&&<button aria-label="Close menu" onClick={()=>setMenuOpen(false)} className="fixed inset-0 z-20 bg-black/20 md:hidden"/>}
    <main className="min-h-screen md:ml-[248px]">
      <header className="sticky top-0 z-10 flex h-[69px] items-center justify-between border-b border-[#e9ece6] bg-[#f8f9f6]/95 px-5 backdrop-blur sm:px-8">
        <div className="flex items-center gap-3"><button className="text-[#68756d] md:hidden" onClick={()=>setMenuOpen(true)}><Menu size={20}/></button><div><div className="text-[11px] text-[#89938c]">Workspace <span className="mx-1.5">/</span><span className="font-semibold text-[#536159]">{title}</span></div></div></div>
        <div className="flex items-center gap-2 sm:gap-4">{tab!=="overview"&&<div className="hidden items-center gap-2 rounded-lg border border-[#e7ebe5] bg-white px-3 py-2 text-[11px] text-[#89938c] sm:flex"><CalendarDays size={14}/> {greeting}</div>}<button title="Help" className="hidden text-[#87928a] hover:text-[#325a45] sm:block"><CircleHelp size={17}/></button></div>
      </header>
      <div className="mx-auto max-w-[1440px] px-5 pb-12 pt-7 sm:px-8">
        {tab!=="overview"&&<div className="mb-7 flex flex-wrap items-end justify-between gap-4"><div><div className="text-xs font-semibold text-[#1d684d]">{greeting}</div><h1 className="mt-1 font-display text-[27px] font-extrabold tracking-[-.045em]">{title}</h1><p className="mt-1 text-[13px] text-[#89938c]">{tab==="tenants"?"Keep every tenancy and access detail in one place.":tab==="leases"?"Track active agreements and monthly rent.":tab==="team"?"Give a trusted family member admin access to this workspace.":"Manage your rental portfolio with a little more clarity."}</p></div>{tab!=="exits"&&tab!=="meters"&&tab!=="reports"&&!(tab==="leases"&&leaseView==="deposits")&&<button className="btn-primary" onClick={()=>openModal(tab==="properties"?"property":tab==="tenants"?"tenant":tab==="leases"?"lease":tab==="payments"?"payment":tab==="notes"?"note":tab==="team"?"admin-invite":null)}><Plus size={16}/> {tab==="properties"?"Add property":tab==="tenants"?"Add tenant":tab==="leases"?"New lease":tab==="payments"?"Record payment":tab==="notes"?"Add note":tab==="team"?"Invite admin":""}</button>}</div>}
        {busy&&<div className="surface mb-5 flex items-center gap-3 px-5 py-4 text-sm text-[#758078]"><span className="h-4 w-4 animate-spin rounded-full border-2 border-[#d3ddd5] border-t-[#1d684d]"/>Getting your portfolio ready…</div>}
        {tab==="overview"&&<Overview props={props} units={units} tenants={tenants} activeLeases={activeLeases} payments={payments} charges={charges} rowsForReadings={rows.meter_readings||[]} onTab={setTab} />}
        {tab==="properties"&&<Properties properties={props} units={units} leases={leases} onAdd={()=>openModal("property")} onAddUnit={(p)=>openModal("unit-add",p)} onEditProperty={(p)=>openModal("property-edit",p)} onDeleteProperty={deleteProperty} onEditUnit={(u)=>openModal("unit-edit",u)} onDeleteUnit={deleteUnit} />}
        {tab==="tenants"&&<Tenants tenants={tenants} leases={leases} units={units} properties={props} access={accessLinks} onAdd={()=>openModal("tenant")} onIssue={(tenant)=>openModal("access",tenant)} onEdit={t=>openModal("tenant-edit",t)} onRevoke={revoke} />}
        {tab==="leases"&&<div className="mb-5 flex flex-wrap gap-2">
          <button className={leaseView==="leases"?"btn-primary":"btn-light"} onClick={()=>setLeaseView("leases")}>Leases & rent</button>
          <button className={leaseView==="deposits"?"btn-primary":"btn-light"} onClick={()=>setLeaseView("deposits")}>Deposits</button>
        </div>}
        {tab==="leases"&&leaseView==="leases"&&<Leases leases={filtered(leases.filter(l=>l.status!=="ended"),["status"])} tenants={tenants} properties={props} units={units} charges={charges} onAdd={()=>openModal("lease")} onEdit={l=>openModal("lease-edit",l)} onCharge={(l)=>{setTarget(l);setModal("charge");}} />}
        {tab==="payments"&&<Payments payments={payments} tenants={tenants} leases={leases} onAdd={()=>openModal("payment")} />}
        {tab==="reports"&&<Reports leases={leases} units={units} properties={props} tenants={tenants} charges={charges} payments={payments} deposits={rows.deposit_transactions||[]} exits={rows.tenant_exits||[]} readings={rows.meter_readings||[]}/>}
        {tab==="meters"&&<MonthlyBilling readings={rows.meter_readings||[]} leases={leases} units={units} tenants={tenants} properties={props} charges={charges} ownerId={ownerId} refresh={refresh} say={say} />}
        {tab==="leases"&&leaseView==="deposits"&&<Deposits records={rows.deposit_transactions||[]} leases={leases} tenants={tenants} units={units} properties={props} onAdd={l=>openModal("deposit",l||null)} onEdit={r=>openModal("deposit-edit",r)} />}
    {tab==="exits"&&<Exits exits={rows.tenant_exits||[]} leases={leases} tenants={tenants} properties={props} units={units} charges={charges} onPayment={l=>openModal("moveout-payment",l||null)} onCalculate={()=>openModal("exit")} onEdit={e=>void editSettlement(e)} onDelete={e=>void deleteSettlement(e)} onCloseLease={e=>void closeSettlement(e)} onRefund={e=>void completeRefund(e)} onView={(l,e)=>setViewSettlement({record:e,label:[tenantName(tenants,l.tenant_id),props.find(p=>p.id===l.property_id)?.name||"Property",units.find(u=>u.id===l.unit_id)?.label||"Unit"].join(" · ")})}/>}
        {tab==="notes"&&<Notes notes={rows.notes||[]} tenants={tenants} properties={props} onAdd={()=>openModal("note")}/>}
        {tab==="team"&&ownerId===userId&&<TeamAccess admins={rows.workspace_admins||[]} onRevoke={revokeAdmin}/>}
      </div>
    </main>
    {modal&&modal!=="exit"&&<Modal title={modalTitle(modal,target)} onClose={()=>{setModal(null);setCredentials(null);}}>{credentials?<div className="space-y-4"><div className="rounded-xl bg-[#eff5eb] p-4 text-sm text-[#3d6545]">Share these details with your tenant now. The password will not be shown again.</div><Credential label="Login ID" value={credentials.loginId}/><Credential label="Temporary password" value={credentials.password}/><button className="btn-primary w-full" onClick={()=>{navigator.clipboard?.writeText(`Login ID: ${credentials.loginId}\nPassword: ${credentials.password}`);say("Credentials copied.");}}>Copy login details</button></div>:<EntryForm key={`${modal}-${target?.id||"new"}`} modal={modal} target={target} tenants={tenants} properties={props} units={units} leases={leases} charges={charges} access={accessLinks} saving={saving} onSave={save}/>}</Modal>}
    {modal==="exit"&&<ExitCalculator leases={leases} tenants={tenants} units={units} properties={props} readings={rows.meter_readings||[]} charges={charges} payments={payments} deposits={rows.deposit_transactions||[]} initialLease={target?.state==="draft"?target.lease_id:target?.id} draft={target?.state==="draft"?target:null} onClose={()=>setModal(null)} onSaved={async()=>{setModal(null);await refresh();say("Settlement saved as a draft.");}}/>}
    {viewSettlement&&<SettlementBreakdown settlement={viewSettlement.record.settlement} label={viewSettlement.label} onClose={()=>setViewSettlement(null)} actions={viewSettlement.record.state==="draft"||viewSettlement.record.rollback_data||(Number(viewSettlement.record.settlement?.refund_due)>0&&!viewSettlement.record.refund_paid_at)?<>
      {(viewSettlement.record.state==="draft"||(viewSettlement.record.rollback_data&&!viewSettlement.record.refund_paid_at))&&<>
      <button className="btn-light" onClick={()=>void editSettlement(viewSettlement.record)}>Edit</button>
      <button className="btn-light text-red-700" onClick={()=>void deleteSettlement(viewSettlement.record)}>Delete</button>
      </>}
      {viewSettlement.record.state==="draft"&&<button className="btn-primary" onClick={()=>void closeSettlement(viewSettlement.record)}>Close lease</button>}
      {viewSettlement.record.state==="closed"&&Number(viewSettlement.record.settlement?.refund_due)>0&&!viewSettlement.record.refund_paid_at&&<button className="btn-primary" onClick={()=>void completeRefund(viewSettlement.record)}>Refund Done and settle</button>}
    </>:undefined}/>}
    {toast&&<div className="fixed bottom-5 right-5 z-50 flex max-w-[380px] items-center gap-2 rounded-xl bg-[#20372d] px-4 py-3 text-sm text-white shadow-xl"><Check size={15} className="text-[#d4e88a]"/>{toast}</div>}
  </div>;
}

function Overview({props,units,tenants,activeLeases,payments,charges,rowsForReadings,onTab}:{props:Row[];units:Row[];tenants:Row[];activeLeases:Row[];payments:Row[];charges:Row[];rowsForReadings:Row[];onTab:(t:Tab)=>void}) {
  const [selectedLease,setSelectedLease]=useState("");
  const due=activeLeases.map(l=>{const items=charges.filter(c=>c.lease_id===l.id&&c.status==="due"&&dueBalance(c)>0).sort((a,b)=>String(a.due_date).localeCompare(String(b.due_date)));return {lease:l,items,total:items.reduce((sum,c)=>sum+dueBalance(c),0)};}).filter(g=>g.total>0).sort((a,b)=>String(a.items[0]?.due_date).localeCompare(String(b.items[0]?.due_date)));
  const selected=due.find(g=>g.lease.id===selectedLease);
  const now=new Date();
  const months=Array.from({length:6},(_,i)=>{
    const date=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-5+i,1));
    const key=date.toISOString().slice(0,7);
    const billed=charges.filter(c=>["due","paid"].includes(c.status)&&String(c.due_date).slice(0,7)===key).reduce((sum,c)=>sum+Number(c.amount||0),0);
    const collected=payments.filter(p=>String(p.paid_on).slice(0,7)===key).reduce((sum,p)=>sum+Number(p.amount||0),0);
    return {key,label:new Intl.DateTimeFormat("en-IN",{month:"short",year:"numeric",timeZone:"UTC"}).format(date),billed,collected,pct:billed?Math.round(collected/billed*100):null};
  });
  const outstanding=due.reduce((sum,g)=>sum+g.total,0);
  return <>
    <section className="surface p-5 sm:p-6"><div className="flex items-center justify-between gap-3"><h2 className="font-display text-[15px] font-extrabold">Current dues</h2>
      <div className="text-right"><div className="text-[11px] text-[#89938c]">Outstanding</div><div className="font-display text-lg font-extrabold text-[#a07330]">{dueMoney(outstanding)}</div></div></div>
      <div className="mt-4 divide-y divide-[#edf0eb]">{due.length?due.map(g=>{const u=units.find(x=>x.id===g.lease.unit_id),p=props.find(x=>x.id===g.lease.property_id);return <button key={g.lease.id} aria-haspopup="dialog" onClick={()=>setSelectedLease(g.lease.id)} className="flex w-full items-center gap-3 rounded-lg py-3 text-left hover:bg-[#f5f8f2]"><span className="h-2 w-2 rounded-full bg-[#dda64e]"/><span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold">{u?.label||"Unit"} · {tenantName(tenants,g.lease.tenant_id)}</span><span className="mt-1 block text-[10px] text-[#929b94]">{p?.name||"Property"} · {g.items.length} unpaid charge{g.items.length===1?"":"s"}</span></span><span className="text-xs font-bold">{dueMoney(g.total)}</span><ArrowRight size={14} className="text-[#78857c]"/></button>}):<div className="py-7 text-center text-xs text-[#8d978f]">No current dues.</div>}</div>
      <button onClick={()=>onTab("leases")} className="mt-3 flex items-center gap-1 text-xs font-bold text-[#1d684d]">See rent ledger <ArrowRight size={13}/></button>
    </section>
    {selected&&<DueBreakdown tenant={tenantName(tenants,selected.lease.tenant_id)} unit={units.find(u=>u.id===selected.lease.unit_id)?.label||"Unit"} property={props.find(p=>p.id===selected.lease.property_id)?.name||"Property"} lease={selected.lease} charges={charges.filter(c=>c.lease_id===selected.lease.id&&c.status!=="void")} readings={rowsForReadings} onClose={()=>setSelectedLease("")}/>}
    <section className="mt-5 surface p-5 sm:p-6">
      <div className="flex items-center justify-between"><div><h2 className="font-display text-[15px] font-extrabold">Rent collection</h2><p className="mt-1 text-[11px] text-[#89938c]">Last 6 months · payments received compared with total bills due each month</p></div><button onClick={()=>onTab("payments")} className="text-xs font-bold text-[#1d684d]">View ledger <ArrowRight size={13} className="ml-1 inline"/></button></div>
      <div className="mt-5 space-y-4">{[...months].reverse().map(m=><div key={m.key} className="grid gap-2 sm:grid-cols-[90px_1fr] sm:items-center sm:gap-4">
        <div className="text-xs font-semibold text-[#536159]">{m.label}</div>
        <div><div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-[11px]"><span className="text-[#718078]">{dueMoney(m.collected)} collected / {dueMoney(m.billed)} billed</span><strong className="text-[#1d684d]">{m.pct===null?"—":m.pct+"%"}</strong></div>
          <div className="h-2.5 overflow-hidden rounded-full bg-[#e8eee7]" role="img" aria-label={m.label+" collection "+(m.pct===null?"no bills due":m.pct+" percent")}><div className="h-full rounded-full bg-[#418566]" style={{width:Math.min(100,Math.max(0,m.pct??0))+"%"}}/></div>
        </div>
      </div>)}</div>
    </section>
    <section className="mt-5">
      <div className="surface p-5 sm:p-6"><div className="flex items-center justify-between"><div><h2 className="font-display text-[15px] font-extrabold">Your portfolio</h2><p className="mt-1 text-[11px] text-[#89938c]">A snapshot of the places you manage</p></div><button onClick={()=>onTab("properties")} className="text-[#1d684d]"><ArrowRight size={16}/></button></div>{props.length?<div className="mt-4 space-y-3">{props.slice(0,4).map(p=>{const pu=units.filter(u=>u.property_id===p.id);return <button onClick={()=>onTab("properties")} key={p.id} className="flex w-full items-center gap-3 rounded-xl border border-[#edf0eb] p-3 text-left hover:bg-[#fafbf8]"><span className="grid h-10 w-10 place-items-center rounded-xl bg-[#edf2e9] text-[#3a7050]"><Building2 size={18}/></span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-bold">{p.name}</span><span className="mt-1 block truncate text-[10px] text-[#929b94]">{p.city||p.address} · {pu.length} unit{pu.length===1?"":"s"}</span></span><span className="text-[10px] font-semibold text-[#7a887d]">{pu.filter(u=>u.status==="occupied").length}/{pu.length} occupied</span></button>})}</div>:<Empty label="Your portfolio has no properties yet" action="View properties" onClick={()=>onTab("properties")}/>}</div>
    </section>
  </>;
}

function Properties({properties,units,leases,onAdd,onAddUnit,onEditProperty,onDeleteProperty,onEditUnit,onDeleteUnit}:{properties:Row[];units:Row[];leases:Row[];onAdd:()=>void;onAddUnit:(p:Row)=>void;onEditProperty:(p:Row)=>void;onDeleteProperty:(p:Row)=>void;onEditUnit:(u:Row)=>void;onDeleteUnit:(u:Row)=>void}) {
  return <div className="grid gap-4 lg:grid-cols-2">{properties.map(p=>{
    const list=units.filter(u=>u.property_id===p.id).sort((a,b)=>String(a.label).localeCompare(String(b.label),"en",{numeric:true,sensitivity:"base"})), hasHistory=leases.some(l=>l.property_id===p.id);
    return <article key={p.id} className="surface p-5">
      <div className="flex items-start gap-4"><span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#edf3eb] text-[#35734f]"><Building2 size={22}/></span><div className="min-w-0 flex-1"><div className="font-display text-base font-extrabold">{p.name}</div><div className="mt-1 text-xs text-[#859087]">{p.address}{p.city?`, ${p.city}`:""}</div></div><span className="rounded-full bg-[#f2f5ef] px-2.5 py-1 text-[10px] font-semibold text-[#6e7c70]">{p.property_type}</span></div>
      <div className="mt-5 grid grid-cols-3 divide-x divide-[#edf0eb] border-t border-[#edf0eb] pt-4"><Metric label="Units" value={list.length}/><Metric label="Occupied" value={list.filter(u=>u.status==="occupied").length}/><Metric label="Monthly rent" value={money(leases.filter(l=>l.property_id===p.id&&l.status==="active").reduce((s,l)=>s+Number(l.monthly_rent),0))}/></div>
      <div className="mt-4 flex flex-wrap gap-2">{list.map(u=>{const unitHasHistory=leases.some(l=>l.unit_id===u.id);return <div key={u.id} className="flex items-center gap-2 rounded-lg border border-[#e9ede7] px-2.5 py-1.5 text-[11px] text-[#5f6d64]"><span>{u.label} · {u.unit_type||"Unit"}</span><span className={`inline-block h-1.5 w-1.5 rounded-full ${u.status==="occupied"?"bg-[#4e9568]":u.status==="maintenance"?"bg-[#bd944c]":"bg-[#c4ccc4]"}`}/><button title="Edit unit" onClick={()=>onEditUnit(u)} className="ml-1 text-[#738176] hover:text-[#1d684d]"><Pencil size={12}/></button><button title={unitHasHistory?"Units with lease history cannot be deleted":"Delete unit"} disabled={unitHasHistory} onClick={()=>onDeleteUnit(u)} className="text-[#a45f53] hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-30"><Trash2 size={12}/></button></div>})}
        <button onClick={()=>onAddUnit(p)} className="inline-flex items-center gap-1 rounded-lg border border-dashed border-[#cad8cb] px-2.5 py-1.5 text-[11px] font-semibold text-[#286848] hover:bg-[#f4f8f3]"><Plus size={13}/>Add unit</button>
      </div>
      <div className="mt-5 flex justify-end gap-2 border-t border-[#edf0eb] pt-4"><button onClick={()=>onEditProperty(p)} className="btn-light"><Pencil size={13}/> Edit property</button><button title={hasHistory?"Properties with lease history cannot be deleted":"Delete property"} disabled={hasHistory} onClick={()=>onDeleteProperty(p)} className="btn-light text-[#a45f53] disabled:cursor-not-allowed disabled:opacity-40"><Trash2 size={13}/> Delete</button></div>
      {hasHistory&&<p className="mt-2 text-right text-[10px] text-[#929b94]">Delete is disabled because this property has lease history.</p>}
    </article>;
  })}{properties.length===0&&<Empty label="Your portfolio starts with a property" action="Add property" onClick={onAdd}/>}</div>;
}

function Tenants(props:React.ComponentProps<typeof ActiveTenants> & {units:Row[];properties:Row[]}) {
  const {tenants,leases,units,properties,onEdit}=props;
  const activeLeases=(id:string)=>leases.filter(l=>l.tenant_id===id&&l.status==="active");
  const endedLeases=(id:string)=>leases.filter(l=>l.tenant_id===id&&l.status==="ended")
    .sort((a,b)=>String(b.end_date||"").localeCompare(String(a.end_date||"")));
  const byName=(a:Row,b:Row)=>String(a.name||"").localeCompare(String(b.name||""),"en",{sensitivity:"base"});
  const inactive=tenants.filter(t=>endedLeases(t.id).length&&!activeLeases(t.id).length).sort(byName);
  const inactiveIds=new Set(inactive.map(t=>t.id));
  const active=tenants.filter(t=>!inactiveIds.has(t.id)).sort(byName);
  return <div className="space-y-5">
    <ActiveTenants {...props} tenants={active}/>
    <section className="surface overflow-hidden"><h2 className="px-5 py-4 font-display text-base font-extrabold">Inactive tenants</h2>
      {inactive.length?<div className="overflow-x-auto"><table className="w-full min-w-[650px] text-left">
        <thead className="border-y border-[#eff1ed] bg-[#fafbf9] text-[10px] font-semibold uppercase tracking-wide text-[#99a29b]"><tr><th className="px-6 py-3">Tenant</th><th className="px-4 py-3">Contact</th><th className="px-4 py-3">Previously occupied units</th><th className="px-4 py-3">Last move-out</th><th className="px-6 py-3 text-right">Action</th></tr></thead>
        <tbody>{inactive.map(t=>{
          const history=endedLeases(t.id);
          const occupied=Array.from(new Set(history.map(l=>l.unit_id).filter(Boolean))).map(id=>{
            const unit=units.find(u=>u.id===id);
            const lease=history.find(l=>l.unit_id===id);
            const property=properties.find(p=>p.id===lease?.property_id);
            return {id,label:[property?.name,unit?.label||"Unit"].filter(Boolean).join(" / ")};
          });
          return <tr key={t.id} className="border-b border-[#f1f2ef] last:border-0">
            <td className="px-6 py-4 text-xs font-bold">{t.name}</td>
            <td className="px-4 py-4 text-xs text-[#78857c]">{t.email||t.phone||"—"}</td>
            <td className="px-4 py-4 text-xs text-[#78857c]">{occupied.length?<ul className="space-y-1">{occupied.map(u=><li key={u.id}>{u.label}</li>)}</ul>:"—"}</td>
            <td className="px-4 py-4 text-xs text-[#78857c]">{history[0]?.end_date?shortDate(history[0].end_date):"—"}</td>
            <td className="px-6 py-4 text-right"><button className="btn-light text-xs" onClick={()=>onEdit(t)}><Pencil size={13}/> Edit</button></td>
          </tr>
        })}</tbody>
      </table></div>:<p className="px-6 pb-5 text-xs text-[#89938c]">No inactive tenants.</p>}
    </section>
  </div>;
}
function ActiveTenants({tenants,leases,units,properties,access,onAdd,onIssue,onEdit,onRevoke}:{tenants:Row[];leases:Row[];units:Row[];properties:Row[];access:Row[];onAdd:()=>void;onIssue:(t:Row)=>void;onEdit:(t:Row)=>void;onRevoke:(a:Row)=>void}) {return <div className="surface overflow-hidden"><h2 className="px-5 py-4 font-display text-base font-extrabold">Active tenants</h2><div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left"><thead className="border-y border-[#eff1ed] bg-[#fafbf9] text-[10px] font-semibold uppercase tracking-[.08em] text-[#99a29b]"><tr><th className="px-6 py-3">Tenant</th><th className="px-4 py-3">Contact</th><th className="px-4 py-3">Current units</th><th className="px-4 py-3">Move-in date</th><th className="px-4 py-3">Current rent</th><th className="px-4 py-3">Portal access</th><th className="px-6 py-3 text-right">Action</th></tr></thead><tbody>{tenants.map(t=>{const ls=leases.filter(v=>v.tenant_id===t.id&&v.status==="active");const l=ls[0];const dates=Array.from(new Set(ls.map(x=>String(x.start_date||"")).filter(Boolean))).sort().reverse();const a=access.find(x=>x.tenant_id===t.id);return <tr key={t.id} className="border-b border-[#f1f2ef] last:border-0"><td className="px-6 py-4"><div className="flex items-center gap-3"><span className="grid h-9 w-9 place-items-center rounded-full bg-[#edf2e9] text-xs font-bold text-[#476548]">{t.name.slice(0,1).toUpperCase()}</span><div><div className="text-xs font-bold">{t.name}</div><div className="mt-1 text-[10px] text-[#98a199]">{l?"Active tenant":"No active lease"}</div></div></div></td><td className="px-4 py-4 text-xs text-[#78857c]">{t.email||t.phone||"—"}</td><td className="px-4 py-4 text-xs text-[#78857c]">{ls.length?<ul className="space-y-1">{ls.map(lease=>{const unit=units.find(u=>u.id===lease.unit_id);const property=properties.find(p=>p.id===lease.property_id);return <li key={lease.id}>{[property?.name,unit?.label||"Unit"].filter(Boolean).join(" / ")}</li>})}</ul>:"—"}</td><td className="px-4 py-4 text-xs text-[#78857c]">{dates.length?dates.map(d=><div key={d}>{shortDate(d)}</div>):"—"}</td><td className="px-4 py-4 text-xs font-semibold">{l?money(ls.reduce((sum,x)=>sum+Number(x.monthly_rent||0),0)):"—"}</td><td className="px-4 py-4">{a?.active?<span className="inline-flex items-center gap-1.5 rounded-full bg-[#eaf4ec] px-2.5 py-1 text-[10px] font-semibold text-[#36764e]"><span className="h-1.5 w-1.5 rounded-full bg-[#4b9b64]"/>Active · {a.login_id}</span>:a?<span className="rounded-full bg-[#f7ece9] px-2.5 py-1 text-[10px] font-semibold text-[#a25d50]">Revoked</span>:<span className="rounded-full bg-[#f2f4f1] px-2.5 py-1 text-[10px] text-[#89938c]">Not set up</span>}</td><td className="px-6 py-4 text-right"><div className="flex items-center justify-end gap-3"><button onClick={()=>onEdit(t)} className="btn-light text-xs"><Pencil size={13}/> Edit</button>{a?.active?<button onClick={()=>onRevoke(a)} className="text-[11px] font-bold text-[#a25d50] hover:underline">Revoke access</button>:<button onClick={()=>onIssue(t)} className="inline-flex items-center gap-1.5 rounded-lg border border-[#dfe9df] px-2.5 py-1.5 text-[11px] font-bold text-[#276646] hover:bg-[#eff5ed]"><KeyRound size={12}/>{a?"Access revoked":"Issue login"}</button>}</div></td></tr>})}</tbody></table></div>{tenants.length===0&&<Empty label="Add your first tenant to get started" action="Add tenant" onClick={onAdd}/>}</div>; }

function groupByProperty<T>(items:T[],properties:Row[],getPropertyId:(item:T)=>unknown) {
  const groups=new Map<string,{id:string;name:string;items:T[]}>();
  for(const item of items){
    const id=String(getPropertyId(item)||"");
    const group=groups.get(id)||{id,name:String(properties.find(p=>p.id===id)?.name||"Property"),items:[] as T[]};
    group.items.push(item);groups.set(id,group);
  }
  return [...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,"en",{numeric:true,sensitivity:"base"}));
}

function Leases({leases,tenants,properties,units,charges,onAdd,onEdit,onCharge}:{leases:Row[];tenants:Row[];properties:Row[];units:Row[];charges:Row[];onAdd:()=>void;onEdit:(l:Row)=>void;onCharge:(l:Row)=>void}) {return <div className="space-y-3">
    <div className="surface flex items-center justify-between p-5">
      <div><div className="text-xs text-[#89938c]">Total rent</div>
        <div className="mt-1 font-display text-2xl font-extrabold">{money(leases.filter(l=>l.status==="active").reduce((sum,l)=>sum+Number(l.monthly_rent||0),0))}</div>
        <div className="mt-1 text-[10px] text-[#89938c]">Monthly rent across active leases</div></div>
      <FileText className="text-[#538168]"/>
    </div>
    {groupByProperty(leases,properties,l=>l.property_id).map(group=><section key={group.id} className="space-y-3">
      <h2 className="px-1 pt-2 font-display text-base font-extrabold">{group.name}</h2>
      {group.items.map(l=>{const p=properties.find(v=>v.id===l.property_id),u=units.find(v=>v.id===l.unit_id),t=tenants.find(v=>v.id===l.tenant_id);const due=charges.filter(c=>c.lease_id===l.id&&c.status==="due").reduce((s,c)=>s+Math.max(0,Number(c.amount)-Number(c.paid_amount||0)),0);return <article className="surface flex flex-wrap items-center gap-4 p-5" key={l.id}><span className="grid h-11 w-11 place-items-center rounded-xl bg-[#edf2e9] text-[#3b7550]"><FileText size={19}/></span><div className="min-w-[160px] flex-1"><div className="text-sm font-bold">{t?.name||"Tenant"} <span className="font-normal text-[#abb2ac]">·</span> {p?.name||"Property"} / {u?.label||"Unit"}</div><div className="mt-1 text-[11px] text-[#89938c]">{shortDate(l.start_date)}{l.end_date?` — ${shortDate(l.end_date)}`:" — ongoing"} <span className="mx-1.5">·</span> {l.billing_day}th of each month</div></div><div className="min-w-[100px]"><div className="text-[10px] text-[#89938c]">Monthly rent</div><div className="mt-1 text-sm font-extrabold">{money(l.monthly_rent)}</div></div><div className="min-w-[90px]"><div className="text-[10px] text-[#89938c]">Outstanding</div><div className={`mt-1 text-sm font-bold ${due?"text-[#a37131]":"text-[#568267]"}`}>{money(due)}</div></div>{l.status==="active"&&<><button onClick={()=>onEdit(l)} className="btn-light"><Pencil size={14}/> Edit lease</button><button onClick={()=>onCharge(l)} className="btn-light"><Plus size={14}/> Add charge</button></>}<span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${l.status==="active"?"bg-[#eaf4ec] text-[#36764e]":"bg-[#f2f4f1] text-[#78847c]"}`}>{l.status}</span></article>})}</section>)}{leases.length===0&&<Empty label="Create a lease to start tracking rent" action="New lease" onClick={onAdd}/>}</div>; }

function Payments({payments,tenants,leases,onAdd}:{payments:Row[];tenants:Row[];leases:Row[];onAdd:()=>void}) {
  const now=new Date();
  const monthStart=(offset:number)=>new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+offset,1)).toISOString().slice(0,10);
  const start=monthStart(-1),end=monthStart(1);
  const recent=payments.filter(p=>String(p.paid_on)>=start&&String(p.paid_on)<end)
    .sort((a,b)=>String(b.paid_on).localeCompare(String(a.paid_on))||String(b.created_at).localeCompare(String(a.created_at)));
  return <>
    <section className="surface overflow-hidden">
      <div className="px-6 py-4"><h2 className="font-display text-sm font-extrabold">Recent payments</h2><p className="mt-1 text-xs text-[#89938c]">Current and previous month</p></div>
      {recent.length?<div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left">
        <thead className="border-y border-[#eff1ed] bg-[#fafbf9] text-[10px] font-semibold uppercase tracking-[.08em] text-[#99a29b]"><tr><th className="px-6 py-3">Tenant</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Method / reference</th><th className="px-4 py-3">Lease</th><th className="px-6 py-3 text-right">Amount</th></tr></thead>
        <tbody>{recent.map(p=>{const deposit=String(p.method).toLowerCase()==="security deposit",lease=leases.find(l=>l.id===p.lease_id);return <tr key={p.id} className="border-b border-[#f1f2ef] last:border-0"><td className="px-6 py-4 text-xs font-semibold">{tenantName(tenants,p.tenant_id)}{deposit&&<div className="mt-1 font-normal text-[#78857c]">Deposit adjustment</div>}</td><td className="px-4 py-4 text-xs text-[#78857c]">{shortDate(p.paid_on)}</td><td className="px-4 py-4 text-xs text-[#78857c]">{deposit?"—":p.method}{!deposit&&p.reference?` · ${p.reference}`:""}</td><td className="px-4 py-4 text-xs text-[#78857c]">{lease?.status==="ended"?"Lease ended":lease?.status==="active"?"Active lease":"—"}</td><td className="px-6 py-4 text-right text-xs font-bold text-[#2d7250]">{money(p.amount)}</td></tr>})}</tbody>
      </table></div>:<Empty label="No payments recorded in the current or previous month" action="Record a payment" onClick={onAdd}/>}
    </section>
  </>;
}
function Deposits({records,leases,tenants,units,properties,onAdd,onEdit}:{records:Row[];leases:Row[];tenants:Row[];units:Row[];properties:Row[];onAdd:(l?:Row)=>void;onEdit:(r:Row)=>void}) {
  const held=records.reduce((s,r)=>s+(r.transaction_type==="received"?Number(r.amount):-Number(r.amount)),0);
  const summaries=leases.map(l=>{
    const entries=records.filter(r=>r.lease_id===l.id);
    const received=entries.filter(r=>r.transaction_type==="received").reduce((s,r)=>s+Number(r.amount),0);
    return {lease:l,received,remaining:Math.max(0,Number(l.deposit_amount||0)-received)};
  }).filter(x=>x.lease.status==="active");
  const label=(l:Row)=>`${tenantName(tenants,l.tenant_id)} · ${properties.find(p=>p.id===l.property_id)?.name||"Property"} / ${units.find(u=>u.id===l.unit_id)?.label||"Unit"}`;
  return <><div className="surface mb-4 flex items-center justify-between p-5"><div><div className="text-xs text-[#89938c]">Held security deposits</div><div className="mt-1 font-display text-2xl font-extrabold">{money(held)}</div></div><ShieldCheck className="text-[#538168]"/></div>
    <section className="surface mb-4 p-5"><h2 className="font-display text-base font-extrabold">Deposit by lease</h2><p className="mt-1 text-xs text-[#89938c]">Track the agreed amount and each installment received.</p>
      <div className="mt-3 divide-y divide-[#edf0eb]">{groupByProperty(summaries,properties,x=>x.lease.property_id).map(group=><div key={group.id} className="py-2">
        <h3 className="py-2 text-xs font-extrabold text-[#355b45]">{group.name}</h3>
        {group.items.map(({lease:l,received,remaining})=><div key={l.id} className="flex flex-wrap items-center gap-4 py-4"><div className="min-w-[160px] flex-1 text-xs font-bold">{label(l)}</div>
        {[["Agreed",Number(l.deposit_amount||0)],["Received",received],["Remaining",remaining]].map(([name,value])=><div key={name} className="min-w-[80px]"><div className="text-[10px] text-[#89938c]">{name}</div><div className="mt-1 text-xs font-bold">{money(Number(value))}</div></div>)}
        <button className="btn-light" onClick={()=>onAdd(l)}><Plus size={14}/> Add installment</button></div>)}</div>)}
        {!summaries.length&&<p className="py-4 text-xs text-[#89938c]">No deposits to track yet.</p>}</div></section>
    <section className="surface p-5"><div className="flex items-center justify-between"><h2 className="font-display text-base font-extrabold">Deposit activity</h2><button className="btn-light" onClick={()=>onAdd()}><Plus size={14}/> Add entry</button></div>
      <div className="mt-3 divide-y divide-[#edf0eb]">{groupByProperty([...records].sort((a,b)=>String(b.transaction_date).localeCompare(String(a.transaction_date))),properties,
        r=>leases.find(l=>l.id===r.lease_id)?.property_id).map(group=><div key={group.id} className="py-2">
        <h3 className="py-2 text-xs font-extrabold text-[#355b45]">{group.name}</h3>
        {group.items.map(r=><div key={r.id} className="flex flex-wrap items-center gap-3 py-4 text-xs"><div className="min-w-[160px] flex-1"><div className="font-bold">{label(leases.find(l=>l.id===r.lease_id)||{tenant_id:r.tenant_id})}</div><div className="mt-1 text-[#78857c]">{r.transaction_type} · {shortDate(r.transaction_date)}</div></div><span className="font-bold">{money(r.amount)}</span><button className="btn-light" onClick={()=>onEdit(r)}><Pencil size={14}/> Edit</button></div>)}</div>)}
        {!records.length&&<p className="py-4 text-xs text-[#89938c]">No deposit entries yet.</p>}</div></section></>;
}

function Exits({exits,leases,tenants,properties,units,charges,onPayment,onCalculate,onView,onEdit,onDelete,onCloseLease,onRefund}:{exits:Row[];leases:Row[];tenants:Row[];properties:Row[];units:Row[];charges:Row[];onPayment:(l?:Row)=>void;onCalculate:()=>void;onView:(l:Row,e:Row)=>void;onEdit:(e:Row)=>void;onDelete:(e:Row)=>void;onCloseLease:(e:Row)=>void;onRefund:(e:Row)=>void}) {
  const ended=leases.filter(l=>l.status==="ended");
  const drafts=exits.filter(e=>e.state==="draft");
  const records=ended.map(l=>({lease:l,exit:exits.find(e=>e.lease_id===l.id)}));
  const outstanding=(c:Row)=>c.status==="due"?Math.max(0,Number(c.amount)-Number(c.paid_amount||0)):0;
  const total=charges.filter(c=>ended.some(l=>l.id===c.lease_id)).reduce((sum,c)=>sum+outstanding(c),0);
  return <div className="space-y-4">
    <div className="flex flex-wrap justify-end gap-2">{charges.some(c=>ended.some(l=>l.id===c.lease_id)&&outstanding(c)>0)&&<button className="btn-light" onClick={()=>onPayment()}>Record move-out payment</button>}<button className="btn-primary" onClick={onCalculate}><Plus size={16}/> Move-out settlement</button></div>
    <div className="surface p-5"><div className="text-xs text-[#89938c]">Move-out outstanding</div><div className="mt-2 font-display text-2xl font-extrabold">{money(total)}</div><p className="mt-1 text-xs text-[#89938c]">Unpaid charges from ended leases.</p></div>
    {drafts.map(e=>{const l=leases.find(x=>x.id===e.lease_id);if(!l)return null;return <article key={e.id} className="surface cursor-pointer p-5" onClick={()=>onView(l,e)}>
      <div className="flex flex-wrap items-center gap-3"><div className="min-w-[160px] flex-1"><button className="text-left text-sm font-bold hover:underline" onClick={ev=>{ev.stopPropagation();onView(l,e);}}>{tenantName(tenants,l.tenant_id)} · {properties.find(p=>p.id===l.property_id)?.name||"Property"} / {units.find(u=>u.id===l.unit_id)?.label||"Unit"}</button>
        <p className="mt-1 text-xs text-[#89938c]">Exit {shortDate(e.exit_date)} · Draft settlement</p></div>
        <div className="flex flex-wrap gap-2" onClick={ev=>ev.stopPropagation()}><button className="btn-light" onClick={()=>onEdit(e)}>Edit</button><button className="btn-light text-red-700" onClick={()=>onDelete(e)}>Delete</button><button className="btn-primary" onClick={()=>onCloseLease(e)}>Close lease</button></div></div>
    </article>})}
    {records.map(({lease:l,exit:e})=>{const p=properties.find(x=>x.id===l.property_id),u=units.find(x=>x.id===l.unit_id);const due=charges.filter(c=>c.lease_id===l.id&&outstanding(c)>0).sort((a,b)=>a.due_date.localeCompare(b.due_date));const balance=due.reduce((sum,c)=>sum+outstanding(c),0);
      return <article key={l.id} className={`surface p-5 ${e?.settlement?"cursor-pointer":""}`} onClick={()=>{if(e?.settlement)onView(l,e);}}><div className="flex flex-wrap items-center gap-4"><span className="grid h-10 w-10 place-items-center rounded-xl bg-[#f2f4f1] text-[#78847c]"><LogOut size={17}/></span><div className="min-w-[160px] flex-1"><div className="text-sm font-bold">{tenantName(tenants,l.tenant_id)} · {p?.name||"Property"} / {u?.label||"Unit"}</div><div className="mt-1 text-xs text-[#89938c]">Moved out {shortDate(e?.exit_date||l.end_date)}{e?.notes?` · ${e.notes}`:""}</div></div><div className="text-right"><div className="text-[10px] text-[#89938c]">Outstanding</div><div className="mt-1 text-sm font-bold text-[#a07330]">{money(balance)}</div></div>{balance>0&&<button className="btn-light" onClick={ev=>{ev.stopPropagation();onPayment(l);}}>Record payment</button>}</div>
      {e?.settlement&&<button className="btn-light mt-3" onClick={ev=>{ev.stopPropagation();onView(l,e);}}>View settlement</button>}
      {e&&Number(e.settlement?.refund_due)>0&&!e.refund_paid_at&&<button className="btn-primary ml-2 mt-3" onClick={ev=>{ev.stopPropagation();onRefund(e);}}>Refund Done and settle</button>}
      {balance===0&&!(Number(e?.settlement?.refund_due)>0&&!e?.refund_paid_at)&&<span className="ml-2 text-xs font-semibold text-[#36764e]">Settled</span>}
      {e?.rollback_data&&!e.refund_paid_at&&<div className="mt-3 flex gap-2" onClick={ev=>ev.stopPropagation()}><button className="btn-light" onClick={()=>onEdit(e)}>Edit</button><button className="btn-light text-red-700" onClick={()=>onDelete(e)}>Delete</button></div>}
      {due.length>0&&<div className="mt-4 divide-y divide-[#edf0eb] border-t border-[#edf0eb]">{due.map(c=><div key={c.id} className="flex justify-between gap-3 py-3 text-xs"><span className="text-[#78857c]">{c.label} · Due {shortDate(c.due_date)}</span><span className="font-bold">{money(outstanding(c))}</span></div>)}</div>}</article>})}
    {!records.length&&!drafts.length&&<Empty label="Recorded tenant move-outs will appear here" action="" onClick={()=>{}}/>}
  </div>;
}
function Notes({notes,tenants,properties,onAdd}:{notes:Row[];tenants:Row[];properties:Row[];onAdd:()=>void}){return <div className="grid gap-3 md:grid-cols-2">{notes.map(n=><article key={n.id} className="surface p-5"><div className="flex items-start gap-3"><StickyNote className="mt-0.5 text-[#538168]" size={17}/><div className="flex-1"><div className="text-sm font-bold">{n.title}</div><div className="mt-2 whitespace-pre-wrap text-xs leading-5 text-[#748078]">{n.body||"No details"}</div><div className="mt-3 text-[10px] text-[#98a199]">{n.tenant_id?tenantName(tenants,n.tenant_id):"General"}{n.property_id?` · ${properties.find(p=>p.id===n.property_id)?.name||"Property"}`:""} · {shortDate(n.created_at?.slice(0,10))}</div></div></div></article>)}{notes.length===0&&<div className="surface md:col-span-2"><Empty label="Keep private reminders and notes for your portfolio" action="Add a note" onClick={onAdd}/></div>}</div>;}

function TeamAccess({admins,onRevoke}:{admins:Row[];onRevoke:(member:Row)=>void}){return <><div className="surface mb-4 p-5"><div className="text-sm font-bold">Admins can manage this entire rental workspace</div><p className="mt-1 text-xs leading-5 text-[#78857c]">They can see and update every property, tenant, lease, rent charge, payment, and request. Only you can invite or revoke admins. After creating an invite, share the <a className="font-semibold text-[#1d684d] underline" href="/login">Kiraya sign-in page</a> with them.</p></div><div className="space-y-3">{admins.map(a=><article key={a.id} className="surface flex flex-wrap items-center gap-4 p-5"><span className="grid h-10 w-10 place-items-center rounded-full bg-[#edf2e9] text-[#3b7550]"><Users size={17}/></span><div className="min-w-[180px] flex-1"><div className="text-sm font-bold">{a.email}</div><div className="mt-1 text-[10px] text-[#89938c]">{a.status==="active"?`Admin since ${shortDate(a.accepted_at?.slice(0,10))}`:a.status==="pending"?"Invitation pending · sign in with Google using this email":"Access revoked"}</div></div><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${a.status==="active"?"bg-[#eaf4ec] text-[#36764e]":a.status==="pending"?"bg-[#fbf1df] text-[#9a743a]":"bg-[#f2f4f1] text-[#78847c]"}`}>{a.status}</span>{a.status!=="revoked"&&<button onClick={()=>onRevoke(a)} className="btn-light text-xs">Revoke access</button>}</article>)}{admins.length===0&&<div className="surface"><Empty label="No other admins have been invited" action="" onClick={()=>{}}/></div>}</div></>;}

function RecordTable({title,rows,empty,onAdd}:{title:string;rows:{a:string;b:string;c:string;d:string}[];empty:string;onAdd:()=>void}) {return <div className="surface overflow-hidden"><div className="flex items-center justify-between px-5 py-4"><div className="font-display text-sm font-extrabold">{title}</div><button className="btn-light" onClick={onAdd}><Plus size={14}/> Add entry</button></div>{rows.length?<div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left"><thead className="border-y border-[#eff1ed] bg-[#fafbf9] text-[10px] uppercase text-[#99a29b]"><tr><th className="px-6 py-3">Type</th><th className="px-4 py-3">Tenant / lease</th><th className="px-4 py-3">Date</th><th className="px-6 py-3 text-right">Amount / reading</th></tr></thead><tbody>{rows.map((r,i)=><tr key={i} className="border-b border-[#f1f2ef] last:border-0"><td className="px-6 py-4 text-xs font-semibold">{r.a}</td><td className="px-4 py-4 text-xs text-[#78857c]">{r.b}</td><td className="px-4 py-4 text-xs text-[#78857c]">{r.c}</td><td className="px-6 py-4 text-right text-xs font-bold">{r.d}</td></tr>)}</tbody></table></div>:<Empty label={empty} action="" onClick={()=>{}}/>}</div>; }

function EntryForm({modal,target,tenants,properties,units,leases,charges,access,saving,onSave}:{modal:NonNullable<DashboardModal>;target:Row|null;tenants:Row[];properties:Row[];units:Row[];leases:Row[];charges:Row[];access:Row[];saving:boolean;onSave:(data:FormData)=>Promise<void>}) {const active=leases.filter(l=>l.status==="active");const currentMonth=new Date().toISOString().slice(0,7);const [assignUnit,setAssignUnit]=useState(false);const [loginId,setLoginId]=useState(()=>modal==="access"&&target?.name?`${target.name.toLowerCase().replace(/[^a-z0-9]+/g,".").replace(/^\.|\.$/g,"").slice(0,16)}.${Math.random().toString(36).slice(2,6)}`:"");const [password,setPassword]=useState(()=>Math.random().toString(36).slice(2,7).toUpperCase()+"!"+Math.random().toString(36).slice(2,8)+"7");
  const balanceFor=(id:string)=>charges.filter(c=>c.lease_id===id&&c.status==="due").reduce((sum,c)=>sum+dueBalance(c),0);
  const [paymentLease,setPaymentLease]=useState(modal==="payment"||modal==="moveout-payment"?target?.id||"":"");
  const [paymentAmount,setPaymentAmount]=useState(()=>paymentLease?String(Math.round(balanceFor(paymentLease)*100)/100):"");
  const [paymentDate,setPaymentDate]=useState("");
  useEffect(()=>{if(modal==="payment"||modal==="moveout-payment"){const d=new Date();setPaymentDate(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`);}},[modal]);
  const field=(label:string,name:string,type="text",required=true,placeholder="",value?:string)=><div><label className="label">{label}</label><input className="field" type={type} name={name} min={type==="number"?"0":undefined} step={type==="number"?"any":undefined} required={required} placeholder={placeholder} defaultValue={value}/></div>;
  const leaseOptions=active.map(l=><option key={l.id} value={l.id}>{tenantName(tenants,l.tenant_id)} · {money(l.monthly_rent)}/mo</option>);
  return <form action={onSave} className="space-y-4">
    {modal==="property"&&<><div className="grid grid-cols-2 gap-3">{field("Property name","name","text",true,"e.g. Greenview Apartments")}<div><label className="label">Type</label><select className="field" name="property_type"><option>Residential</option><option>Commercial</option><option>Mixed use</option></select></div></div>{field("Street address","address","text",true,"Building, street and locality")}<div className="grid grid-cols-2 gap-3">{field("City","city","text",false,"City")}{field("First unit","unit","text",true,"e.g. 2A")}</div><div className="grid grid-cols-3 gap-3"><div><label className="label">Unit type</label><select name="unit_type" className="field">{UNIT_TYPES.map(t=><option key={t}>{t}</option>)}</select></div>{field("Electricity ₹/unit","electricity_rate","number",true,"0","0")}{field("Monthly maintenance ₹","monthly_maintenance","number",true,"0","0")}</div></>}
    {modal==="property-edit"&&<><div className="grid grid-cols-2 gap-3">{field("Property name","name","text",true,"",target?.name)}<div><label className="label">Type</label><select className="field" name="property_type" defaultValue={target?.property_type||"Residential"}><option>Residential</option><option>Commercial</option><option>Mixed use</option></select></div></div>{field("Street address","address","text",true,"",target?.address)}{field("City","city","text",false,"",target?.city||"")}</>}
    {modal==="unit-add"&&<><div className="rounded-xl bg-[#f3f6f0] p-3.5 text-xs text-[#6e7c70]">Adding a unit to <strong className="text-[#33473a]">{target?.name}</strong></div>{field("Unit label","label","text",true,"e.g. 2A")}<div className="grid grid-cols-2 gap-3"><div><label className="label">Unit type</label><select name="unit_type" className="field">{UNIT_TYPES.map(t=><option key={t}>{t}</option>)}</select></div><div><label className="label">Status</label><select className="field" name="status"><option value="vacant">Vacant</option><option value="maintenance">Maintenance</option></select></div></div><div className="grid grid-cols-2 gap-3">{field("Electricity ₹/unit","electricity_rate","number",true,"0","0")}{field("Monthly maintenance ₹","monthly_maintenance","number",true,"0","0")}</div></>}
    {modal==="unit-edit"&&<>{field("Unit label","label","text",true,"",target?.label)}<div><label className="label">Unit type</label><select name="unit_type" className="field" defaultValue={target?.unit_type||"Other"}>{UNIT_TYPES.map(t=><option key={t}>{t}</option>)}</select></div><div className="grid grid-cols-2 gap-3">{field("Electricity ₹/unit","electricity_rate","number",true,"0",String(target?.electricity_rate??0))}{field("Monthly maintenance ₹","monthly_maintenance","number",true,"0",String(target?.monthly_maintenance??0))}</div><div className="grid grid-cols-2 gap-3">{leases.some(l=>l.unit_id===target?.id&&l.status==="active")?<div><label className="label">Status</label><div className="field bg-[#f7f8f6] text-[#758078]">Occupied · managed by active lease</div></div>:<div><label className="label">Status</label><select className="field" name="status" defaultValue={target?.status||"vacant"}><option value="vacant">Vacant</option><option value="maintenance">Maintenance</option><option value="occupied">Occupied</option></select></div>}</div></>}
    {modal==="tenant-edit"&&<>{field("Full name","name","text",true,"",target?.name)}<div className="grid grid-cols-2 gap-3">{field("Email address","email","email",false,"",target?.email||"")}{field("Phone number","phone","tel",false,"",target?.phone||"")}</div>{field("Private notes","notes","text",false,"",target?.notes||"")}</>}
    {modal==="lease-edit"&&<><div className="rounded-xl bg-[#f3f6f0] p-3 text-xs text-[#526259]">{tenantName(tenants,target?.tenant_id)} · {properties.find(p=>p.id===target?.property_id)?.name} / {units.find(u=>u.id===target?.unit_id)?.label}</div><div className="grid grid-cols-2 gap-3">{field("Start date","start_date","date",true,"",target?.start_date)}{field("End date (optional)","end_date","date",false,"",target?.end_date||"")}</div>{field("Monthly rent (₹)","monthly_rent","number",true,"",String(target?.monthly_rent??0))}{field("Agreed security deposit (₹)","deposit_amount","number",true,"",String(target?.deposit_amount??0))}{field("Lease notes","notes","text",false,"",target?.notes||"")}<p className="text-[11px] leading-5 text-[#89938c]">Updated rent applies to bills generated after saving. Changing the agreed deposit does not change recorded installments. The start date can be changed until monthly readings or bills exist.</p></>}
    {modal==="tenant"&&<>{field("Full name","name","text",true,"Tenant name")}<div className="grid grid-cols-2 gap-3">{field("Email address","email","email",false,"name@example.com")}{field("Phone number","phone","tel",false,"+91")}</div>{field("Private notes","notes","text",false,"Optional notes for you")}<label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={assignUnit} onChange={e=>setAssignUnit(e.target.checked)}/> Assign a unit and record handover now</label>{assignUnit&&<><div><label className="label">Vacant unit</label><select className="field" name="unit_id" required><option value="">Choose a unit</option>{units.filter(u=>u.status==="vacant").map(u=><option key={u.id} value={u.id}>{properties.find(p=>p.id===u.property_id)?.name||"Property"} · {u.label}</option>)}</select></div><div className="grid grid-cols-2 gap-3">{field("Start date","start_date","date")}{field("End date (optional)","end_date","date",false)}</div><div className="grid grid-cols-2 gap-3">{field("Monthly rent (₹)","monthly_rent","number",true,"25000")}{field("Agreed security deposit (₹)","deposit_amount","number",true,"25000","0")}</div><div>{field("Deposit received at handover (₹)","initial_received","number",true,"0","0")}</div>{field("Initial electricity reading at handover","move_in_reading","number",true,"Starting reading")}<p className="text-[11px] text-[#89938c]">This reading becomes the first month’s starting value.</p></>}</>}
    {modal==="lease"&&<><div><label className="label">Tenant</label><select className="field" name="tenant_id" required><option value="">Choose a tenant</option>{tenants.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></div><div><label className="label">Vacant unit</label><select className="field" name="unit_id" required><option value="">Choose a unit</option>{units.filter(u=>u.status==="vacant").map(u=><option key={u.id} value={u.id}>{u.label} · {u.property_id.slice(0,8)}</option>)}</select></div><div className="grid grid-cols-2 gap-3">{field("Start date","start_date","date")}{field("End date (optional)","end_date","date",false)}</div><div className="grid grid-cols-2 gap-3">{field("Monthly rent (₹)","monthly_rent","number",true,"25000")}{field("Agreed security deposit (₹)","deposit_amount","number",true,"25000","0")}</div><div>{field("Deposit received at handover (₹)","initial_received","number",true,"0","0")}</div><p className="text-[11px] text-[#89938c]">Enter only the amount received at handover. Record later installments in Deposits. Monthly bills are due on the 6th.</p>{field("Electricity meter reading at handover","move_in_reading","number",true,"Starting reading","0")}</>}
    {modal==="charge"&&<><div><label className="label">Lease</label><select className="field" name="lease_id" required defaultValue={target?.id}>{leaseOptions}</select></div><div className="grid grid-cols-2 gap-3">{field("Description","label","text",true,"Rent")}{field("Amount (₹)","amount","number",true,"25000")}</div><div className="grid grid-cols-2 gap-3"><div><label className="label">Rent period</label><input className="field" name="period_start" type="month" defaultValue={currentMonth} required/></div>{field("Due date","due_date","date")}</div></>}
    {(modal==="payment"||modal==="moveout-payment")&&<><div><label className="label">Lease</label><select className="field" name="lease_id" required value={paymentLease} onChange={e=>{setPaymentLease(e.target.value);setPaymentAmount(e.target.value?String(Math.round(balanceFor(e.target.value)*100)/100):"");}}><option value="">Choose a lease</option>{leases.filter(l=>modal==="payment"?l.status==="active":l.status==="ended"&&balanceFor(l.id)>0).map(l=><option key={l.id} value={l.id}>{tenantName(tenants,l.tenant_id)} · {properties.find(p=>p.id===l.property_id)?.name} / {units.find(u=>u.id===l.unit_id)?.label}</option>)}</select></div><div className="grid grid-cols-2 gap-3"><div><label className="label">Amount received (₹)</label><input className="field" type="number" name="amount" min="0.01" step="0.01" required value={paymentAmount} onChange={e=>setPaymentAmount(e.target.value)}/></div><div><label className="label">Payment date</label><input className="field" type="date" name="paid_on" required value={paymentDate} onChange={e=>setPaymentDate(e.target.value)}/></div></div><div className="grid grid-cols-2 gap-3"><div><label className="label">Method</label><select className="field" name="method"><option>Bank transfer</option><option>UPI</option><option>Cash</option><option>Cheque</option><option>Other</option></select></div>{field("Reference (optional)","reference","text",false,"Transaction ID")}</div>{field("Notes (optional)","notes","text",false,"")}</>}
    {modal==="meter"&&<><div><label className="label">Lease</label><select className="field" name="lease_id" required><option value="">Choose a lease</option>{leaseOptions}</select></div><div className="grid grid-cols-2 gap-3"><div><label className="label">Meter</label><select name="reading_type" className="field"><option>Electricity</option><option>Water</option><option>Gas</option></select></div>{field("Reading","reading_value","number",true,"e.g. 12680")}</div>{field("Reading date","reading_date","date")}{field("Notes","notes","text",false,"")}</>}
    {modal==="deposit"&&<><div><label className="label">Lease</label><select className="field" name="lease_id" required defaultValue={target?.id||""}><option value="">Choose a lease</option>{leaseOptions}</select></div><div className="grid grid-cols-2 gap-3"><div><label className="label">Entry type</label><select className="field" name="transaction_type"><option value="received">Received</option><option value="refund">Refund</option><option value="deduction">Deduction</option></select></div>{field("Amount (₹)","amount","number",true,"25000")}</div>{field("Date","transaction_date","date",true,"",new Date().toLocaleDateString("en-CA"))}{field("Notes","notes","text",false,"")}</>}
    {modal==="deposit-edit"&&<><div className="grid grid-cols-2 gap-3"><div><label className="label">Entry type</label><select className="field" name="transaction_type" defaultValue={target?.transaction_type}><option value="received">Received</option><option value="refund">Refund</option><option value="deduction">Deduction</option></select></div>{field("Amount (₹)","amount","number",true,"",String(target?.amount??0))}</div>{field("Date","transaction_date","date",true,"",target?.transaction_date)}{field("Notes","notes","text",false,"",target?.notes||"")}</>}
    {modal==="exit"&&<>{field("Move-out date","exit_date","date")}{field("Move-out notes","notes","text",false,"Condition, keys, deposit follow-up")}</>}
    {modal==="admin-invite"&&<><div className="rounded-xl bg-[#f3f6f0] p-3.5 text-xs leading-5 text-[#6e7c70]">Invite a trusted family member. They’ll use their own account and Google sign-in with this email. Once they sign in, they can manage your full workspace.</div>{field("Their email address","email","email",true,"name@gmail.com")}<p className="text-[11px] leading-5 text-[#89938c]">After creating the invite, share the Kiraya login link with them. The email must match exactly.</p></>}
    {modal==="note"&&<>{field("Title","title","text",true,"Follow up with tenant")}{field("Details","body","text",false,"Private landlord note") }<div><label className="label">Related tenant (optional)</label><select className="field" name="tenant_id"><option value="">None</option>{tenants.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></div><div><label className="label">Related property (optional)</label><select className="field" name="property_id"><option value="">None</option>{properties.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></div></>}
    {modal==="access"&&<>{access.some(a=>a.tenant_id===target?.id&&a.active)&&<div className="rounded-xl bg-[#fbf0dd] p-3 text-xs text-[#846727]">This tenant already has active portal access.</div>}<div className="rounded-xl bg-[#f3f6f0] p-3.5 text-xs leading-5 text-[#6e7c70]">Create private login credentials for <strong className="text-[#33473a]">{target?.name}</strong>. They will only see their own lease and rent information.</div><div><label className="label">Login ID</label><input className="field" name="login_id" value={loginId} onChange={e=>setLoginId(e.target.value)} minLength={3} maxLength={31} required pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,30}"/></div><div><label className="label">Temporary password</label><input className="field" name="password" type="text" value={password} onChange={e=>setPassword(e.target.value)} minLength={10} required/></div><p className="text-[11px] leading-5 text-[#89938c]">Copy or write these details down before sharing them securely. They are shown once after account creation.</p></>}
    <button disabled={saving||(modal==="access"&&access.some(a=>a.tenant_id===target?.id&&a.active))} className="btn-primary w-full py-3 disabled:opacity-60">{saving?"Saving…":modal==="access"?"Create tenant access":modal==="admin-invite"?"Create invitation":"Save changes"}<ArrowRight size={15}/></button>
  </form>;
}
type DashboardModal="property"|"property-edit"|"unit-add"|"unit-edit"|"tenant"|"tenant-edit"|"lease"|"lease-edit"|"charge"|"payment"|"moveout-payment"|"meter"|"deposit"|"deposit-edit"|"access"|"exit"|"note"|"admin-invite";
function modalTitle(modal:DashboardModal,row:Row|null){return modal==="property"?"Add a property":modal==="property-edit"?"Edit property":modal==="unit-add"?`Add unit · ${row?.name||"Property"}`:modal==="unit-edit"?`Edit unit · ${row?.label||"Unit"}`:modal==="tenant"?"Add a tenant":modal==="tenant-edit"?"Edit tenant":modal==="lease-edit"?"Edit lease":modal==="lease"?"Create a lease":modal==="charge"?`Add rent charge${row?"":""}`:modal==="payment"?"Record a payment":modal==="moveout-payment"?"Record move-out payment":modal==="meter"?"Add meter reading":modal==="deposit"?"Record deposit activity":modal==="deposit-edit"?"Edit deposit entry":modal==="exit"?`Record move-out · ${row?.tenant_id?"Tenant":"Lease"}`:modal==="note"?"Add a private note":modal==="admin-invite"?"Invite a workspace admin":`Portal access · ${row?.name||"Tenant"}`;}
function bedroomsFor(type:string){const n=Number(type.match(/^(\d+)BHK$/)?.[1]||0);return n;}
function tenantName(tenants:Row[],id:string|undefined){return tenants.find(t=>t.id===id)?.name||"Tenant";}
function Metric({label,value}:{label:string;value:string|number}){return <div className="px-3 first:pl-0 last:pr-0"><div className="text-[10px] text-[#929b94]">{label}</div><div className="mt-1 text-sm font-bold">{value}</div></div>;}
function Empty({label,action,onClick}:{label:string;action:string;onClick:()=>void}){return <div className="flex flex-col items-center justify-center px-6 py-12 text-center"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#f1f4ee] text-[#5e8067]"><Building2 size={21}/></span><p className="mt-3 text-xs text-[#89938c]">{label}</p>{action&&<button className="mt-3 text-xs font-bold text-[#1d684d]" onClick={onClick}>{action} <ArrowRight size={12} className="ml-1 inline"/></button>}</div>;}
function Toolbar({search,onSearch,placeholder}:{search:string;onSearch:(s:string)=>void;placeholder:string}){return <div className="flex items-center justify-between gap-3 px-5 py-4"><div className="relative max-w-[310px] flex-1"><Search size={15} className="absolute left-3 top-[10px] text-[#a0aaa3]"/><input className="field h-9 pl-9 text-xs" placeholder={placeholder} value={search} onChange={e=>onSearch(e.target.value)}/></div><button title="Filter" className="btn-light h-9 px-3"><Settings2 size={14}/><span className="hidden sm:inline">Filter</span></button></div>;}
function Modal({title,onClose,children}:{title:string;onClose:()=>void;children:React.ReactNode}){return <div className="fixed inset-0 z-40 grid place-items-center bg-[#16251d]/40 p-4 backdrop-blur-[2px]" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><div className="max-h-[90vh] w-full max-w-[480px] overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6"><div className="mb-5 flex items-start justify-between"><div><h2 className="font-display text-lg font-extrabold tracking-[-.025em]">{title}</h2><p className="mt-1 text-[11px] text-[#89938c]">Add the details to keep your portfolio up to date.</p></div><button onClick={onClose} className="rounded-lg p-1.5 text-[#8e9891] hover:bg-[#f3f5f1]"><X size={18}/></button></div>{children}</div></div>;}
function Credential({label,value}:{label:string;value:string}){return <div><div className="label">{label}</div><div className="rounded-lg border border-[#e7ebe5] bg-[#fafbf9] px-3.5 py-3 font-mono text-sm font-semibold text-[#24372e]">{value}</div></div>;}
