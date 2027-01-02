"use client";

import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { shortDate } from "@/lib/money";
import { CombinedBillBreakdown } from "@/components/combined-bill-breakdown";
import { DueBreakdown, dueBalance, dueMoney } from "@/components/due-breakdown";
import { downloadHistoryCsv, downloadHistoryPdf } from "@/lib/bill-history-export";
import { Download } from "lucide-react";

type Row = Record<string, any>;
const monthKey = (d:Date) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`;
const monthDate = (month:string) => new Date(`${month}-01T00:00:00`);
const shiftMonth = (month:string, n:number) => { const d=monthDate(month); return monthKey(new Date(d.getFullYear(),d.getMonth()+n,1)); };
const monthLabel = (month:string) => new Intl.DateTimeFormat("en-IN",{month:"long",year:"numeric"}).format(monthDate(month));
const lastDay = (month:string) => {const d=monthDate(month); return `${month}-${String(new Date(d.getFullYear(),d.getMonth()+1,0).getDate()).padStart(2,"0")}`;};

export function MonthlyBilling({readings,leases,units,tenants,properties,charges,ownerId,refresh,say}:{readings:Row[];leases:Row[];units:Row[];tenants:Row[];properties:Row[];charges:Row[];ownerId:string;refresh:()=>Promise<void>;say:(s:string)=>void}) {
  const supabase=useMemo(()=>createClient(),[]);
  const thisMonth=monthKey(new Date());
  const [month,setMonth]=useState(()=>shiftMonth(thisMonth,-1));
  const [values,setValues]=useState<Record<string,string>>({});
  const [busy,setBusy]=useState(false);
  const [confirmMonth,setConfirmMonth]=useState("");
  const [full,setFull]=useState<string[]>([]);
  const [leaseFilter,setLeaseFilter]=useState<string[]>([]);
  const [historyMonth,setHistoryMonth]=useState("");
  const [selectedBill,setSelectedBill]=useState<{leaseId:string;period:string}|null>(null);
  const relevant=leases.filter(l=>["active","ended"].includes(l.status));
  const forMonth=(m:string)=>relevant.filter(l=>l.start_date<=lastDay(m)&&(!l.end_date||l.end_date>=`${m}-01`));
  const closingDate=(l:Row,m:string)=>l.end_date&&l.end_date<=lastDay(m)?l.end_date:`${shiftMonth(m,1)}-01`;
  const closing=(l:Row,m:string)=>readings.find(r=>r.lease_id===l.id&&r.reading_type==="Electricity"&&r.billing_period===`${m}-01`&&!r.is_move_in&&r.reading_date===closingDate(l,m));
  const starting=(l:Row,m:string)=>l.start_date>=`${m}-01`
    ? readings.find(r=>r.lease_id===l.id&&r.reading_type==="Electricity"&&r.is_move_in&&r.reading_date===l.start_date)
    : readings.find(r=>r.lease_id===l.id&&r.reading_type==="Electricity"&&!r.is_move_in&&r.reading_date===`${m}-01`);
  const billed=(l:Row,m:string)=>charges.some(c=>c.lease_id===l.id&&c.period_start===`${m}-01`&&c.label==="Rent"&&c.status!=="void");
  const scoped=forMonth(month).sort((a,b)=>String(units.find(u=>u.id===a.unit_id)?.label||"").localeCompare(String(units.find(u=>u.id===b.unit_id)?.label||""),"en",{numeric:true}));
  const earliest=relevant.map(l=>String(l.start_date).slice(0,7)).sort()[0]||month;
  const first=[earliest,month].sort()[0], last=[thisMonth,month].sort().at(-1)||thisMonth;
  const months:string[]=[];
  for(let m=first;m<=last;m=shiftMonth(m,1)){months.push(m);if(months.length>2400)break;}
  months.reverse();
  const unitLabel=(l:Row)=>units.find(u=>u.id===l.unit_id)?.label||"Unit";
  const propertyLabel=(l:Row)=>properties.find(p=>p.id===l.property_id)?.name||"Property";
  const tenantLabel=(l:Row)=>tenants.find(t=>t.id===l.tenant_id)?.name||"Tenant";
  const leaseOptions=[...relevant].sort((a,b)=>String(tenantLabel(a)).localeCompare(String(tenantLabel(b)),"en",{numeric:true,sensitivity:"base"})||String(propertyLabel(a)).localeCompare(String(propertyLabel(b)),"en",{numeric:true,sensitivity:"base"})||String(unitLabel(a)).localeCompare(String(unitLabel(b)),"en",{numeric:true,sensitivity:"base"})||String(a.start_date).localeCompare(String(b.start_date)));
  const historyMap=new Map<string,{lease:Row;period:string;items:Row[]}>();
  for(const c of charges){if(!leaseFilter.length||!["due","paid"].includes(c.status)||!c.period_start||!c.lease_id)continue;
    const l=leases.find(x=>x.id===c.lease_id);if(!l||!leaseFilter.includes(l.id))continue;
    const period=String(c.period_start).slice(0,7),key=`${l.id}-${period}`;
    const group=historyMap.get(key)||{lease:l,period,items:[]};group.items.push(c);historyMap.set(key,group);
  }
  const historyMonths=Array.from(new Set([...historyMap.values()].map(b=>b.period))).sort().reverse();
  const history=[...historyMap.values()].filter(b=>!historyMonth||b.period===historyMonth).sort((a,b)=>b.period.localeCompare(a.period)||String(a.lease.id).localeCompare(String(b.lease.id)));
  const exportRows=history.map(({lease:l,period,items})=>{const balance=items.reduce((sum,c)=>sum+(c.status==="due"?dueBalance(c):0),0);return {month:period,tenant:String(tenantLabel(l)),property:String(propertyLabel(l)),unit:String(unitLabel(l)),charges:items.reduce((sum,c)=>sum+Number(c.amount||0),0),balance,status:balance>0?"Outstanding":"Paid"};});
  const combined=historyMonth?history.map(({lease:l,items})=>({lease:l,charges:charges.filter(c=>c.lease_id===l.id&&c.status!=="void"),unit:String(unitLabel(l)),tenant:String(tenantLabel(l)),property:String(propertyLabel(l))}))
    .sort((a,b)=>a.unit.localeCompare(b.unit,"en",{numeric:true})||a.tenant.localeCompare(b.tenant)): [];
  const selectedLease=selectedBill?leases.find(l=>l.id===selectedBill.leaseId):undefined;
  const consumption=(l:Row)=>{const start=starting(l,month),end=closing(l,month);return start&&end?Number(end.reading_value)-Number(start.reading_value):null;};
  const chartMax=Math.max(1,...scoped.map(l=>Math.max(0,consumption(l)??0)));
  function selectMonth(m:string){if(m){setMonth(m);setValues({});}}
  async function saveReadings(){
    setBusy(true);
    try {
      const rows:Row[]=[];
      for(const l of scoped){const v=values[l.id];if(v===undefined||v==="")continue;
        const n=Number(v), start=starting(l,month);
        if(!Number.isFinite(n)||n<0)throw new Error(`Enter a valid reading for ${unitLabel(l)}.`);
        if(start&&n<Number(start.reading_value))throw new Error(`Closing reading for ${unitLabel(l)} is below its starting value.`);
        if(billed(l,month))throw new Error(`${unitLabel(l)} has already been billed for this month.`);
        rows.push({owner_id:ownerId,lease_id:l.id,reading_type:"Electricity",reading_value:n,reading_date:closingDate(l,month),billing_period:`${month}-01`,is_move_in:false});
      }
      if(!rows.length)throw new Error("Enter a closing reading first.");
      const {error}=await supabase.from("meter_readings").upsert(rows,{onConflict:"lease_id,reading_type,billing_period,is_move_in"});
      if(error)throw error;
      setValues({});await refresh();say("Monthly readings saved.");
    }catch(e){say(e instanceof Error?e.message:(e as {message?:string})?.message||"Could not save readings.");}finally{setBusy(false);}
  }
  const pending=(m:string)=>forMonth(m).filter(l=>!billed(l,m));
  function canBill(m:string){const list=pending(m);return list.length>0&&list.every(l=>closing(l,m)&&starting(l,m));}
  function requestBill(m:string){setFull([]);const partial=pending(m).some(l=>l.start_date>`${m}-01`||(l.end_date&&l.end_date<lastDay(m)));if(partial)setConfirmMonth(m);else void generate(m,[]);}
  async function generate(m:string,fullIds:string[]){setBusy(true);try{
    const {error}=await supabase.rpc("generate_monthly_bills",{p_billing_month:`${m}-01`,p_full_month_lease_ids:fullIds});
    if(error)throw error;setConfirmMonth("");await refresh();say(`Bills created for ${monthLabel(m)}.`);
  }catch(e){say(e instanceof Error?e.message:(e as {message?:string})?.message||"Could not create bills.");}finally{setBusy(false);}}
  const partial=confirmMonth?pending(confirmMonth).filter(l=>l.start_date>`${confirmMonth}-01`||(l.end_date&&l.end_date<lastDay(confirmMonth))):[];
  return <div className="space-y-5">
    <section className="surface p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-display text-base font-extrabold">Electricity consumption by unit</h2><p className="mt-1 text-xs text-[#89938c]">{monthLabel(month)} · closing reading minus starting reading</p></div>
        <label className="flex items-center gap-2 text-xs font-semibold text-[#68756d]">Month and year <input aria-label="Chart month and year" className="field w-auto" type="month" value={month} onChange={e=>selectMonth(e.target.value)}/></label>
      </div>
      <div className="mt-5 flex items-center gap-2 text-xs text-[#68756d]"><i className="h-3 w-3 rounded-sm bg-[#287653]"/>Units consumed (kWh)</div>
      {scoped.length?<div className="mt-4 overflow-x-auto"><div className="flex min-w-max items-end gap-5 border-b border-[#e2e9e1] px-3 pb-2 pt-6">{scoped.map(l=>{const usage=consumption(l);return <div key={l.id} className="flex w-[120px] flex-col items-center">
        <div className="flex h-[180px] w-full flex-col items-center justify-end" title={usage===null?"Reading pending":`${usage.toLocaleString("en-IN")} kWh`}>
          <span className="mb-1 text-[11px] font-bold text-[#526259]">{usage===null?"Pending":usage<0?"Check readings":usage.toLocaleString("en-IN")}</span>
          <div className="w-12 rounded-t-md" style={{height:usage===null||usage<0?"2px":`${Math.max(1,usage/chartMax*82)}%`,background:usage===null||usage<0?"#e3e8e1":"#287653"}}/>
        </div>
        <div className="mt-2 max-w-full truncate text-xs font-bold" title={unitLabel(l)}>{unitLabel(l)}</div><div className="max-w-full truncate text-[10px] text-[#89938c]" title={propertyLabel(l)}>{propertyLabel(l)}</div>
      </div>})}</div></div>:<p className="py-10 text-center text-xs text-[#89938c]">No leases for this month.</p>}
    </section>
    <section className="surface p-5 sm:p-6"><h2 className="font-display text-base font-extrabold">Enter closing readings</h2><p className="mt-1 text-xs text-[#89938c]">Save the readings for {monthLabel(month)}. Each becomes the next month’s starting value.</p>
      <div className="mt-4 divide-y divide-[#edf0eb]">{scoped.map(l=>{const r=closing(l,month),start=starting(l,month),done=billed(l,month);return <div key={l.id} className="grid items-center gap-3 py-3 sm:grid-cols-[1fr_170px]"><div><div className="text-xs font-bold">{propertyLabel(l)} · {unitLabel(l)} · {tenantLabel(l)}</div><div className="mt-1 text-[11px] text-[#89938c]">Starting {start?Number(start.reading_value).toLocaleString("en-IN"):"missing"} · Closing date {shortDate(closingDate(l,month))}{done?" · Billed":""}</div></div>
        <label className="text-[10px] text-[#89938c]">{r?"Saved closing reading":"Closing reading"}<input className="field mt-1" type="number" min="0" step="any" disabled={done} value={values[l.id]??(r?String(r.reading_value):"")} onChange={e=>setValues({...values,[l.id]:e.target.value})}/></label></div>})}</div>
      <div className="mt-3 flex justify-end"><button className="btn-light" disabled={busy||!Object.values(values).some(v=>v!=="")} onClick={()=>void saveReadings()}>{busy?"Saving…":"Save all readings"}</button></div>
    </section>
    <section className="surface overflow-hidden"><div className="p-5 sm:px-6"><h2 className="font-display text-base font-extrabold">Monthly billing status</h2><p className="mt-1 text-xs text-[#89938c]">Select a month to view its chart and readings.</p></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[480px] text-left"><thead className="border-y border-[#eff1ed] bg-[#fafbf9] text-[10px] font-bold uppercase tracking-wide text-[#89938c]"><tr><th className="px-5 py-3">Month / year</th><th className="px-4 py-3">Meter reading</th><th className="px-4 py-3">Billing status</th></tr></thead>
      <tbody>{months.map(m=>{const list=forMonth(m),read=list.filter(l=>closing(l,m)).length,paid=list.filter(l=>billed(l,m)).length;return <tr key={m} className={`border-b border-[#edf0eb] last:border-0 ${m===month?"bg-[#f2f7f0]":""}`}><td className="px-5 py-4"><button className="text-xs font-bold text-[#286848] hover:underline" onClick={()=>selectMonth(m)}>{monthLabel(m)}</button></td>
        <td className="px-4 py-4"><Status done={list.length>0&&read===list.length} empty={!list.length} text={`${read}/${list.length}`}/></td><td className="px-4 py-4">{list.length>0&&paid===list.length?<span className="text-xs font-bold text-[#36764e]">Billing is done</span>:canBill(m)?<button className="btn-primary px-3 py-2 text-xs" disabled={busy} onClick={()=>requestBill(m)}>Create bill</button>:<span className="text-xs text-[#89938c]">{list.length?"Pending":"—"}</span>}</td></tr>})}</tbody></table></div>
    </section>
    <section className="surface overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-4 p-5 sm:px-6">
        <div><h2 className="font-display text-base font-extrabold">Bill history</h2><p className="mt-1 text-xs text-[#89938c]">Select leases and a month to share a combined bill breakup.</p></div>
        <div className="flex flex-wrap items-start gap-3">
          <details className="relative text-xs">
            <summary className="field cursor-pointer list-none font-semibold">Leases · {leaseFilter.length? `${leaseFilter.length} selected`:"Select"}</summary>
            <div className="absolute right-0 z-10 mt-1 max-h-72 w-80 overflow-y-auto rounded-xl border border-[#dfe7dd] bg-white p-3 shadow-lg">
              <div className="mb-2 flex justify-between gap-2"><button className="font-bold text-[#286848]" onClick={()=>{setLeaseFilter(leaseOptions.map(l=>String(l.id)));setHistoryMonth("");setSelectedBill(null);}}>Select all</button><button className="font-bold text-[#68756d]" onClick={()=>{setLeaseFilter([]);setHistoryMonth("");setSelectedBill(null);}}>Clear</button></div>
              {leaseOptions.map(l=><label key={l.id} className="flex cursor-pointer items-start gap-2 border-t border-[#edf0eb] py-2">
                <input type="checkbox" className="mt-0.5 accent-[#287653]" checked={leaseFilter.includes(l.id)} onChange={e=>{setLeaseFilter(prev=>e.target.checked?[...prev,l.id]:prev.filter(id=>id!==l.id));setHistoryMonth("");setSelectedBill(null);}}/>
                <span>{tenantLabel(l)} · {propertyLabel(l)} / {unitLabel(l)} · {shortDate(l.start_date)}</span>
              </label>)}
              {!leaseOptions.length&&<p>No leases available.</p>}
            </div>
          </details>
          <label className="flex items-center gap-2 text-xs font-semibold text-[#68756d]">Month
            <select className="field w-auto" value={historyMonth} disabled={!leaseFilter.length} onChange={e=>{setHistoryMonth(e.target.value);setSelectedBill(null);}}>
              <option value="">All months</option>{historyMonths.map(m=><option key={m} value={m}>{monthLabel(m)}</option>)}
            </select>
          </label>
        </div>
      </div>
      {leaseFilter.length>0&&history.length>0&&<div className="flex flex-wrap justify-end gap-2 px-5 pb-4 sm:px-6"><button className="btn-light" onClick={()=>downloadHistoryCsv(exportRows)}><Download size={15}/> CSV</button><button className="btn-light" onClick={()=>void downloadHistoryPdf(exportRows).catch(()=>say("Could not create the PDF."))}><Download size={15}/> PDF</button></div>}
      {leaseFilter.length>0&&history.length>0&&<div className="overflow-x-auto"><table className="w-full min-w-[600px] text-left"><thead className="border-y border-[#eff1ed] bg-[#fafbf9] text-[10px] font-bold uppercase tracking-wide text-[#89938c]"><tr><th className="px-5 py-3">Month</th><th className="px-4 py-3">Lease</th><th className="px-4 py-3 text-right">Charges</th><th className="px-4 py-3 text-right">Balance</th><th className="px-4 py-3">Status</th></tr></thead><tbody>
        {history.map(({lease:l,period,items})=>{const balance=items.reduce((sum,c)=>sum+(c.status==="due"?dueBalance(c):0),0),amount=items.reduce((sum,c)=>sum+Number(c.amount||0),0);return <tr key={`${l.id}-${period}`} onClick={()=>setSelectedBill({leaseId:l.id,period})} className="cursor-pointer border-b border-[#edf0eb] text-xs last:border-0 hover:bg-[#f2f7f0]">
          <td className="px-5 py-4"><button className="font-bold text-[#286848] hover:underline" aria-haspopup="dialog">{monthLabel(period)}</button></td><td className="px-4 py-4"><div className="font-semibold">{tenantLabel(l)} · {unitLabel(l)}</div><div className="mt-1 text-[10px] text-[#89938c]">{propertyLabel(l)}</div></td><td className="px-4 py-4 text-right">{dueMoney(amount)}</td><td className="px-4 py-4 text-right font-semibold">{dueMoney(balance)}</td><td className="px-4 py-4"><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${balance>0?"bg-[#fbf0dd] text-[#a07330]":"bg-[#eaf4ec] text-[#36764e]"}`}>{balance>0?"Outstanding":"Paid"}</span></td></tr>})}
      </tbody></table></div>}{!leaseFilter.length&&<p className="p-6 text-center text-xs text-[#89938c]">Select one or more leases to view bill history.</p>}{leaseFilter.length>0&&!history.length&&<p className="p-6 text-center text-xs text-[#89938c]">No bills found for the selected filters.</p>}
      {historyMonth&&combined.length>0&&<CombinedBillBreakdown key={historyMonth+leaseFilter.join(",")} bills={combined} readings={readings} period={historyMonth}/>}
      {historyMonth&&combined.length<leaseFilter.length&&<p className="px-5 pb-4 text-xs text-[#89938c]">Leases without a bill for this month are excluded from the breakup.</p>}
    </section>
    {selectedBill&&selectedLease&&<DueBreakdown tenant={tenantLabel(selectedLease)} unit={unitLabel(selectedLease)} property={propertyLabel(selectedLease)} lease={selectedLease} charges={charges.filter(c=>c.lease_id===selectedLease.id&&c.status!=="void")} readings={readings} billPeriod={selectedBill.period} onClose={()=>setSelectedBill(null)}/>}
    {confirmMonth&&<div className="fixed inset-0 z-40 grid place-items-center bg-black/40 p-4"><div className="surface w-full max-w-lg space-y-4 p-5"><h3 className="font-display text-lg font-bold">Partial month billing · {monthLabel(confirmMonth)}</h3><p className="text-xs text-[#89938c]">Choose how to bill each partial lease. Proration uses a 30-day month.</p>{partial.map(l=><label key={l.id} className="flex items-center justify-between gap-3 border-t border-[#edf0eb] pt-3 text-xs"><span>{unitLabel(l)} · {tenantLabel(l)}</span><select className="field w-auto" value={full.includes(l.id)?"full":"prorated"} onChange={e=>setFull(e.target.value==="full"?[...full,l.id]:full.filter(x=>x!==l.id))}><option value="prorated">Prorate by days</option><option value="full">Charge full month</option></select></label>)}<div className="flex justify-end gap-2"><button className="btn-light" onClick={()=>setConfirmMonth("")}>Cancel</button><button className="btn-primary" disabled={busy} onClick={()=>void generate(confirmMonth,full)}>Generate bills</button></div></div></div>}
  </div>;
}
function Status({done,empty,text}:{done:boolean;empty:boolean;text:string}) {return <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${done?"bg-[#eaf4ec] text-[#36764e]":"bg-[#fbf0dd] text-[#a07330]"}`}>{empty?"—":`${done?"Done":"Pending"} · ${text}`}</span>;}
