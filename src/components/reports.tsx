"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { money, shortDate } from "@/lib/money";

type Row=Record<string,any>;
const monthOf=(value:unknown)=>String(value||"").slice(0,7);
const monthLabel=(m:string)=>new Intl.DateTimeFormat("en-IN",{month:"short",year:"numeric"}).format(new Date(`${m}-01T00:00:00`));
const csvCell=(value:unknown)=>{
  let s=String(value??"");
  if(/^[=+@\t\r]/.test(s))s="'"+s;
  return '"'+s.replace(/"/g,'""')+'"';
};
function downloadCsv(name:string,headers:string[],rows:(string|number)[][]){
  const blob=new Blob(["\ufeff"+[headers,...rows].map(r=>r.map(csvCell).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"});
  const url=URL.createObjectURL(blob),a=document.createElement("a");
  a.href=url;a.download=name;a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function StatementTable({headers,rows,empty}:{headers:string[];rows:(string|number)[][];empty:string}){
  if(!rows.length)return <p className="p-6 text-xs text-[#89938c]">{empty}</p>;
  return <div className="overflow-x-auto"><table className="w-full min-w-max text-left">
    <thead className="border-y border-[#eff1ed] bg-[#fafbf9] text-[10px] font-bold uppercase tracking-wide text-[#89938c]">
      <tr>{headers.map(h=><th key={h} className="px-4 py-3">{h}</th>)}</tr>
    </thead>
    <tbody>{rows.map((r,i)=><tr key={i} className="border-b border-[#edf0eb] text-xs last:border-0">
      {r.map((v,j)=><td key={j} className="px-4 py-3 text-[#526259]">{v}</td>)}
    </tr>)}</tbody>
  </table></div>;
}
export function Reports({leases,units,properties,tenants,charges,payments,readings}:{
  leases:Row[];units:Row[];properties:Row[];tenants:Row[];charges:Row[];payments:Row[];readings:Row[];
}){
  const [report,setReport]=useState<"bills"|"meters">("bills");
  const [property,setProperty]=useState("");
  const [lease,setLease]=useState("");
  const [month,setMonth]=useState("");
  const leaseLabel=(l:Row)=>[tenants.find(t=>t.id===l.tenant_id)?.name||"Tenant",
    properties.find(p=>p.id===l.property_id)?.name||"Property",units.find(u=>u.id===l.unit_id)?.label||"Unit"].join(" · ");
  const scopedLeases=leases.filter(l=>!property||l.property_id===property).sort((a,b)=>leaseLabel(a).localeCompare(leaseLabel(b),"en",{numeric:true}));
  const allowed=new Set(scopedLeases.filter(l=>!lease||l.id===lease).map(l=>l.id));
  const labelFor=(id:string)=>{const l=leases.find(x=>x.id===id);return l?leaseLabel(l):"Unknown lease";};
  const billMap=new Map<string,{leaseId:string;period:string;items:Row[]}>();
  for(const c of charges){
    const period=monthOf(c.period_start);
    if(!allowed.has(c.lease_id)||!["due","paid"].includes(c.status)||!period||(month&&period!==month))continue;
    const key=`${c.lease_id}-${period}`;
    const group: {leaseId:string;period:string;items:Row[]}=billMap.get(key)||{leaseId:c.lease_id,period,items:[]};
    group.items.push(c);billMap.set(key,group);
  }
  const billRows=[...billMap.values()].sort((a,b)=>b.period.localeCompare(a.period)||labelFor(a.leaseId).localeCompare(labelFor(b.leaseId))).map(g=>{
    const billed=g.items.reduce((s,c)=>s+Number(c.amount||0),0);
    const paid=g.items.reduce((s,c)=>s+Number(c.paid_amount||0),0);
    const credit=g.items.reduce((s,c)=>s+Number(c.credit_applied||0),0);
    const deposit=g.items.reduce((s,c)=>s+Number(c.deposit_applied||0),0);
    return [monthLabel(g.period),labelFor(g.leaseId),money(billed),money(Math.max(0,paid-credit-deposit)),money(credit),money(deposit),money(Math.max(0,billed-paid))];
  });
  const paymentRows=payments.filter(p=>(allowed.has(p.lease_id)||(!p.lease_id&&!property&&!lease))&&String(p.method).toLowerCase()!=="security deposit"&&(!month||monthOf(p.paid_on)===month))
    .sort((a,b)=>String(b.paid_on).localeCompare(String(a.paid_on))).map(p=>[shortDate(p.paid_on),p.lease_id?labelFor(p.lease_id):`${tenants.find(t=>t.id===p.tenant_id)?.name||"Tenant"} · No lease`,p.method||"—",p.reference||"—",money(Number(p.amount||0))]);
  const meterRows=readings.filter(r=>allowed.has(r.lease_id)&&r.reading_type==="Electricity"&&!r.is_move_in&&(!month||monthOf(r.billing_period)===month))
    .sort((a,b)=>String(b.billing_period).localeCompare(String(a.billing_period))||labelFor(a.lease_id).localeCompare(labelFor(b.lease_id))).map(r=>{
      const l=leases.find(x=>x.id===r.lease_id),period=monthOf(r.billing_period);
      const start=readings.find(x=>x.lease_id===r.lease_id&&x.reading_type==="Electricity"&&
        (monthOf(l?.start_date)===period?x.is_move_in&&x.reading_date===l?.start_date:!x.is_move_in&&x.reading_date===`${period}-01`));
      const usage=start?Number(r.reading_value)-Number(start.reading_value):null;
      return [period?monthLabel(period):"—",labelFor(r.lease_id),start?Number(start.reading_value):"—",Number(r.reading_value),usage!==null&&usage>=0?usage:"—",shortDate(r.reading_date)];
    });
  const billHeaders=["Bill month","Lease","Billed","Payment applied","Credit applied","Deposit applied","Outstanding"];
  const paymentHeaders=["Payment date","Lease","Method","Reference","Amount"];
  const meterHeaders=["Billing month","Lease","Starting reading","Closing reading","Consumption (kWh)","Reading date"];
  return <div className="space-y-5">
    <section className="surface p-5">
      <div className="flex flex-wrap gap-2">
        <button className={report==="bills"?"btn-primary":"btn-light"} onClick={()=>setReport("bills")}>Bill payment statement</button>
        <button className={report==="meters"?"btn-primary":"btn-light"} onClick={()=>setReport("meters")}>Meter reading statement</button>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <label className="text-xs font-semibold text-[#68756d]">Property
          <select className="field mt-1" value={property} onChange={e=>{setProperty(e.target.value);setLease("");}}>
            <option value="">All properties</option>{[...properties].sort((a,b)=>String(a.name).localeCompare(String(b.name))).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-[#68756d]">Lease
          <select className="field mt-1" value={lease} onChange={e=>setLease(e.target.value)}>
            <option value="">All leases</option>{scopedLeases.map(l=><option key={l.id} value={l.id}>{leaseLabel(l)}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-[#68756d]">Month
          <input className="field mt-1" type="month" value={month} onChange={e=>setMonth(e.target.value)}/>
          {month&&<button className="mt-1 text-[#286848] underline" onClick={()=>setMonth("")}>Clear month</button>}
        </label>
      </div>
    </section>
    {report==="bills"?<>
      <section className="surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 p-5"><h2 className="font-display text-base font-extrabold">Bill payment statement</h2>
          <button className="btn-light" onClick={()=>downloadCsv("kiraya-bill-statement.csv",billHeaders,billRows)} disabled={!billRows.length}><Download size={15}/> CSV</button></div>
        <StatementTable headers={billHeaders} rows={billRows} empty="No bills match these filters."/>
      </section>
      <section className="surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 p-5"><div><h2 className="font-display text-base font-extrabold">Payments received</h2>
          <p className="mt-1 text-xs text-[#89938c]">Filtered by payment date.</p></div>
          <button className="btn-light" disabled={!paymentRows.length} onClick={()=>downloadCsv("kiraya-payments.csv",paymentHeaders,paymentRows)}><Download size={15}/> CSV</button></div>
        <StatementTable headers={paymentHeaders} rows={paymentRows} empty="No payments match these filters."/>
      </section>
    </>:<section className="surface overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 p-5"><h2 className="font-display text-base font-extrabold">Meter reading statement</h2>
        <button className="btn-light" disabled={!meterRows.length} onClick={()=>downloadCsv("kiraya-meter-statement.csv",meterHeaders,meterRows)}><Download size={15}/> CSV</button></div>
      <StatementTable headers={meterHeaders} rows={meterRows} empty="No closing readings match these filters."/>
    </section>}
  </div>;
}
