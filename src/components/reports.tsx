"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { CombinedBillBreakdown } from "@/components/combined-bill-breakdown";

type Row=Record<string,any>;
type Cell=string|number;
const monthOf=(value:unknown)=>String(value||"").slice(0,7);
const csvCell=(value:unknown)=>{
  let s=String(value??"");
  if(/^[=+@\t\r]/.test(s))s="'"+s;
  return '"'+s.replace(/"/g,'""')+'"';
};
function downloadCsv(name:string,headers:string[],rows:Cell[][]){
  const blob=new Blob(["\ufeff"+[headers,...rows].map(r=>r.map(csvCell).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"});
  const url=URL.createObjectURL(blob),a=document.createElement("a");
  a.href=url;a.download=name;a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function StatementTable({headers,rows,footer,empty}:{headers:string[];rows:Cell[][];footer?:Cell[];empty:string}){
  if(!rows.length)return <p className="p-6 text-xs text-[#89938c]">{empty}</p>;
  return <div className="overflow-x-auto"><table className="w-full min-w-max text-left">
    <thead className="border-y border-[#dce5dc] bg-[#eaf2ec] text-[10px] font-bold uppercase tracking-wide text-[#526b5a]">
      <tr>{headers.map(h=><th key={h} className="px-4 py-3">{h}</th>)}</tr>
    </thead>
    <tbody>{rows.map((r,i)=><tr key={i} className="border-b border-[#edf0eb] text-xs">
      {r.map((v,j)=><td key={j} className={`px-4 py-3 ${j===0?"font-semibold text-[#355b45]":"text-[#526259]"}`}>{typeof v==="number"?v.toLocaleString("en-IN",{maximumFractionDigits:2}):v}</td>)}
    </tr>)}</tbody>
    {footer&&<tfoot className="bg-[#eaf2ec] text-xs font-bold text-[#28563d]"><tr>{footer.map((v,j)=><td key={j} className="px-4 py-3">{typeof v==="number"?v.toLocaleString("en-IN",{maximumFractionDigits:2}):v}</td>)}</tr></tfoot>}
  </table></div>;
}

export function Reports({leases,units,properties,tenants,charges,payments,deposits,exits,readings}:{
  leases:Row[];units:Row[];properties:Row[];tenants:Row[];charges:Row[];payments:Row[];deposits:Row[];exits:Row[];readings:Row[];
}){
  const [report,setReport]=useState<"payments"|"meters"|"bills">("payments");
  const [property,setProperty]=useState("");
  const [leaseStatus,setLeaseStatus]=useState<"active"|"ended">("active");
  const [lease,setLease]=useState("");
  const [billMonth,setBillMonth]=useState("");
  const now=new Date();
  const previousMonth=new Date(now.getFullYear(),now.getMonth()-1,1);
  const defaultMonth=`${previousMonth.getFullYear()}-${String(previousMonth.getMonth()+1).padStart(2,"0")}`;
  const selectedMonth=billMonth||defaultMonth;
  const leaseBills=charges.filter(c=>c.lease_id===lease&&["due","paid"].includes(c.status)&&c.period_start);
  const billMonths=Array.from(new Set([defaultMonth,...leaseBills.map(c=>monthOf(c.period_start))])).sort().reverse();
  const imageCharges=leaseBills.filter(c=>monthOf(c.period_start)===selectedMonth);
  const unitLabel=(l:Row)=>String(units.find(u=>u.id===l.unit_id)?.label||"Unit");
  const tenantLabel=(l:Row)=>String(tenants.find(t=>t.id===l.tenant_id)?.name||"Tenant");
  const compare=(a:string,b:string)=>a.localeCompare(b,"en",{numeric:true,sensitivity:"base"});
  const scopedLeases=leases.filter(l=>l.property_id===property&&l.status===leaseStatus)
    .sort((a,b)=>compare(unitLabel(a),unitLabel(b))||compare(tenantLabel(a),tenantLabel(b)));
  const selected=scopedLeases.find(l=>l.id===lease);
  const billHeaders=["Date","Bill month","Bills","Payments","Method","Dues"];
  const meterHeaders=["Month","Reading","Consumption (kWh)"];
  const events:{date:string;period:string;bill:number;payment:number;method:string;order:number}[]=[];
  if(selected){
    // Exit deductions are recorded in the deposit ledger, including for older
    // settlements whose charge-level deposit_applied field is zero.
    const exitDeductions=deposits.filter(d=>d.lease_id===lease&&d.transaction_type==="deduction"&&
      String(d.notes||"").trim().toLowerCase()==="applied to exit settlement"&&d.transaction_date);
    let duplicateApplied=exitDeductions.reduce((sum,d)=>sum+Number(d.amount||0),0);
    const billDates=new Map<string,{date:string;period:string;amount:number;deposit:number;final:boolean}>();
    const leaseCharges=charges.filter(c=>c.lease_id===lease&&["due","paid"].includes(c.status))
      .sort((a,b)=>String(a.period_start).localeCompare(String(b.period_start)));
    for(const c of leaseCharges){
      const period=monthOf(c.period_start);
      if(!/^\d{4}-\d{2}$/.test(period))continue;
      const [year,month]=period.split("-").map(Number);
      const nextMonth=new Date(Date.UTC(year,month,1)).toISOString().slice(0,10);
      const exitCharge=String(c.label||"").toLowerCase().startsWith("exit ")||
        (!!selected.end_date&&c.period_end===selected.end_date&&c.due_date===selected.end_date);
      const date=exitCharge?String(c.due_date||c.period_end||nextMonth).slice(0,10):nextMonth;
      const key=`${date}-${period}`;
      const group=billDates.get(key)||{date,period,amount:0,deposit:0,final:false};
      const applied=Number(c.deposit_applied||0);
      const overlap=Math.min(applied,duplicateApplied);
      duplicateApplied-=overlap;
      group.final=group.final||exitCharge;group.amount+=Number(c.amount||0);group.deposit+=applied-overlap;billDates.set(key,group);
    }
    for(const g of billDates.values()){
      events.push({date:g.date,period:g.period,bill:g.amount,payment:0,method:g.final?"Final bill":"—",order:0});
      if(g.deposit>0)events.push({date:g.date,period:"",bill:0,payment:g.deposit,method:"Deposit applied",order:1});
    }
    for(const d of exitDeductions){
      events.push({date:String(d.transaction_date).slice(0,10),period:"",bill:0,payment:Number(d.amount||0),method:"Deposit applied",order:1});
    }
    for(const p of payments.filter(p=>p.lease_id===lease&&String(p.method).toLowerCase()!=="security deposit")){
      if(p.paid_on)events.push({date:String(p.paid_on).slice(0,10),period:"",bill:0,payment:Number(p.amount||0),method:String(p.method||"—"),order:2});
    }
  }
  events.sort((a,b)=>a.date.localeCompare(b.date)||a.order-b.order);
  let balance=0,totalBills=0,totalPayments=0;
  const billRows:Cell[][]=events.map(e=>{
    totalBills+=e.bill;totalPayments+=e.payment;balance=Math.round((balance+e.bill-e.payment)*100)/100;
    return [e.date,e.period?e.period.replace("-","/"):"—",e.bill||"—",e.payment||"—",e.method,balance||"—"];
  });
  const meterEntries:{date:string;cells:Cell[]}[]=[];
  if(selected){
    const finalExits=exits.filter(e=>e.lease_id===lease&&e.state==="closed"&&e.exit_date&&
      e.settlement?.final_reading!==null&&e.settlement?.final_reading!==undefined);
    const records=readings.filter(r=>r.lease_id===lease&&r.reading_type==="Electricity");
    for(const r of records){
      const date=String(r.reading_date).slice(0,10);
      if(finalExits.some(e=>String(e.exit_date).slice(0,10)===date&&Number(e.settlement.final_reading)===Number(r.reading_value)))continue;
      if(r.is_move_in){meterEntries.push({date,cells:[`Initial · ${date}`,Number(r.reading_value),0]});continue;}
      const period=monthOf(r.billing_period);
      if(!period)continue;
      const start=readings.find(x=>x.lease_id===lease&&x.reading_type==="Electricity"&&
        (monthOf(selected.start_date)===period?x.is_move_in&&x.reading_date===selected.start_date:!x.is_move_in&&x.reading_date===`${period}-01`));
      const usage=start?Number(r.reading_value)-Number(start.reading_value):null;
      meterEntries.push({date,cells:[period.replace("-","/"),Number(r.reading_value),usage!==null&&usage>=0?usage:"—"]});
    }
    for(const e of finalExits){
      const date=String(e.exit_date).slice(0,10),final=Number(e.settlement.final_reading);
      const previous=e.settlement.previous_reading;
      const usage=previous!==null&&previous!==undefined?final-Number(previous):null;
      meterEntries.push({date,cells:[`Final · ${date}`,final,usage!==null&&usage>=0?usage:"—"]});
    }
  }
  const meterRows=meterEntries.sort((a,b)=>a.date.localeCompare(b.date)).map(e=>e.cells);
  const consumptionBars=meterRows.filter(r=>typeof r[2]==="number"&&!String(r[0]).startsWith("Initial"));
  const maxConsumption=Math.max(1,...consumptionBars.map(r=>Number(r[2])));
  const isBills=report==="payments";
  const headers=isBills?billHeaders:meterHeaders,rows=isBills?billRows:meterRows;
  const footer:Cell[]|undefined=isBills&&billRows.length?["Total","",totalBills,totalPayments,"",balance]:undefined;
  return <div className="space-y-5">
    <section className="surface p-5">
      <div className="flex flex-wrap gap-2">
        <button className={isBills?"btn-primary":"btn-light"} onClick={()=>setReport("payments")}>Bill payment statement</button>
        <button className={report==="meters"?"btn-primary":"btn-light"} onClick={()=>setReport("meters")}>Meter reading statement</button>
        <button className={report==="bills"?"btn-primary":"btn-light"} onClick={()=>setReport("bills")}>Bills</button>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <label className="text-xs font-semibold text-[#68756d]">Property
          <select className="field mt-1" value={property} onChange={e=>{setProperty(e.target.value);setLease("");setBillMonth("");}}>
            <option value="">Select a property</option>{[...properties].sort((a,b)=>compare(String(a.name),String(b.name))).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-[#68756d]">Active/Inactive
          <select className="field mt-1" value={leaseStatus} disabled={!property} onChange={e=>{setLeaseStatus(e.target.value as "active"|"ended");setLease("");setBillMonth("");}}>
            <option value="active">Active</option><option value="ended">Inactive</option>
          </select>
        </label>
        <label className="text-xs font-semibold text-[#68756d]">Lease
          <select className="field mt-1" value={lease} disabled={!property} onChange={e=>{setLease(e.target.value);setBillMonth("");}}>
            <option value="">Select a lease</option>{scopedLeases.map(l=><option key={l.id} value={l.id}>{unitLabel(l)} · {tenantLabel(l)}</option>)}
          </select>
        </label>
        {report==="bills"&&<label className="text-xs font-semibold text-[#68756d]">Month
          <select className="field mt-1" value={selectedMonth} disabled={!selected} required onChange={e=>setBillMonth(e.target.value)}>
            {billMonths.map(m=><option key={m} value={m}>{new Intl.DateTimeFormat("en-IN",{month:"long",year:"numeric"}).format(new Date(`${m}-01T00:00:00`))}</option>)}
          </select>
        </label>}
      </div>
    </section>
    {!selected?<p className="surface p-6 text-xs text-[#89938c]">Select a property and lease to view the report.</p>:
      report==="bills"?<section className="surface">
        <div className="px-5 pt-5"><h2 className="font-display text-base font-extrabold">Bills</h2>
          <p className="mt-1 text-xs text-[#89938c]">{tenantLabel(selected)} · {properties.find(p=>p.id===property)?.name} / {unitLabel(selected)} · {selectedMonth.replace("-","/")}</p></div>
        {imageCharges.length?<CombinedBillBreakdown key={lease+selectedMonth} bills={[{lease:selected,charges:imageCharges,unit:unitLabel(selected),tenant:tenantLabel(selected),property:String(properties.find(p=>p.id===property)?.name||"Property")}]} readings={readings} period={selectedMonth}/>:
          <p className="p-5 text-xs text-[#89938c]">No bills recorded for this lease in the selected month.</p>}
      </section>:
      <><section className="surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 p-5">
          <div><h2 className="font-display text-base font-extrabold">{isBills?"Bill payment statement":"Meter reading statement"}</h2>
            <p className="mt-1 text-xs text-[#89938c]">{tenantLabel(selected)} · {properties.find(p=>p.id===property)?.name} / {unitLabel(selected)} · Since inception</p></div>
          <button className="btn-light" disabled={!rows.length} onClick={()=>downloadCsv(`kiraya-${isBills?"bill-payment":"meter"}-statement.csv`,headers,footer?[...rows,footer]:rows)}><Download size={15}/> CSV</button>
        </div>
        <StatementTable headers={headers} rows={rows} footer={footer} empty={isBills?"No bills or payments recorded for this lease.":"No meter readings recorded for this lease."}/>
        {isBills&&<p className="p-4 text-xs text-[#89938c]">Dues are the running balance. A negative balance indicates an advance.</p>}
      </section>
      {!isBills&&<section className="surface p-5 sm:p-6">
        <h2 className="font-display text-base font-extrabold">Electricity consumption</h2>
        <p className="mt-1 text-xs text-[#89938c]">Consumption in kWh for each recorded period.</p>
        {consumptionBars.length?<div className="mt-4 overflow-x-auto">
          <div className="flex min-w-max items-end gap-4 border-b border-[#dce5dc] px-2 pb-3 pt-3">
            {consumptionBars.map((r,i)=><div key={i} className="flex w-[92px] flex-col items-center">
              <div className="flex h-[170px] w-full flex-col items-center justify-end" title={`${r[0]} · ${r[2]} kWh`}>
                <span className="mb-1 text-xs font-bold text-[#526259]">{Number(r[2]).toLocaleString("en-IN")}</span>
                <div className="w-10 rounded-t-md bg-[#287653]" style={{height:`${Math.max(1,Number(r[2])/maxConsumption*82)}%`}}/>
              </div>
              <span className="mt-2 text-center text-[10px] text-[#68756d]">{r[0]}</span>
            </div>)}
          </div>
        </div>:<p className="py-8 text-center text-xs text-[#89938c]">No consumption readings available.</p>}
      </section>}
      </>}
  </div>;
}
