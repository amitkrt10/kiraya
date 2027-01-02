"use client";

import { useEffect, useState } from "react";
import { Copy, Download, X } from "lucide-react";

type Row = Record<string, any>;
export const dueBalance = (charge:Row) => Math.max(0, Number(charge.amount || 0) - Number(charge.paid_amount || 0));
export const dueMoney = (amount:number) => new Intl.NumberFormat("en-IN", {style:"currency",currency:"INR",maximumFractionDigits:2}).format(amount);
const numberText=(value:number|null)=>value===null?"—":value.toLocaleString("en-IN",{maximumFractionDigits:2});
export const dateText=(date:string|undefined)=>{if(!date)return "—";const [y,m,d]=date.slice(0,10).split("-");return `${Number(d)}-${Number(m)}-${y}`;};

export function getBreakdownData(lease:Row,charges:Row[],readings:Row[],billPeriod?:string) {
  const unpaid=charges.filter(c=>c.status==="due"&&dueBalance(c)>0);
  const period=billPeriod||charges.filter(c=>["due","paid"].includes(c.status)).map(c=>String(c.period_start).slice(0,7)).sort().at(-1)||"";
  const current=charges.filter(c=>["due","paid"].includes(c.status)&&String(c.period_start).slice(0,7)===period&&(!!billPeriod||dueBalance(c)>0||Number(c.credit_applied||0)>0));
  const previous=unpaid.filter(c=>String(c.period_start).slice(0,7)<period).reduce((sum,c)=>sum+dueBalance(c),0);
  const grouped=new Map<string,number>();
  for(const c of current){const label=String(c.label||"Charge");grouped.set(label,(grouped.get(label)||0)+(billPeriod?Number(c.amount||0):dueBalance(c)+Number(c.credit_applied||0)));}
  const lines=[...grouped.entries()].sort((a,b)=>["Rent","Electricity","Maintenance"].indexOf(a[0])-["Rent","Electricity","Maintenance"].indexOf(b[0]));
  const credit=current.reduce((sum,c)=>sum+Number(c.credit_applied||0),0);
  if(credit>0)lines.push(["Previous Balance",-credit]);
  const deposit= billPeriod?current.reduce((sum,c)=>sum+Number(c.deposit_applied||0),0):0;
  const paid= billPeriod?current.reduce((sum,c)=>sum+Math.max(0,Number(c.paid_amount||0)-Number(c.credit_applied||0)-Number(c.deposit_applied||0)),0):0;
  if(paid>0)lines.push(["Payments applied",-paid]);
  if(deposit>0)lines.push(["Deposit applied",-deposit]);
  if(previous>0)lines.push(["Previous due",previous]);
  const total=unpaid.filter(c=>String(c.period_start).slice(0,7)<=period).reduce((sum,c)=>sum+dueBalance(c),0);
  const meter=readings.find(r=>r.lease_id===lease.id&&r.reading_type==="Electricity"&&!r.is_move_in&&String(r.billing_period).slice(0,7)===period);
  const prior=readings.find(r=>r.lease_id===lease.id&&r.reading_type==="Electricity"&&(String(lease.start_date).slice(0,7)===period?r.is_move_in&&r.reading_date===lease.start_date:!r.is_move_in&&r.reading_date===`${period}-01`));
  const currentReading=meter?Number(meter.reading_value):null, previousReading=prior?Number(prior.reading_value):null;
  const usage=currentReading!==null&&previousReading!==null?currentReading-previousReading:null;
  const meterLines:[string,string][]=[["Current reading",numberText(currentReading)],["Previous reading",numberText(previousReading)],["Units consumed",numberText(usage)]];
  const dueDate=charges.filter(c=>String(c.period_start).slice(0,7)===period&&["due","paid"].includes(c.status)).map(c=>String(c.due_date||"")).filter(Boolean).sort()[0];
  const periodLabel=period.replace("-","/");
  return {period,periodLabel,lines,total,meterLines,dueDate,previous};
}

export function DueBreakdown({tenant,unit,property,lease,charges,readings,billPeriod,onClose}:{tenant:string;unit:string;property:string;lease:Row;charges:Row[];readings:Row[];billPeriod?:string;onClose:()=>void}) {
  const [message,setMessage]=useState("");
  const {period,periodLabel,lines,total,meterLines,dueDate,previous}=getBreakdownData(lease,charges,readings,billPeriod);
  useEffect(()=>{const onKey=(e:KeyboardEvent)=>{if(e.key==="Escape")onClose();};window.addEventListener("keydown",onKey);return ()=>window.removeEventListener("keydown",onKey);},[onClose]);
  function makeImage():Promise<Blob> {
    const canvas=document.createElement("canvas");const ctx=canvas.getContext("2d");
    if(!ctx)return Promise.reject(new Error("Image creation is unavailable."));
    const width=850,pad=36,rowHeight=68,headerHeight=106,sectionGap=26;
    canvas.width=width;canvas.height=headerHeight+(lines.length+2)*rowHeight+sectionGap+(meterLines.length+1)*rowHeight+100;
    ctx.fillStyle="#f4f6f1";ctx.fillRect(0,0,width,canvas.height);ctx.textBaseline="middle";
    ctx.fillStyle="#174d39";ctx.font="bold 39px Arial";ctx.textAlign="center";ctx.fillText(`Total = ${dueMoney(total)}`,width/2,48,width-pad*2);
    const drawRow=(y:number,left:string,right:string,bg:string,fg:string,bold=false)=>{
      const half=(width-pad*2)/2;ctx.fillStyle=bg;ctx.fillRect(pad,y,half*2,rowHeight);
      ctx.strokeStyle="#b9c9bd";ctx.lineWidth=1;ctx.strokeRect(pad,y,half*2,rowHeight);ctx.beginPath();ctx.moveTo(pad+half,y);ctx.lineTo(pad+half,y+rowHeight);ctx.stroke();
      ctx.fillStyle=fg;ctx.font=`${bold?"bold ":""}25px Arial`;ctx.textAlign="left";ctx.fillText(left,pad+18,y+rowHeight/2,half-36);ctx.textAlign="right";ctx.fillText(right,width-pad-18,y+rowHeight/2,half-36);
    };
    let y=headerHeight;drawRow(y,periodLabel,unit,"#174d39","#ffffff",true);y+=rowHeight;
    for(const [label,value] of lines){drawRow(y,label,dueMoney(value),"#ffffff","#23372d");y+=rowHeight;}
    drawRow(y,"Total",dueMoney(total),"#dcebdc","#174d39",true);y+=rowHeight+sectionGap;
    drawRow(y,"Meter",unit,"#51685a","#ffffff",true);y+=rowHeight;
    for(const [label,value] of meterLines){drawRow(y,label,value,"#eef2ec","#23372d");y+=rowHeight;}
    ctx.fillStyle="#174d39";ctx.font="bold 25px Arial";ctx.textAlign="center";ctx.fillText(`Pay by ${dateText(dueDate)}`,width/2,y+48);
    return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("Could not create image.")),"image/png"));
  }
  async function copyImage(){try{if(!navigator.clipboard?.write||typeof ClipboardItem==="undefined")throw new Error("Clipboard unavailable");await navigator.clipboard.write([new ClipboardItem({"image/png":makeImage()})]);setMessage("Image copied. You can paste it into a message.");}catch{setMessage("Image copying is unavailable in this browser. Use Download image to share it.");}}
  async function downloadImage(){try{const blob=await makeImage();const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=`kiraya-dues-${unit.replace(/[^a-z0-9]+/gi,"-")}-${period}.png`;a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);setMessage("Image downloaded.");}catch{setMessage("Could not create the image.");}}
  const rowClass="grid grid-cols-2 divide-x divide-[#d5e0d6] border-b border-[#d5e0d6] last:border-b-0";
  return <div className="fixed inset-0 z-40 grid place-items-center bg-[#16251d]/45 p-4" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
    <section role="dialog" aria-modal="true" aria-labelledby="due-title" className="max-h-[90vh] w-full max-w-[480px] overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
      <div className="flex items-start justify-between gap-3"><div><h2 id="due-title" className="font-display text-lg font-extrabold">{billPeriod?"Bill breakdown":"Due breakdown"}</h2><p className="mt-1 text-xs text-[#718078]">{tenant} · {property} / {unit}</p></div><button autoFocus aria-label="Close breakdown" className="rounded-lg p-2 text-[#78857c] hover:bg-[#f1f4ee]" onClick={onClose}><X size={18}/></button></div>
      <div className="mt-5 text-center font-display text-2xl font-extrabold text-[#174d39]">Total = {dueMoney(total)}</div>
      <div className="mt-4 overflow-hidden rounded-lg border border-[#d5e0d6] text-sm"><div className={`${rowClass} bg-[#174d39] font-bold text-white`}><span className="p-3">{periodLabel}</span><span className="p-3 text-right">{unit}</span></div>
        {lines.map(([label,value])=><div key={label} className={rowClass}><span className="bg-[#f3f7f1] p-3">{label}</span><span className="p-3 text-right">{dueMoney(value)}</span></div>)}
        <div className={`${rowClass} bg-[#e3eee1] font-bold text-[#174d39]`}><span className="p-3">Total</span><span className="p-3 text-right">{dueMoney(total)}</span></div></div>
      <div className="mt-4 overflow-hidden rounded-lg border border-[#d5e0d6] text-sm"><div className={`${rowClass} bg-[#51685a] font-bold text-white`}><span className="p-3">Meter</span><span className="p-3 text-right">{unit}</span></div>
        {meterLines.map(([label,value])=><div key={label} className={rowClass}><span className="bg-[#f3f7f1] p-3">{label}</span><span className="p-3 text-right">{value}</span></div>)}</div>
      {previous>0&&<p className="mt-3 text-xs text-[#65756b]">Previous due includes the balance still unpaid from earlier months.</p>}
      <p className="mt-4 text-center text-sm font-bold text-[#174d39]">Pay by {dateText(dueDate)}</p>
      <div className="mt-5 flex flex-wrap justify-end gap-2"><button className="btn-light" onClick={()=>void downloadImage()}><Download size={15}/> Download image</button><button className="btn-primary" onClick={()=>void copyImage()}><Copy size={15}/> Copy as image</button></div>
      {message&&<p role="status" className="mt-3 text-right text-xs text-[#65756b]">{message}</p>}
    </section>
  </div>;
}
