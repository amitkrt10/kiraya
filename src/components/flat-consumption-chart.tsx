"use client";

type Series = {id:string;label:string;values:(number|null)[]};
const palette=["#237453","#3366bb","#b5532c","#8053ad","#087f8c","#b43f70","#796217","#475569"];

export function FlatConsumptionChart({months,series}:{months:string[];series:Series[]}) {
  const color=(i:number)=>palette[i]||`hsl(${Math.round(i*137.508)%360} 62% 38%)`;
  const max=Math.max(1,...series.flatMap(s=>s.values.filter((v):v is number=>v!==null)));
  const step=Math.max(1,Math.ceil(max/4));
  const ceiling=step*4;
  const width=Math.max(360,66+Math.max(1,months.length-1)*62);
  const height=235,left=44,right=20,top=15,bottom=42;
  const plotHeight=height-top-bottom;
  const x=(i:number)=>months.length===1?(left+width-right)/2:left+i*(width-left-right)/(months.length-1);
  const y=(v:number)=>top+plotHeight*(1-v/ceiling);
  const label=(m:string)=>new Intl.DateTimeFormat("en-IN",{month:"short",year:"2-digit"}).format(new Date(`${m}-01T00:00:00`));
  return <div>
    <div aria-label="Flat legend" className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
      {series.map((s,i)=><span key={s.id} className="inline-flex items-center gap-2 text-xs text-[#526259]">
        <span className="h-2.5 w-4 rounded-full" style={{background:color(i)}}/>{s.label}
      </span>)}
    </div>
    {months.length?<div className="mt-3 overflow-x-auto">
      <svg role="img" aria-label="Monthly electricity consumption in kWh by flat" viewBox={`0 0 ${width} ${height}`}
        className="block w-full" style={{minWidth:width}}>
        {[0,1,2,3,4].map(i=>{const value=i*step;return <g key={i}>
          <line x1={left} x2={width-right} y1={y(value)} y2={y(value)} stroke="#e1e8df"/>
          <text x={left-7} y={y(value)+4} textAnchor="end" fontSize="10" fill="#68756d">{value.toLocaleString("en-IN")}</text>
        </g>;})}
        {months.map((m,i)=><text key={m} x={x(i)} y={height-14} textAnchor="middle" fontSize="10" fill="#68756d">{label(m)}</text>)}
        {series.map((s,i)=>{
          let drawing=false;
          const path=s.values.map((v,j)=>{
            if(v===null){drawing=false;return "";}
            const command=drawing?"L":"M";drawing=true;return `${command}${x(j)},${y(v)}`;
          }).join(" ");
          return <g key={s.id}>
            <path d={path} fill="none" stroke={color(i)} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round"/>
            {s.values.map((v,j)=>v===null?null:<circle key={months[j]} cx={x(j)} cy={y(v)} r="3.5" fill={color(i)} stroke="white" strokeWidth="1">
              <title>{s.label} · {label(months[j])} · {v.toLocaleString("en-IN")} kWh</title>
            </circle>)}
          </g>;
        })}
      </svg>
    </div>:<p className="py-8 text-center text-xs text-[#89938c]">No completed months for these flats yet.</p>}
  </div>;
}
