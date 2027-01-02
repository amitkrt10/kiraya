"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { shortDate } from "@/lib/money";
import { ChevronDown, X } from "lucide-react";
import { CombinedBillBreakdown } from "@/components/combined-bill-breakdown";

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
  const [confirmTarget,setConfirmTarget]=useState<{month:string;propertyId:string}|null>(null);
  const [readingTarget,setReadingTarget]=useState<{month:string;propertyId:string}|null>(null);
  const [propertyFilter,setPropertyFilter]=useState("");
  const [full,setFull]=useState<string[]>([]);
  const [leaseFilter,setLeaseFilter]=useState<string[]>([]);
  const [historyMonth,setHistoryMonth]=useState("");
  const leasePickerRef=useRef<HTMLDetailsElement>(null);
  useEffect(()=>{
    const closeOutside=(event:PointerEvent)=>{
      const picker=leasePickerRef.current;
      if(picker?.open&&event.target instanceof Node&&!picker.contains(event.target))picker.open=false;
    };
    const closeOnEscape=(event:KeyboardEvent)=>{
      const picker=leasePickerRef.current;
      if(event.key==="Escape"&&picker?.open){picker.open=false;picker.querySelector("summary")?.focus();}
    };
    document.addEventListener("pointerdown",closeOutside);
    document.addEventListener("keydown",closeOnEscape);
    return ()=>{document.removeEventListener("pointerdown",closeOutside);document.removeEventListener("keydown",closeOnEscape);};
  },[]);
  const relevant=leases.filter(l=>["active","ended"].includes(l.status));
  const forMonth=(m:string)=>relevant.filter(l=>l.start_date<=lastDay(m)&&(!l.end_date||l.end_date>=`${m}-01`));
  const closingDate=(l:Row,m:string)=>l.end_date&&l.end_date<=lastDay(m)?l.end_date:`${shiftMonth(m,1)}-01`;
  const closing=(l:Row,m:string)=>readings.find(r=>r.lease_id===l.id&&r.reading_type==="Electricity"&&r.billing_period===`${m}-01`&&!r.is_move_in&&r.reading_date===closingDate(l,m));
  const starting=(l:Row,m:string)=>l.start_date>=`${m}-01`
    ? readings.find(r=>r.lease_id===l.id&&r.reading_type==="Electricity"&&r.is_move_in&&r.reading_date===l.start_date)
    : readings.find(r=>r.lease_id===l.id&&r.reading_type==="Electricity"&&!r.is_move_in&&r.reading_date===`${m}-01`);
  const billed=(l:Row,m:string)=>charges.some(c=>c.lease_id===l.id&&c.period_start===`${m}-01`&&c.label==="Rent"&&c.status!=="void");
  const scoped=forMonth(month).filter(l=>!propertyFilter||l.property_id===propertyFilter).sort((a,b)=>String(units.find(u=>u.id===a.unit_id)?.label||"").localeCompare(String(units.find(u=>u.id===b.unit_id)?.label||""),"en",{numeric:true}));
  const earliest=relevant.map(l=>String(l.start_date).slice(0,7)).sort()[0]||month;
  const first=[earliest,month].sort()[0], last=[thisMonth,month].sort().at(-1)||thisMonth;
  const months:string[]=[];
  for(let m=first;m<=last;m=shiftMonth(m,1)){months.push(m);if(months.length>2400)break;}
  months.reverse();
  const unitLabel=(l:Row)=>units.find(u=>u.id===l.unit_id)?.label||"Unit";
  const propertyLabel=(l:Row)=>properties.find(p=>p.id===l.property_id)?.name||"Property";
  const tenantLabel=(l:Row)=>tenants.find(t=>t.id===l.tenant_id)?.name||"Tenant";
  const compareLabel=(a:unknown,b:unknown)=>String(a).localeCompare(String(b),"en",{numeric:true,sensitivity:"base"});
  const leaseOptions=[...relevant].sort((a,b)=>(a.status==="active"?0:1)-(b.status==="active"?0:1)
    ||compareLabel(propertyLabel(a),propertyLabel(b))||compareLabel(unitLabel(a),unitLabel(b))||compareLabel(tenantLabel(a),tenantLabel(b)));
  const billedCharges=charges.filter(c=>["due","paid"].includes(c.status)&&c.period_start&&relevant.some(l=>l.id===c.lease_id));
  const historyMonths=Array.from(new Set(billedCharges.map(c=>String(c.period_start).slice(0,7)))).sort().reverse();
  const selectedMonth=historyMonth||historyMonths[0]||"";
  const combined=leaseOptions.filter(l=>leaseFilter.includes(l.id)).flatMap(l=>{
    const items=billedCharges.filter(c=>c.lease_id===l.id&&String(c.period_start).slice(0,7)===selectedMonth);
    return items.length?[{lease:l,charges:items,unit:String(unitLabel(l)),tenant:String(tenantLabel(l)),property:String(propertyLabel(l))}]:[];
  }).sort((a,b)=>a.unit.localeCompare(b.unit,"en",{numeric:true})||a.tenant.localeCompare(b.tenant));
  const selectedLeases=leaseOptions.filter(l=>leaseFilter.includes(l.id));
  const graphData=selectedLeases.length?months.slice().reverse().filter(m=>m<thisMonth&&selectedLeases.some(l=>l.start_date<=lastDay(m)&&(!l.end_date||l.end_date>=`${m}-01`))).map(m=>{
    const occupied=selectedLeases.filter(l=>l.start_date<=lastDay(m)&&(!l.end_date||l.end_date>=`${m}-01`));
    const usages=occupied.flatMap(l=>{
      const start=starting(l,m),end=closing(l,m);
      const value=start&&end?Number(end.reading_value)-Number(start.reading_value):null;
      return value!==null&&value>=0?[value]:[];
    });
    return {month:m,value:usages.length?usages.reduce((a,b)=>a+b,0):null,complete:usages.length===occupied.length};
  }):[];
  const graphMax=Math.max(1,...graphData.map(d=>d.value??0));
  const consumption=(l:Row)=>{const start=starting(l,month),end=closing(l,month);return start&&end?Number(end.reading_value)-Number(start.reading_value):null;};
  const chartMax=Math.max(1,...scoped.map(l=>Math.max(0,consumption(l)??0)));
  const propertyOptions=properties.filter(p=>relevant.some(l=>l.property_id===p.id))
    .sort((a,b)=>String(a.name).localeCompare(String(b.name),"en",{numeric:true}));
  const propertyLeases=(m:string,id:string)=>forMonth(m).filter(l=>l.property_id===id);
  const statusRows=months.filter(m=>m<=thisMonth).flatMap(m=>propertyOptions
    .filter(p=>!propertyFilter||p.id===propertyFilter)
    .map(p=>({month:m,propertyId:String(p.id),propertyName:String(p.name),list:propertyLeases(m,p.id)}))
    .filter(row=>row.list.length));
  const readingLeases=readingTarget?propertyLeases(readingTarget.month,readingTarget.propertyId):[];
  function openReadings(m:string,id:string){
    if(m>=thisMonth)return;
    setValues({});setReadingTarget({month:m,propertyId:id});
  }
  function selectMonth(m:string){if(m)setMonth(m);}
  async function saveReadings(){
    if(!readingTarget||readingTarget.month>=thisMonth)return;
    const m=readingTarget.month;
    setBusy(true);
    try {
      const rows:Row[]=[];
      for(const l of readingLeases){const v=values[l.id];if(v===undefined||v==="")continue;
        const n=Number(v), start=starting(l,m);
        if(!Number.isFinite(n)||n<0)throw new Error(`Enter a valid reading for ${unitLabel(l)}.`);
        if(start&&n<Number(start.reading_value))throw new Error(`Closing reading for ${unitLabel(l)} is below its starting value.`);
        if(billed(l,m))throw new Error(`${unitLabel(l)} has already been billed for this month.`);
        rows.push({owner_id:ownerId,lease_id:l.id,reading_type:"Electricity",reading_value:n,reading_date:closingDate(l,m),billing_period:`${m}-01`,is_move_in:false});
      }
      if(!rows.length)throw new Error("Enter a closing reading first.");
      const {error}=await supabase.from("meter_readings").upsert(rows,{onConflict:"lease_id,reading_type,billing_period,is_move_in"});
      if(error)throw error;
      setValues({});setReadingTarget(null);await refresh();say("Property readings saved.");
    }catch(e){say(e instanceof Error?e.message:(e as {message?:string})?.message||"Could not save readings.");}finally{setBusy(false);}
  }
  const pending=(m:string,id:string)=>propertyLeases(m,id).filter(l=>!billed(l,m));
  function canBill(m:string,id:string){const list=pending(m,id);return m<thisMonth&&list.length>0&&list.every(l=>closing(l,m)&&starting(l,m));}
  function requestBill(m:string,id:string){
    if(!canBill(m,id))return;
    setFull([]);
    const partial=pending(m,id).some(l=>l.start_date>`${m}-01`||(l.end_date&&l.end_date<lastDay(m)));
    if(partial)setConfirmTarget({month:m,propertyId:id});else void generate(m,id,[]);
  }
  async function generate(m:string,id:string,fullIds:string[]){setBusy(true);try{
    const {error}=await supabase.rpc("generate_property_monthly_bills",{p_property_id:id,p_billing_month:`${m}-01`,p_full_month_lease_ids:fullIds});
    if(error)throw error;setConfirmTarget(null);await refresh();say(`Bills created for ${monthLabel(m)}.`);
  }catch(e){say(e instanceof Error?e.message:(e as {message?:string})?.message||"Could not create bills.");}finally{setBusy(false);}}
  const partial=confirmTarget?pending(confirmTarget.month,confirmTarget.propertyId).filter(l=>l.start_date>`${confirmTarget.month}-01`||(l.end_date&&l.end_date<lastDay(confirmTarget.month))):[];
  return <div className="space-y-5">
    <section className="surface overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 p-5 sm:px-6">
        <div><h2 className="font-display text-base font-extrabold">Monthly billing status</h2>
          <p className="mt-1 text-xs text-[#89938c]">Readings open when the billing month ends.</p></div>
        <label className="flex items-center gap-2 text-xs font-semibold text-[#68756d]">Property
          <select className="field w-auto" value={propertyFilter} onChange={e=>setPropertyFilter(e.target.value)}>
            <option value="">All properties</option>{propertyOptions.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      </div>
      <div className="max-h-[397px] overflow-auto"><table className="w-full min-w-[620px] text-left">
        <thead className="sticky top-0 z-10 border-y border-[#eff1ed] bg-[#fafbf9] text-[10px] font-bold uppercase tracking-wide text-[#89938c]">
          <tr><th className="px-5 py-3">Property</th><th className="px-4 py-3">Month / year</th><th className="px-4 py-3">Meter reading</th><th className="px-4 py-3">Billing status</th></tr>
        </thead>
        <tbody>{statusRows.map(({month:m,propertyId:id,propertyName,list})=>{
          const read=list.filter(l=>closing(l,m)).length,paid=list.filter(l=>billed(l,m)).length;
          return <tr key={`${id}-${m}`} className="h-[60px] border-b border-[#edf0eb] last:border-0">
            <td className="px-5 py-2 text-xs font-bold">{propertyName}</td>
            <td className="px-4 py-2 text-xs">{monthLabel(m)}</td>
            <td className="px-4 py-2"><button className="btn-light px-3 py-2 text-xs" disabled={busy||m>=thisMonth}
              title={m>=thisMonth?"Available on the first day of next month":"Open meter readings"}
              onClick={()=>openReadings(m,id)}>{read===list.length?"Done":read===0?"Pending":"Enter readings"} · {read}/{list.length}</button></td>
            <td className="px-4 py-2">{paid===list.length?<span className="text-xs font-bold text-[#36764e]">Billing is done</span>:
              canBill(m,id)?<button className="btn-primary px-3 py-2 text-xs" disabled={busy} onClick={()=>requestBill(m,id)}>Create bill</button>:
              <span className="text-xs text-[#89938c]">Pending</span>}</td>
          </tr>;
        })}</tbody>
      </table>{!statusRows.length&&<p className="p-5 text-xs text-[#89938c]">No occupied units for this property.</p>}</div>
    </section>
    <section className="surface">
      <div className="flex flex-wrap items-start justify-between gap-4 p-5 sm:px-6">
        <div><h2 className="font-display text-base font-extrabold">Bills & electricity usage</h2><p className="mt-1 text-xs text-[#89938c]">Select leases to view billed amounts and combined monthly consumption.</p></div>
        <div className="grid w-full items-start gap-3 sm:w-auto sm:grid-cols-[minmax(260px,360px)_auto]">
          <details ref={leasePickerRef} className="relative min-w-0 text-xs">
            <summary className="field flex w-full cursor-pointer items-center justify-between gap-2 list-none font-semibold">Leases · {leaseFilter.length? `${leaseFilter.length} selected`:"Select"}<ChevronDown size={15}/></summary>
            <div className="absolute left-0 top-full z-30 mt-1 w-full min-w-[min(260px,80vw)] rounded-xl border border-[#dfe7dd] bg-white p-3 shadow-lg">
              <div className="mb-2 flex justify-between gap-2"><button className="font-bold text-[#286848]" onClick={()=>{setLeaseFilter(leaseOptions.map(l=>String(l.id)));}}>Select all</button><button className="font-bold text-[#68756d]" onClick={()=>{setLeaseFilter([]);}}>Clear</button></div>
              <div className="max-h-48 overflow-y-auto overscroll-contain">{leaseOptions.map(l=><label key={l.id} className="flex cursor-pointer items-start gap-2 border-t border-[#edf0eb] py-2">
                <input type="checkbox" className="mt-0.5 accent-[#287653]" checked={leaseFilter.includes(l.id)} onChange={e=>{setLeaseFilter(prev=>e.target.checked?[...prev,l.id]:prev.filter(id=>id!==l.id));}}/>
                <span>{tenantLabel(l)} · {propertyLabel(l)} / {unitLabel(l)} · {l.status==="active"?"Active":"Inactive"}</span>
              </label>)}
              {!leaseOptions.length&&<p>No leases available.</p>}</div>
            </div>
          </details>
          <label className="flex items-center gap-2 text-xs font-semibold text-[#68756d]">Month
            <select className="field w-auto" value={selectedMonth} required disabled={!historyMonths.length} onChange={e=>setHistoryMonth(e.target.value)}>
              {!historyMonths.length&&<option value="">No billed months</option>}{historyMonths.map(m=><option key={m} value={m}>{monthLabel(m)}</option>)}
            </select>
          </label>
        </div>
      </div>
      <div className="grid gap-5 border-t border-[#e5ebe3] p-5 sm:px-6 lg:grid-cols-2">
        <div className="min-w-0">
          <h3 className="font-display text-sm font-extrabold">Billed image</h3>
          {!leaseFilter.length&&<p className="py-6 text-xs text-[#89938c]">Select one or more leases to view the billed image.</p>}
          {leaseFilter.length>0&&selectedMonth&&!combined.length&&<p className="py-6 text-xs text-[#89938c]">No bills for the selected leases in this month.</p>}
          {selectedMonth&&combined.length>0&&<CombinedBillBreakdown key={selectedMonth+leaseFilter.join(",")} bills={combined} readings={readings} period={selectedMonth}/>}
        </div>
        <div className="min-w-0 lg:border-l lg:border-[#e5ebe3] lg:pl-5">
          <h3 className="font-display text-sm font-extrabold">Monthly electricity consumption</h3>
          {selectedLeases.length?<>
            <p className="mt-1 text-xs text-[#89938c]">Combined usage for {[...new Set(selectedLeases.map(l=>String(unitLabel(l))))].join(", ")}</p>
            {graphData.length?<div className="mt-4 overflow-x-auto"><div className="flex min-w-max items-end gap-3 border-b border-[#e2e9e1] px-2 pb-2 pt-3">
              {graphData.map(d=><div key={d.month} className="flex w-[78px] flex-col items-center">
                <div className="flex h-[180px] w-full flex-col items-center justify-end" title={d.value===null?"Reading pending":`${d.value} kWh${d.complete?"":" · partial readings"}`}>
                  <span className="mb-1 text-[10px] font-bold text-[#526259]">{d.value===null?"Pending":`${d.value.toLocaleString("en-IN")}${d.complete?"":"*"}`}</span>
                  <div className="w-9 rounded-t-md" style={{height:d.value===null?"2px":`${Math.max(1,d.value/graphMax*82)}%`,background:d.value===null?"#e3e8e1":"#287653"}}/>
                </div>
                <span className="mt-2 text-[10px] text-[#68756d]">{new Intl.DateTimeFormat("en-IN",{month:"short",year:"2-digit"}).format(monthDate(d.month))}</span>
              </div>)}
            </div></div>:<p className="py-8 text-center text-xs text-[#89938c]">No completed months for these leases yet.</p>}
            {graphData.some(d=>d.value!==null&&!d.complete)&&<p className="mt-2 text-xs text-[#89938c]">* Partial total. Some leases are missing readings.</p>}
          </>:<p className="py-8 text-center text-xs text-[#89938c]">Select leases to view consumption.</p>}
        </div>
      </div>
    </section>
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
    {readingTarget&&<div className="fixed inset-0 z-40 grid place-items-center bg-black/40 p-4" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)setReadingTarget(null);}}>
      <section role="dialog" aria-modal="true" aria-label="Enter closing readings" className="surface flex max-h-[90vh] w-full max-w-xl flex-col p-5">
        <div className="flex items-start justify-between gap-3"><div><h3 className="font-display text-lg font-bold">Enter closing readings</h3>
          <p className="mt-1 text-xs text-[#89938c]">{properties.find(p=>p.id===readingTarget.propertyId)?.name} · {monthLabel(readingTarget.month)}</p></div>
          <button aria-label="Close readings" disabled={busy} onClick={()=>setReadingTarget(null)}><X size={18}/></button></div>
        <div className="mt-3 overflow-y-auto divide-y divide-[#edf0eb]">{readingLeases.map(l=>{
          const m=readingTarget.month,r=closing(l,m),start=starting(l,m),done=billed(l,m);
          return <div key={l.id} className="grid items-center gap-3 py-3 sm:grid-cols-[1fr_170px]"><div>
            <div className="text-xs font-bold">{unitLabel(l)} · {tenantLabel(l)}</div>
            <div className="mt-1 text-[11px] text-[#89938c]">Starting {start?Number(start.reading_value).toLocaleString("en-IN"):"missing"} · Closing {shortDate(closingDate(l,m))}{done?" · Billed":""}</div>
          </div><label className="text-[10px] text-[#89938c]">{r?"Saved closing reading":"Closing reading"}
            <input className="field mt-1" type="number" min="0" step="any" disabled={done||busy} value={values[l.id]??(r?String(r.reading_value):"")} onChange={e=>setValues({...values,[l.id]:e.target.value})}/></label></div>;
        })}</div>
        <div className="mt-3 flex justify-end"><button className="btn-primary" disabled={busy||!Object.values(values).some(v=>v!=="")} onClick={()=>void saveReadings()}>{busy?"Saving…":"Save all readings"}</button></div>
      </section>
    </div>}
    {confirmTarget&&<div className="fixed inset-0 z-40 grid place-items-center bg-black/40 p-4"><div className="surface w-full max-w-lg space-y-4 p-5">
      <h3 className="font-display text-lg font-bold">Partial month billing · {monthLabel(confirmTarget.month)}</h3>
      <p className="text-xs text-[#89938c]">Choose how to bill each partial lease. Proration uses a 30-day month.</p>
      {partial.map(l=><label key={l.id} className="flex items-center justify-between gap-3 border-t border-[#edf0eb] pt-3 text-xs"><span>{unitLabel(l)} · {tenantLabel(l)}</span>
        <select className="field w-auto" value={full.includes(l.id)?"full":"prorated"} onChange={e=>setFull(e.target.value==="full"?[...full,l.id]:full.filter(x=>x!==l.id))}>
          <option value="prorated">Prorate by days</option><option value="full">Charge full month</option></select></label>)}
      <div className="flex justify-end gap-2"><button className="btn-light" onClick={()=>setConfirmTarget(null)}>Cancel</button>
        <button className="btn-primary" disabled={busy} onClick={()=>void generate(confirmTarget.month,confirmTarget.propertyId,full)}>Generate bills</button></div>
    </div></div>}
  </div>;
}
function Status({done,empty,text}:{done:boolean;empty:boolean;text:string}) {return <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${done?"bg-[#eaf4ec] text-[#36764e]":"bg-[#fbf0dd] text-[#a07330]"}`}>{empty?"—":`${done?"Done":"Pending"} · ${text}`}</span>;}
