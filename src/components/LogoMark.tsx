/**
 * The Tahiro mark without any app code, so a page built in advance (the store page) can show it
 * without loading the app's scripts. Logo (components/Logo.tsx) is the same drawing.
 */
/** The Tahiro mark: shield / smart till + geometric T + barcode + growth arrow. */
export function LogoMark({ size = 40, rounded = 12, className }: { size?: number; rounded?: number; className?: string }) {
  const id = `tg-${size}`;
  return (
    <svg viewBox="0 0 512 512" width={size} height={size} className={className ? `shrink-0 ${className}` : "shrink-0"} style={{ borderRadius: rounded }} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#071a34" />
          <stop offset="52%" stopColor="#0e7490" />
          <stop offset="100%" stopColor="#2dd4bf" />
        </linearGradient>
        <linearGradient id={`${id}-ar`} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#a5f3fc" />
          <stop offset="100%" stopColor="#ffffff" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" fill={`url(#${id}-bg)`} />
      <path d="M256 78l132 46v118c0 84-56 152-132 182-76-30-132-98-132-182V124z" fill="#04121f" fillOpacity=".34" stroke="#ffffff" strokeOpacity=".5" strokeWidth="10" />
      <g fill="#ffffff" fillOpacity=".85">
        <rect x="168" y="300" width="12" height="66" rx="6" />
        <rect x="192" y="300" width="7" height="66" rx="3.5" />
        <rect x="210" y="300" width="14" height="66" rx="7" />
        <rect x="236" y="300" width="7" height="66" rx="3.5" />
        <rect x="255" y="300" width="12" height="66" rx="6" />
        <rect x="279" y="300" width="7" height="66" rx="3.5" />
        <rect x="298" y="300" width="14" height="66" rx="7" />
        <rect x="324" y="300" width="7" height="66" rx="3.5" />
      </g>
      <path d="M180 132h152v46h-52v96h-48v-96h-52z" fill="#ffffff" />
      <path d="M196 268l58-52 40 30 76-72" fill="none" stroke={`url(#${id}-ar)`} strokeWidth="22" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M352 152h44v44z" fill="#ffffff" />
    </svg>
  );
}
