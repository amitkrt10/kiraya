"use client";

import { useEffect, useState } from "react";
import { Copy, Download, X } from "lucide-react";
import { shortDate } from "@/lib/money";

type Row = Record<string, any>;
export const dueBalance = (charge:Row) => Math.max(0, Number(charge.amount || 0) - Number(charge.paid_amount || 0));
export const dueMoney = (amount:number) => new Intl.NumberFormat("en-IN", {style:"currency",currency:"INR",maximumFractionDigits:2}).format(amount);

export function DueBreakdown({tenant,unit,property,charges,onClose}:{tenant:string;unit:string;property:string;charges:Row[];onClose:()=>void}) {
  const [message,setMessage]=useState("");
  const total=charges.reduce((sum,c)=>sum+dueBalance(c),0);
  const totalCharged=charges.reduce((sum,c)=>sum+Number(c.amount||0),0);
  const totalPaid=charges.reduce((sum,c)=>sum+Number(c.paid_amount||0),0);
  useEffect(()=>{const onKey=(e:KeyboardEvent)=>{if(e.key==="Escape")onClose();};window.addEventListener("keydown",onKey);return ()=>window.removeEventListener("keydown",onKey);},[onClose]);

  function makeImage():Promise<Blob> {
    const canvas=document.createElement("canvas"); const ctx=canvas.getContext("2d");
    if(!ctx)return Promise.reject(new Error("Image creation is unavailable."));
    const width=1300, pad=48, content=width-pad*2;
    const wrap=(text:string,maxWidth:number,font:string)=>{ctx.font=font;const lines:string[]=[];let line="";for(const word of text.split(/\s+/)){const next=line?`${line} ${word}`:word;if(line&&ctx.measureText(next).width>maxWidth){lines.push(line);line=word;}else line=next;}if(line)lines.push(line);return lines;};
    const headingFont="bold 34px Arial", bodyFont="22px Arial", smallFont="18px Arial";
    const heading=wrap(`${property} / ${unit}`,content,headingFont), names=wrap(`Tenant: ${tenant}`,content,bodyFont);
    const rows=charges.map(c=>({c,labels:wrap(String(c.label||"Charge"),330,bodyFont)}));
    const headerHeight=112+heading.length*42+names.length*30;
    const rowHeights=rows.map(r=>Math.max(72,r.labels.length*28+36));
    canvas.width=width;canvas.height=headerHeight+62+rowHeights.reduce((a,b)=>a+b,0)+130;
    ctx.fillStyle="#f4f6f1";ctx.fillRect(0,0,width,canvas.height);
    ctx.fillStyle="#174d39";ctx.fillRect(0,0,width,headerHeight);
    ctx.textBaseline="top";ctx.fillStyle="#d9e9ad";ctx.font="bold 19px Arial";ctx.fillText("KIRAYA  /  CURRENT DUES",pad,28);
    let y=66;ctx.fillStyle="#ffffff";ctx.font=headingFont;for(const line of heading){ctx.fillText(line,pad,y);y+=42;}
    ctx.font=bodyFont;for(const line of names){ctx.fillText(line,pad,y+8);y+=30;}
    y=headerHeight+20;ctx.fillStyle="#526259";ctx.font="bold 18px Arial";
    const columns=[pad,410,630,850,1060];["Charge / period","Due date","Amount","Paid","Balance"].forEach((v,i)=>ctx.fillText(v,columns[i],y));y+=42;
    rows.forEach(({c,labels},i)=>{ctx.fillStyle=i%2?"#f4f6f1":"#ffffff";ctx.fillRect(pad,y,content,rowHeights[i]);ctx.fillStyle="#23372d";ctx.font=bodyFont;let ly=y+10;for(const label of labels){ctx.fillText(label,pad+8,ly);ly+=27;}ctx.font=smallFont;ctx.fillStyle="#65756b";ctx.fillText(String(c.period_start||"").slice(0,7),pad+8,ly);ctx.font=bodyFont;ctx.fillStyle="#23372d";ctx.fillText(shortDate(c.due_date),columns[1],y+12);ctx.fillText(dueMoney(Number(c.amount||0)),columns[2],y+12);ctx.fillText(dueMoney(Number(c.paid_amount||0)),columns[3],y+12);ctx.font="bold 22px Arial";ctx.fillText(dueMoney(dueBalance(c)),columns[4],y+12);y+=rowHeights[i];});
    y+=20;ctx.fillStyle="#174d39";ctx.font="bold 26px Arial";ctx.fillText(`Total outstanding  ${dueMoney(total)}`,pad,y);
    ctx.fillStyle="#65756b";ctx.font=smallFont;ctx.fillText(`Total charges ${dueMoney(totalCharged)}   ·   Paid ${dueMoney(totalPaid)}`,pad,y+40);
    return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("Could not create image.")),"image/png"));
  }
  async function copyImage(){try{
    if(!navigator.clipboard?.write||typeof ClipboardItem==="undefined")throw new Error("Clipboard unavailable");
    const image=makeImage();await navigator.clipboard.write([new ClipboardItem({"image/png":image})]);setMessage("Image copied. You can paste it into a message.");
  }catch{setMessage("Image copying is unavailable in this browser. Use Download image to share it.");}}
  async function downloadImage(){try{const blob=await makeImage();const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=`kiraya-dues-${unit.replace(/[^a-z0-9]+/gi,"-")}.png`;a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);setMessage("Image downloaded.");}catch{setMessage("Could not create the image.");}}
  return <div className="fixed inset-0 z-40 grid place-items-center bg-[#16251d]/45 p-4" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
    <section role="dialog" aria-modal="true" aria-labelledby="due-title" className="max-h-[90vh] w-full max-w-[640px] overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
      <div className="flex items-start justify-between gap-3"><div><h2 id="due-title" className="font-display text-xl font-extrabold">Due breakdown</h2><p className="mt-1 text-sm font-semibold text-[#315944]">{tenant} · {property} / {unit}</p></div><button autoFocus aria-label="Close breakdown" className="rounded-lg p-2 text-[#78857c] hover:bg-[#f1f4ee]" onClick={onClose}><X size={18}/></button></div>
      <div className="mt-5 overflow-x-auto"><table className="w-full min-w-[440px] text-left text-xs"><thead className="border-y border-[#e7ece5] bg-[#f7f9f5] text-[#78857c]"><tr><th className="px-3 py-3">Charge</th><th className="px-3 py-3">Due date</th><th className="px-3 py-3 text-right">Amount</th><th className="px-3 py-3 text-right">Paid</th><th className="px-3 py-3 text-right">Balance</th></tr></thead><tbody>{charges.map(c=><tr key={c.id} className="border-b border-[#edf0eb]"><td className="px-3 py-3"><div className="font-bold">{c.label}</div><div className="mt-1 text-[10px] text-[#89938c]">{String(c.period_start||"").slice(0,7)}</div></td><td className="px-3 py-3 text-[#718078]">{shortDate(c.due_date)}</td><td className="px-3 py-3 text-right">{dueMoney(Number(c.amount||0))}</td><td className="px-3 py-3 text-right">{dueMoney(Number(c.paid_amount||0))}</td><td className="px-3 py-3 text-right font-bold">{dueMoney(dueBalance(c))}</td></tr>)}</tbody></table></div>
      <div className="mt-4 flex items-center justify-between rounded-xl bg-[#edf4ec] p-4"><span className="text-sm font-bold text-[#315944]">Total outstanding</span><span className="font-display text-xl font-extrabold text-[#174d39]">{dueMoney(total)}</span></div>
      <div className="mt-5 flex flex-wrap justify-end gap-2"><button className="btn-light" onClick={()=>void downloadImage()}><Download size={15}/> Download image</button><button className="btn-primary" onClick={()=>void copyImage()}><Copy size={15}/> Copy as image</button></div>
      {message&&<p role="status" className="mt-3 text-right text-xs text-[#65756b]">{message}</p>}
    </section>
  </div>;
}
