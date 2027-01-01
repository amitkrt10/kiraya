export function KirayaLogo({className="", iconClassName="h-9 w-9"}:{className?:string;iconClassName?:string}) {
  return <span className={`inline-flex items-center gap-2 ${className}`}>
    <svg className={iconClassName} viewBox="-3 7 74 74" fill="none" aria-hidden="true">
      <path d="M3 43 34 15 65 43v29H3Z M25 72V48h19v24" stroke="currentColor" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
    <span className="text-[26px] font-bold leading-none tracking-[-.055em]" style={{fontFamily:'Georgia, "Times New Roman", serif'}}>Kiraya</span>
  </span>;
}
