"use client";

import { useState } from "react";
import { Copy, Download } from "lucide-react";
import { dateText, dueMoney, getBreakdownData } from "@/components/due-breakdown";

type Row = Record<string, any>;
type Bill = {unit:string; tenant:string; property:string; lease:Row; charges:Row[]};

export function CombinedBillBreakdown({bills,readings,period}:{bills:Bill[];readings:Row[];period:string}) {
  const [message,setMessage]=useState("");
  const columns=bills.map(b=>({...b,data:getBreakdownData(b.lease,b.charges,readings,period)}));
  const total=columns.reduce((sum,b)=>sum+b.data.total,0);
  const labels=Array.from(new Set(columns.flatMap(b=>b.data.lines.map(([label])=>label))));
  const preferred=["Rent","Electricity","Maintenance","Previous Balance","Payments applied","Deposit applied","Previous due"];
  const rank=(label:string)=>preferred.includes(label)?preferred.indexOf(label):preferred.length;
  labels.sort((a,b)=>rank(a)-rank(b));
  const meterLabels=["Current reading","Previous reading","Units consumed"];
  const values=labels.map(label=>columns.map(b=>b.data.lines.find(([name])=>name===label)?.[1]||0));
  const dueDates=Array.from(new Set(columns.map(b=>b.data.dueDate).filter(Boolean)));
  const payBy=dueDates.length===1?`Pay by ${dateText(dueDates[0])}`:dueDates.length?"Due dates vary by bill":"";
  const meterValues=meterLabels.map(label=>columns.map(b=>b.data.meterLines.find(([name])=>name===label)?.[1]||"—"));
  function makeImage():Promise<Blob> {
    const canvas=document.createElement("canvas");
    const width=Math.min(16000,Math.max(850,250+columns.length*210)),pad=24,row=58,top=90,gap=24;
    const height=top+(labels.length+2)*row+gap+(meterLabels.length+1)*row+65;
    canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext("2d");
    if(!ctx) return Promise.reject(new Error("Image creation unavailable."));
    ctx.fillStyle="#f4f6f1";ctx.fillRect(0,0,width,height);ctx.textBaseline="middle";
    ctx.textAlign="center";ctx.fillStyle="#174d39";ctx.font="bold 32px Arial";
    ctx.fillText(`Total = ${dueMoney(total)}`,width/2,40,width-2*pad);
    const first=Math.min(230,(width-2*pad)*0.32),col=(width-2*pad-first)/columns.length;
    const draw=(y:number,label:string,entries:string[],bg:string,fg:string,bold=false)=>{
      ctx.fillStyle=bg;ctx.fillRect(pad,y,width-2*pad,row);
      ctx.strokeStyle="#b9c9bd";ctx.lineWidth=1;ctx.strokeRect(pad,y,width-2*pad,row);
      ctx.fillStyle=fg;ctx.font=`${bold?"bold ":""}20px Arial`;
      ctx.textAlign="left";ctx.fillText(label,pad+10,y+row/2,first-20);
      ctx.beginPath();ctx.moveTo(pad+first,y);ctx.lineTo(pad+first,y+row);ctx.stroke();
      entries.forEach((value,i)=>{const x=pad+first+i*col;
        if(i){ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x,y+row);ctx.stroke();}
        ctx.textAlign="right";ctx.fillText(value,x+col-10,y+row/2,Math.max(1,col-20));
      });
    };
    let y=top;
    draw(y,period.replace("-","/"),columns.map(b=>b.unit),"#174d39","#ffffff",true);y+=row;
    labels.forEach((label,i)=>{draw(y,label,values[i].map(dueMoney),"#ffffff","#23372d");y+=row;});
    draw(y,"Total",columns.map(b=>dueMoney(b.data.total)),"#dcebdc","#174d39",true);y+=row+gap;
    draw(y,"Meter",columns.map(b=>b.unit),"#51685a","#ffffff",true);y+=row;
    meterLabels.forEach((label,i)=>{draw(y,label,meterValues[i],"#eef2ec","#23372d");y+=row;});
    ctx.textAlign="center";ctx.fillStyle="#174d39";ctx.font="bold 22px Arial";ctx.fillText(payBy,width/2,y+32,width-2*pad);
    return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("Image creation failed.")),"image/png"));
  }
  async function copy(){try{
    if(!navigator.clipboard?.write||typeof ClipboardItem==="undefined")throw new Error();
    await navigator.clipboard.write([new ClipboardItem({"image/png":makeImage()})]);setMessage("Image copied.");
  }catch{setMessage("Copying is unavailable. Use Download image instead.");}}
  async function download(){try{
    const url=URL.createObjectURL(await makeImage());const a=document.createElement("a");a.href=url;a.download=`kiraya-bills-${period}.png`;a.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);setMessage("Image downloaded.");
  }catch{setMessage("Could not create the image.");}}
  const cell="border-b border-r border-[#d5e0d6] px-3 py-3 last:border-r-0";
  return <section className="border-t border-[#e5ebe3] p-5 sm:px-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-display text-sm font-extrabold">Combined bill breakup</h3>
      <div className="flex flex-wrap gap-2"><button className="btn-light" onClick={()=>void download()}><Download size={15}/> Download image</button><button className="btn-primary" onClick={()=>void copy()}><Copy size={15}/> Copy as image</button></div>
    </div>
    <div className="mt-4 rounded-xl bg-[#f4f6f1] p-4">
      <div className="mb-4 text-center font-display text-xl font-extrabold text-[#174d39]">Total = {dueMoney(total)}</div>
      <div className="overflow-x-auto"><table className="w-full border-collapse border border-[#d5e0d6] text-xs">
        <thead className="bg-[#174d39] text-white"><tr><th className={cell}>{period.replace("-","/")}</th>{columns.map(b=><th key={b.lease.id} className={cell}>{b.unit}<div className="font-normal">{b.tenant}</div></th>)}</tr></thead>
        <tbody>{labels.map((label,i)=><tr key={label} className="bg-white"><th className={cell}>{label}</th>{values[i].map((v,j)=><td key={j} className={cell}>{dueMoney(v)}</td>)}</tr>)}
          <tr className="bg-[#dcebdc] font-bold"><th className={cell}>Total</th>{columns.map(b=><td key={b.lease.id} className={cell}>{dueMoney(b.data.total)}</td>)}</tr>
        </tbody>
      </table></div>
      <div className="mt-4 overflow-x-auto"><table className="w-full border-collapse border border-[#d5e0d6] text-xs">
        <thead className="bg-[#51685a] text-white"><tr><th className={cell}>Meter</th>{columns.map(b=><th key={b.lease.id} className={cell}>{b.unit}</th>)}</tr></thead>
        <tbody className="bg-[#eef2ec]">{meterLabels.map((label,i)=><tr key={label}><th className={cell}>{label}</th>{meterValues[i].map((v,j)=><td key={j} className={cell}>{v}</td>)}</tr>)}</tbody>
      </table></div>
      {payBy&&<p className="mt-4 text-center text-xs font-bold text-[#174d39]">{payBy}</p>}
    </div>
    {message&&<p role="status" className="mt-2 text-xs text-[#65756b]">{message}</p>}
  </section>;
}
