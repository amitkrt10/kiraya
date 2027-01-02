"use client";

import { useEffect, useState } from "react";
import { Copy, Download } from "lucide-react";
import { dateText, dueMoney, getBreakdownData } from "@/components/due-breakdown";

type Row = Record<string, any>;
type Bill = {unit:string; tenant:string; property:string; lease:Row; charges:Row[]};

function renderBillImage(bills:Bill[],readings:Row[],period:string):Promise<Blob> {
  const columns=bills.map(b=>{
    const amounts=new Map<string,number>();
    for(const c of b.charges) {
      const label=String(c.label||"Charge");
      amounts.set(label,(amounts.get(label)||0)+Number(c.amount||0));
    }
    return {...b,amounts,total:[...amounts.values()].reduce((a,n)=>a+n,0),
      meter:getBreakdownData(b.lease,b.charges,readings,period).meterLines};
  });
  const total=columns.reduce((sum,b)=>sum+b.total,0);
  const labels=Array.from(new Set(columns.flatMap(b=>[...b.amounts.keys()])));
  const preferred=["Rent","Electricity","Maintenance"];
  const rank=(label:string)=>preferred.includes(label)?preferred.indexOf(label):preferred.length;
  labels.sort((a,b)=>rank(a)-rank(b));
  const meterLabels=["Current reading","Previous reading","Units consumed"];
  const dueDates=Array.from(new Set(bills.flatMap(b=>b.charges.map(c=>String(c.due_date||"")).filter(Boolean))));
  const payBy=dueDates.length===1?`Pay by ${dateText(dueDates[0])}`:dueDates.length?"Due dates vary by bill":"";
  const canvas=document.createElement("canvas");
  const width=Math.min(16000,Math.max(850,250+columns.length*210)),pad=24,row=58,top=90,gap=24;
  const height=top+(labels.length+2)*row+gap+(meterLabels.length+1)*row+65;
  canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext("2d");
  if(!ctx)return Promise.reject(new Error("Image creation unavailable."));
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
  labels.forEach(label=>{draw(y,label,columns.map(b=>dueMoney(b.amounts.get(label)||0)),"#ffffff","#23372d");y+=row;});
  draw(y,"Total",columns.map(b=>dueMoney(b.total)),"#dcebdc","#174d39",true);y+=row+gap;
  draw(y,"Meter",columns.map(b=>b.unit),"#51685a","#ffffff",true);y+=row;
  meterLabels.forEach(label=>{draw(y,label,columns.map(b=>b.meter.find(([name])=>name===label)?.[1]||"—"),"#eef2ec","#23372d");y+=row;});
  ctx.textAlign="center";ctx.fillStyle="#174d39";ctx.font="bold 22px Arial";ctx.fillText(payBy,width/2,y+32,width-2*pad);
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("Image creation failed.")),"image/png"));
}

export function CombinedBillBreakdown({bills,readings,period}:{bills:Bill[];readings:Row[];period:string}) {
  const [image,setImage]=useState<{url:string;blob:Blob}|null>(null);
  const [message,setMessage]=useState("");
  useEffect(()=>{
    let active=true;
    let url="";
    renderBillImage(bills,readings,period).then(blob=>{
      if(!active)return;
      url=URL.createObjectURL(blob);setImage({url,blob});
    }).catch(()=>{if(active){setImage(null);setMessage("Could not create the image.");}});
    return ()=>{active=false;if(url)URL.revokeObjectURL(url);};
  },[bills,readings,period]);
  async function copy(){try{
    if(!image||!navigator.clipboard?.write||typeof ClipboardItem==="undefined")throw new Error();
    await navigator.clipboard.write([new ClipboardItem({"image/png":image.blob})]);setMessage("Image copied.");
  }catch{setMessage("Copying is unavailable. Use Download image instead.");}}
  function download(){
    if(!image)return;
    const a=document.createElement("a");a.href=image.url;a.download=`kiraya-bills-${period}.png`;a.click();setMessage("Image downloaded.");
  }
  return <section className="border-t border-[#e5ebe3] p-5 sm:px-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-display text-sm font-extrabold">Billed image</h3>
      <div className="flex flex-wrap gap-2"><button className="btn-light" disabled={!image} onClick={download}><Download size={15}/> Download image</button><button className="btn-primary" disabled={!image} onClick={()=>void copy()}><Copy size={15}/> Copy as image</button></div>
    </div>
    {image&&<img className="mt-4 h-auto w-full rounded-xl" src={image.url} alt={`Billed charges and meter readings for ${period}`}/>}
    {message&&<p role="status" className="mt-2 text-xs text-[#65756b]">{message}</p>}
  </section>;
}
