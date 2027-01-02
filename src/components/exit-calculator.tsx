"use client";

import { useMemo, useState } from "react";
import { Copy, Download, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { shortDate } from "@/lib/money";
import { dueMoney as money } from "@/components/due-breakdown";

type Row=Record<string,any>;
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");};
const round=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
const daysBetween=(a:string,b:string)=>Math.max(0,Math.round((Date.parse(b)-Date.parse(a))/86400000)+1);
const negative=(n:unknown)=>Number(n)>0?-Number(n):0;

function lines(s:Row):[string,string][] {
  const rows:[string,string][]=[
    ["Exit date",shortDate(s.exit_date)],
    ...(Number(s.rent_already_billed)>0?[["Rent already billed",money(s.rent_already_billed)] as [string,string]]:[]),
    ...(Number(s.rent_reduction)>0?[["Rent bill reduction",money(s.rent_reduction)] as [string,string]]:[]),
    ...(Number(s.rent_added)!==0?[["Rent",money(s.rent_added)] as [string,string]]:[]),
    ...(Number(s.previous_due)!==0?[["Previous due",money(s.previous_due)] as [string,string]]:[]),
    ...(Number(s.previous_reading)!==0?[["Previous meter reading",String(s.previous_reading)] as [string,string]]:[]),
    ...(Number(s.final_reading)!==0?[["Final meter reading",String(s.final_reading)] as [string,string]]:[]),
    ...(Number(s.final_reading)!==Number(s.previous_reading)?[["Units consumed",String(round(Number(s.final_reading)-Number(s.previous_reading)))] as [string,string]]:[]),
    ...(Number(s.electricity)!==0?[["Electricity",money(s.electricity)] as [string,string]]:[]),
    ...(Number(s.other_charges)!==0?[["Damage / cleaning / other",money(s.other_charges)] as [string,string]]:[]),
  ];
  if(Number(s.advance_credit)!==0)rows.push(["Previous balance",money(negative(s.advance_credit))]);
  if(Number(s.deposit_applied)!==0)rows.push(["Deposit",money(negative(s.deposit_applied))]);
  if(Number(s.outstanding)>0)rows.push(["Final Due",money(s.outstanding)]);
  if(Number(s.refund_due)>0)rows.push(["Final Refund",money(s.refund_due)]);
  return rows;
}

export function SettlementBreakdown({settlement:s,label,onClose,actions}:{settlement:Row;label:string;onClose:()=>void;actions?:React.ReactNode}) {
  const [message,setMessage]=useState("");
  function imageBlob():Promise<Blob> {
    const canvas=document.createElement("canvas"),rows=lines(s);
    canvas.width=900;canvas.height=180+rows.length*51+(s.notes?80:0);
    const c=canvas.getContext("2d");if(!c)return Promise.reject(new Error("Image unavailable"));
    c.fillStyle="#f4f6f1";c.fillRect(0,0,canvas.width,canvas.height);
    c.fillStyle="#174d39";c.font="bold 34px Arial";c.fillText("Kiraya · Exit settlement",36,49,828);
    c.font="20px Arial";c.fillText(label,36,80,828);
    rows.forEach(([k,v],i)=>{const y=105+i*51;c.fillStyle=i>=rows.length-2?"#dbeada":i%2?"#ffffff":"#e8efe6";c.fillRect(36,y,828,50);
      c.fillStyle="#20372d";c.font="20px Arial";c.textAlign="left";c.fillText(k,48,y+32,450);
      c.textAlign="right";c.fillText(v,850,y+32,330);});
    if(s.notes){c.textAlign="left";c.font="18px Arial";c.fillText("Remark · "+s.notes,36,135+rows.length*51,828);}
    return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error("Image unavailable")),"image/png"));
  }
  async function copy(){try{const blob=await imageBlob();await navigator.clipboard.write([new ClipboardItem({"image/png":blob})]);setMessage("Image copied.");}catch{setMessage("Copy is unavailable. Download the image instead.");}}
  async function saveImage(){try{const url=URL.createObjectURL(await imageBlob());const a=document.createElement("a");a.href=url;a.download="exit-settlement.png";a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);}catch{setMessage("Could not create the image.");}}
  return <div className="fixed inset-0 z-50 grid place-items-center bg-[#16251d]/45 p-4" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
    <section role="dialog" aria-modal="true" aria-label="Exit settlement" className="max-h-[90vh] w-full max-w-[480px] overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
      <div className="flex justify-between gap-3"><div><h2 className="font-display text-lg font-extrabold">Exit settlement</h2><p className="mt-1 text-xs text-[#78857c]">{label}</p></div><button aria-label="Close settlement" onClick={onClose}><X size={18}/></button></div>
      <div className="mt-4 divide-y divide-[#e4eae2] rounded-lg border border-[#e4eae2]">{lines(s).map(([k,v])=><div key={k} className="flex justify-between gap-3 p-2.5 text-xs"><span>{k}</span><strong>{v}</strong></div>)}</div>
      {s.notes&&<p className="mt-3 text-xs">Remark · {s.notes}</p>}
      <div className="mt-4 flex flex-wrap justify-end gap-2"><button className="btn-light" onClick={()=>void saveImage()}><Download size={15}/> Download image</button><button className="btn-primary" onClick={()=>void copy()}><Copy size={15}/> Copy as image</button></div>
      {actions&&<div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-[#e4eae2] pt-4">{actions}</div>}
      {message&&<p role="status" className="mt-2 text-xs">{message}</p>}
    </section></div>;
}

export function ExitCalculator({leases,tenants,units,properties,readings,charges,payments,deposits,initialLease,draft,onClose,onSaved}:{leases:Row[];tenants:Row[];units:Row[];properties:Row[];readings:Row[];charges:Row[];payments:Row[];deposits:Row[];initialLease?:string;draft?:Row|null;onClose:()=>void;onSaved:()=>Promise<void>}) {
  const supabase=useMemo(()=>createClient(),[]);
  const [leaseId,setLeaseId]=useState(draft?.lease_id||initialLease||"");
  const [date,setDate]=useState(draft?.inputs?.exit_date||today());
  const [daysOverride,setDaysOverride]=useState<string|null>(draft?String(draft.inputs?.days):null);
  const [final,setFinal]=useState(draft?String(draft.inputs?.final_reading??""):"");
  const [other,setOther]=useState(String(draft?.inputs?.other_charges??0));
  const [notes,setNotes]=useState(draft?.inputs?.notes||"");
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const lease=leases.find(l=>l.id===leaseId);
  const label=(l:Row)=>[tenants.find(t=>t.id===l.tenant_id)?.name||"Tenant",properties.find(p=>p.id===l.property_id)?.name||"Property",units.find(u=>u.id===l.unit_id)?.label||"Unit"].join(" · ");
  const defaultDays=lease&&date?daysBetween([String(lease.start_date),date.slice(0,7)+"-01"].sort().at(-1)!,date):0;
  const daysInput=daysOverride??String(defaultDays);
  const days=Number(daysInput);
  const rent=round(Number(lease?.monthly_rent||0)*Math.min(Math.max(days,0),30)/30);
  const previous=readings.filter(r=>r.lease_id===leaseId&&r.reading_type==="Electricity"&&r.reading_date<=date)
    .sort((a,b)=>String(b.reading_date).localeCompare(String(a.reading_date))||String(b.created_at).localeCompare(String(a.created_at)))[0];
  const rate=Number(units.find(u=>u.id===lease?.unit_id)?.electricity_rate||0);
  const leaseCharges=charges.filter(c=>c.lease_id===leaseId&&c.status!=="void");
  const billed=leaseCharges.filter(c=>c.label==="Rent"&&String(c.period_start).slice(0,7)===date.slice(0,7)).reduce((s,c)=>s+Number(c.amount),0);
  const reduction=Math.max(0,billed-Number(rent));
  const paidRent=leaseCharges.filter(c=>c.label==="Rent"&&String(c.period_start).slice(0,7)===date.slice(0,7)).reduce((s,c)=>s+Number(c.paid_amount||0),0);
  const paidExcess=Math.max(0,paidRent-Number(rent));
  const due=leaseCharges.filter(c=>c.status==="due").reduce((s,c)=>s+Math.max(0,Number(c.amount)-Number(c.paid_amount)),0)-Math.max(0,reduction-paidExcess);
  const held=Math.max(0,deposits.filter(d=>d.lease_id===leaseId).reduce((s,d)=>s+(d.transaction_type==="received"?1:-1)*Number(d.amount),0));
  const credit=Math.max(0,payments.filter(p=>p.lease_id===leaseId&&String(p.method).toLowerCase()!=="security deposit").reduce((s,p)=>s+Number(p.amount),0)-leaseCharges.reduce((s,c)=>s+Number(c.paid_amount||0)-Number(c.deposit_applied||0),0)+paidExcess);
  const rentAdded=Math.max(0,Number(rent)-billed),electric=round(Math.max(0,Number(final)-Number(previous?.reading_value||0))*rate);
  const total=Math.max(0,round(due+rentAdded+electric+Number(other)-credit));
  const appliedCredit=Math.min(credit,due+rentAdded+electric+Number(other));
  // Match the ledger's credit order before excluding exit-month rent from deposit use.
  const month=date.slice(0,7);
  const allocation=leaseCharges.map(c=>{
    const currentRent=c.label==="Rent"&&String(c.period_start).slice(0,7)===month;
    const amount=currentRent?Math.min(Number(c.amount),rent):Number(c.amount);
    return {period:String(c.period_start).slice(0,7),label:String(c.label),balance:Math.max(0,amount-Number(c.paid_amount||0))};
  });
  if(rentAdded>0)allocation.push({period:month,label:billed>0?"Exit rent":"Rent",balance:rentAdded});
  if(electric>0)allocation.push({period:month,label:"Exit electricity",balance:electric});
  if(Number(other)>0)allocation.push({period:month,label:"Exit deductions",balance:Number(other)});
  allocation.sort((a,b)=>a.period.localeCompare(b.period)||(a.label==="Rent"?0:1)-(b.label==="Rent"?0:1)||a.label.localeCompare(b.label));
  let remainingCredit=credit;
  const eligible=allocation.reduce((sum,c)=>{
    const used=Math.min(remainingCredit,c.balance);remainingCredit-=used;
    return sum+(c.period===month&&["Rent","Exit rent"].includes(c.label)?0:c.balance-used);
  },0);
  const depositApplied=Math.min(held,Math.max(0,round(eligible)));
  const refundDue=round(held-depositApplied),outstanding=round(total-depositApplied);
  const snapshot={exit_date:date,days,rent,rent_already_billed:billed,rent_reduction:reduction,rent_added:rentAdded,
    previous_due:due,previous_reading:Number(previous?.reading_value||0),final_reading:Number(final),
    electricity_rate:rate,electricity:electric,other_charges:Number(other),advance_credit:appliedCredit,
    deposit_held:held,deposit_applied:depositApplied,refund_due:refundDue,outstanding,notes};
  async function submit(e:React.FormEvent<HTMLFormElement>){e.preventDefault();setError("");
    if(!lease||!previous||final===""||Number(final)<Number(previous.reading_value)||!Number.isInteger(days)||days<1||days>31){setError("Enter valid rent days and a final reading.");return;}
    setSaving(true);
    try{const {error}=await supabase.rpc("save_exit_settlement",{p_id:draft?.id||null,p_lease_id:leaseId,p_inputs:{exit_date:date,days,rent,final_reading:Number(final),other_charges:Number(other),notes},p_preview:snapshot});
      if(error)throw new Error(error.message);await onSaved();
    }catch(e){setError(e instanceof Error?e.message:"Could not save the settlement.");}finally{setSaving(false);}
  }
  return <div className="fixed inset-0 z-40 grid place-items-center bg-[#16251d]/45 p-4" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
    <form onSubmit={submit} className="max-h-[90vh] w-full max-w-[520px] space-y-4 overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
      <div className="flex justify-between"><h2 className="font-display text-lg font-extrabold">Exit calculation</h2><button type="button" aria-label="Close" onClick={onClose}><X size={18}/></button></div>
      <div><label className="label">Lease</label><select className="field" required disabled={!!draft} value={leaseId} onChange={e=>{setLeaseId(e.target.value);setDaysOverride(null);setFinal("");}}><option value="">Choose a lease</option>{leases.filter(l=>l.status==="active").map(l=><option key={l.id} value={l.id}>{label(l)}</option>)}</select></div>
      <div><label className="label">Move-out date</label><input className="field" type="date" required min={lease?.start_date} value={date} onChange={e=>{setDate(e.target.value);setDaysOverride(null);setFinal("");}}/></div>
      {lease&&<><div className="grid grid-cols-2 gap-3"><div><label className="label">Rent days</label><input className="field" type="number" min="1" max="31" step="1" required value={daysInput} onChange={e=>setDaysOverride(e.target.value)}/></div><div><label className="label">Rent for period (₹)</label><div className="field">{money(rent)}</div></div></div>
      <p className="text-xs text-[#78857c]">Edit rent days to recalculate rent on a 30-day basis.</p>
      {billed>0&&<p className="text-xs text-[#a07330]">{money(billed)} rent is already billed this month. Closing the lease adjusts that bill to the exit rent. Any excess payment becomes available credit.</p>}
      <div><label className="label">Final electricity meter reading</label><input className="field" type="number" min={Number(previous?.reading_value||0)} step="0.01" required value={final} onChange={e=>setFinal(e.target.value)}/><p className="mt-1 text-xs text-[#78857c]">{previous?"Previous reading "+previous.reading_value+" · "+money(rate)+"/unit":"No previous reading found."}</p></div>
      <div><label className="label">Damage / cleaning / other charges (₹)</label><input className="field" type="number" min="0" step="0.01" required value={other} onChange={e=>setOther(e.target.value)}/></div>
      <div><label className="label">Remark</label><textarea className="field" value={notes} onChange={e=>setNotes(e.target.value)}/></div>
      {final!==""&&previous&&<div className="rounded-xl bg-[#f3f6f0] p-3 text-xs"><div className="font-bold">Settlement preview</div>{[["Rent",rentAdded],["Electricity",electric],["Other charges",Number(other)],["Previous due",due],["Previous balance",negative(appliedCredit)],["Deposit",negative(depositApplied)],["Final Due",outstanding],["Final Refund",refundDue]].filter(([,v])=>Number(v)!==0).map(([k,v])=><div key={k} className="mt-2 flex justify-between"><span>{k}</span><strong>{money(Number(v))}</strong></div>)}</div>}</>}
      {error&&<p role="alert" className="text-xs text-red-700">{error}</p>}
      <button className="btn-primary w-full" disabled={saving||!lease||!previous||final===""}>{saving?"Saving…":"Save settlement"}</button>
    </form></div>;
}
