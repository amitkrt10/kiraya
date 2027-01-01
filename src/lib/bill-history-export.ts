export type HistoryExportRow = {
  month: string;
  tenant: string;
  property: string;
  unit: string;
  charges: number;
  balance: number;
  status: string;
};

function download(blob:Blob, filename:string) {
  const url=URL.createObjectURL(blob);
  const link=document.createElement("a");
  link.href=url; link.download=filename; link.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export function downloadHistoryCsv(rows:HistoryExportRow[]) {
  const cell=(value:string|number)=>{
    const s=typeof value==="number"?String(value):/^[\s]*[=+\-@\t\r]/.test(value)?`'${value}`:value;
    return `"${s.replace(/"/g,'""')}"`;
  };
  const data=[["Month","Tenant","Property","Unit","Charges (INR)","Balance (INR)","Status"],
    ...rows.map(r=>[r.month,r.tenant,r.property,r.unit,r.charges,r.balance,r.status])];
  download(new Blob(["\uFEFF",data.map(r=>r.map(cell).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}),"bill-history.csv");
}

// Render with the browser's fonts so tenant and property names retain their scripts.
export async function downloadHistoryPdf(rows:HistoryExportRow[]) {
  if(!rows.length)return;
  const pages:Uint8Array[]=[];
  const perPage=22;
  const money=(n:number)=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:2}).format(n);
  for(let offset=0;offset<rows.length;offset+=perPage){
    const canvas=document.createElement("canvas");canvas.width=1240;canvas.height=1754;
    const ctx=canvas.getContext("2d");if(!ctx)throw new Error("PDF creation is unavailable.");
    ctx.scale(2,2);ctx.fillStyle="#ffffff";ctx.fillRect(0,0,620,877);
    const text=(value:string,x:number,y:number,max:number,bold=false)=>{
      ctx.font=`${bold?"bold ":""}13px Arial, sans-serif`;ctx.fillStyle="#213a2c";ctx.fillText(value,x,y,max);
    };
    ctx.fillStyle="#174d39";ctx.font="bold 24px Arial, sans-serif";ctx.fillText("Kiraya · Bill history",30,42);
    text(`${rows[0].tenant} · ${rows[0].property} / ${rows[0].unit}`,30,67,560);
    ctx.fillStyle="#e3eee1";ctx.fillRect(30,84,560,32);
    text("Month",38,105,125,true);text("Charges",176,105,125,true);text("Balance",310,105,125,true);text("Status",452,105,130,true);
    rows.slice(offset,offset+perPage).forEach((r,i)=>{
      const y=116+i*32;
      if(i%2===0){ctx.fillStyle="#f4f7f2";ctx.fillRect(30,y,560,32);}
      text(r.month,38,y+21,125);text(money(r.charges),176,y+21,125);text(money(r.balance),310,y+21,125);text(r.status,452,y+21,130);
    });
    text(`Page ${pages.length+1} of ${Math.ceil(rows.length/perPage)}`,30,850,560);
    const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error("PDF creation failed.")),"image/jpeg",0.93));
    pages.push(new Uint8Array(await blob.arrayBuffer()));
  }
  const encoder=new TextEncoder();const chunks:Uint8Array[]=[];const offsets:number[]=[0];let size=0;
  const append=(v:string|Uint8Array)=>{const bytes=typeof v==="string"?encoder.encode(v):v;chunks.push(bytes);size+=bytes.length;};
  const object=(id:number,body:string)=>{offsets[id]=size;append(`${id} 0 obj\n${body}\nendobj\n`);};
  append("%PDF-1.4\n");object(1,"<< /Type /Catalog /Pages 2 0 R >>");
  object(2,`<< /Type /Pages /Kids [${pages.map((_,i)=>`${3+i*3} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  pages.forEach((jpg,i)=>{
    const id=3+i*3;
    object(id,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 ${id+1} 0 R >> >> /Contents ${id+2} 0 R >>`);
    offsets[id+1]=size;append(`${id+1} 0 obj\n<< /Type /XObject /Subtype /Image /Width 1240 /Height 1754 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`);append(jpg);append("\nendstream\nendobj\n");
    const content="q 595 0 0 842 0 0 cm /Im0 Do Q\n";
    object(id+2,`<< /Length ${encoder.encode(content).length} >>\nstream\n${content}endstream`);
  });
  const xref=size;append(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for(let i=1;i<offsets.length;i++)append(`${String(offsets[i]).padStart(10,"0")} 00000 n \n`);
  append(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  download(new Blob(chunks as BlobPart[],{type:"application/pdf"}),"bill-history.pdf");
}
