import type { ReactNode } from "react";

/** Drawings that more than one game uses. All of them fill a box of 100 by 100. */

/** The colours they share. Once per page is enough, however many symbols there are. */
export function ArtDefs() {
  const shade = (id: string, stops: string[], vertical = true) => (
    <linearGradient id={id} x1="0" y1="0" x2={vertical ? "0" : "1"} y2="1">
      {stops.map((color, index) => (
        <stop key={index} offset={index / (stops.length - 1)} stopColor={color} />
      ))}
    </linearGradient>
  );
  const ball = (id: string, light: string, main: string, dark: string) => (
    <radialGradient id={id} cx="0.35" cy="0.3" r="0.8">
      <stop offset="0" stopColor={light} />
      <stop offset="0.45" stopColor={main} />
      <stop offset="1" stopColor={dark} />
    </radialGradient>
  );
  return (
    <svg width="0" height="0" className="absolute" aria-hidden>
      <defs>
        {shade("art-gold", ["oklch(0.95 0.11 95)", "oklch(0.82 0.16 80)", "oklch(0.6 0.14 62)"])}
        {shade("art-red", ["oklch(0.72 0.2 28)", "oklch(0.56 0.22 26)", "oklch(0.4 0.17 24)"])}
        {shade("art-leaf", ["oklch(0.75 0.17 145)", "oklch(0.5 0.14 150)"])}
        {ball("art-cherry", "oklch(0.82 0.13 20)", "oklch(0.56 0.22 22)", "oklch(0.36 0.15 20)")}
        {ball("art-lemon", "oklch(0.98 0.09 105)", "oklch(0.88 0.17 98)", "oklch(0.68 0.15 80)")}
        {ball("art-grape", "oklch(0.78 0.13 310)", "oklch(0.52 0.2 304)", "oklch(0.33 0.15 300)")}
        {ball("art-clover", "oklch(0.82 0.18 142)", "oklch(0.6 0.17 146)", "oklch(0.4 0.12 150)")}
        {ball("art-iron", "oklch(0.62 0.02 260)", "oklch(0.36 0.03 262)", "oklch(0.17 0.02 265)")}
        {ball("art-coin", "oklch(0.96 0.1 96)", "oklch(0.82 0.15 82)", "oklch(0.6 0.13 64)")}
      </defs>
    </svg>
  );
}

const GOLD_EDGE = "oklch(0.45 0.11 55)";

export const Gem = () => (
  <g strokeLinejoin="round">
    <path d="M26 20H74L92 42L50 90L8 42Z" fill="oklch(0.7 0.13 225)" />
    <path d="M26 20L34 42H8Z" fill="oklch(0.84 0.09 215)" />
    <path d="M26 20H50L34 42Z" fill="oklch(0.94 0.05 210)" />
    <path d="M50 20H74L66 42Z" fill="oklch(0.86 0.09 215)" />
    <path d="M50 20L66 42H34Z" fill="oklch(0.78 0.12 222)" />
    <path d="M74 20L92 42H66Z" fill="oklch(0.66 0.14 228)" />
    <path d="M8 42H34L50 90Z" fill="oklch(0.72 0.13 224)" />
    <path d="M34 42H66L50 90Z" fill="oklch(0.62 0.15 230)" />
    <path d="M66 42H92L50 90Z" fill="oklch(0.48 0.14 236)" />
    <path d="M26 20H74L92 42L50 90L8 42Z" fill="none" stroke="oklch(0.36 0.12 240)" strokeWidth="2.5" />
    <path d="M30 25H46" stroke="white" strokeWidth="3" strokeLinecap="round" />
  </g>
);

const Seven = () => (
  <g strokeLinejoin="round">
    <path d="M18 14H84V32C66 48 58 66 56 90H32C34 66 44 48 60 34H36V42H18Z" fill="url(#art-red)" stroke="oklch(0.95 0.1 95)" strokeWidth="7" />
    <path d="M18 14H84V32C66 48 58 66 56 90H32C34 66 44 48 60 34H36V42H18Z" fill="url(#art-red)" stroke={GOLD_EDGE} strokeWidth="1.5" />
    <path d="M23 19H78" stroke="white" strokeWidth="3" strokeLinecap="round" opacity="0.75" />
  </g>
);

const Bell = () => (
  <g strokeLinejoin="round" stroke={GOLD_EDGE} strokeWidth="2.5">
    <circle cx="50" cy="81" r="9" fill="url(#art-red)" />
    <path d="M50 10C30 12 27 30 26 46C25 60 19 64 13 72H87C81 64 75 60 74 46C73 30 70 12 50 10Z" fill="url(#art-gold)" />
    <rect x="10" y="70" width="80" height="9" rx="4.5" fill="url(#art-gold)" />
    <circle cx="50" cy="10" r="5" fill="url(#art-gold)" />
    <path d="M38 24C34 32 34 42 33 54" stroke="white" strokeWidth="5" strokeLinecap="round" fill="none" opacity="0.7" />
  </g>
);

export const Star = () => (
  <g strokeLinejoin="round">
    <path d="M50 6L63 36L95 39L71 60L78 92L50 75L22 92L29 60L5 39L37 36Z" fill="url(#art-gold)" stroke={GOLD_EDGE} strokeWidth="2.5" />
    <path d="M50 6V54L63 36ZM95 39L50 54L71 60ZM78 92L50 54V75ZM22 92L50 54L29 60ZM5 39L50 54L37 36Z" fill="oklch(0.5 0.12 58)" opacity="0.28" />
  </g>
);

const Cherry = () => (
  <g strokeLinecap="round">
    <path d="M30 62C32 40 46 22 66 12M70 66C70 44 68 26 66 12" stroke="oklch(0.45 0.11 140)" strokeWidth="4" fill="none" />
    <path d="M66 12C78 4 90 8 95 20C84 26 72 24 66 12Z" fill="url(#art-leaf)" stroke="oklch(0.36 0.1 150)" strokeWidth="1.5" />
    <circle cx="29" cy="70" r="19" fill="url(#art-cherry)" stroke="oklch(0.3 0.12 20)" strokeWidth="1.8" />
    <circle cx="70" cy="74" r="19" fill="url(#art-cherry)" stroke="oklch(0.3 0.12 20)" strokeWidth="1.8" />
    <path d="M18 64C19 59 23 56 27 56M59 68C60 63 64 60 68 60" stroke="white" strokeWidth="4" fill="none" opacity="0.8" />
  </g>
);

const Lemon = () => (
  <g strokeLinecap="round" transform="rotate(-24 50 52)">
    <path d="M6 54C10 52 13 50 16 46C24 28 40 22 52 22C68 22 80 32 86 46C88 50 91 52 95 54C91 57 88 59 86 63C80 76 68 86 52 86C38 86 24 78 16 62C13 58 10 56 6 54Z" fill="url(#art-lemon)" stroke="oklch(0.55 0.13 80)" strokeWidth="2.2" />
    <path d="M27 48C31 38 40 32 50 31" stroke="white" strokeWidth="5" fill="none" opacity="0.8" />
    <path d="M60 21C62 8 76 4 86 10C80 22 70 26 60 21Z" fill="url(#art-leaf)" stroke="oklch(0.36 0.1 150)" strokeWidth="1.5" />
  </g>
);

const Grape = () => (
  <g>
    <path d="M50 26C50 16 54 10 60 6" stroke="oklch(0.42 0.08 60)" strokeWidth="4.5" strokeLinecap="round" fill="none" />
    <path d="M52 20C60 8 78 8 86 20C76 30 62 30 52 20Z" fill="url(#art-leaf)" stroke="oklch(0.36 0.1 150)" strokeWidth="1.5" />
    {[[50, 84], [38, 70], [62, 70], [26, 54], [50, 56], [74, 54], [30, 37], [54, 38], [74, 38]].map(([x, y]) => (
      <circle key={`${x}:${y}`} cx={x} cy={y} r="13" fill="url(#art-grape)" stroke="oklch(0.27 0.12 300)" strokeWidth="1.6" />
    ))}
  </g>
);

const Wild = () => (
  <g>
    {[0, 90, 180, 270].map((turn) => (
      <path key={turn} d="M50 42C40 32 28 30 30 17C31 8 44 6 50 16C56 6 69 8 70 17C72 30 60 32 50 42Z" fill="url(#art-clover)" stroke="oklch(0.33 0.1 152)" strokeWidth="2" transform={`rotate(${turn} 50 43)`} />
    ))}
    <rect x="4" y="60" width="92" height="28" rx="7" fill="url(#art-gold)" stroke={GOLD_EDGE} strokeWidth="2.5" />
    <text x="50" y="81.5" textAnchor="middle" fontSize="21" fontWeight="900" letterSpacing="1" fill="oklch(0.36 0.13 26)">WILD</text>
  </g>
);

/** The sun going down behind the pier: three of these start the free spins. */
const Sunset = () => (
  <g>
    {Array.from({ length: 16 }, (_, ray) => (
      <path key={ray} d="M50 50L45 4H55Z" fill={ray % 2 ? "oklch(0.7 0.19 38)" : "oklch(0.85 0.16 82)"} transform={`rotate(${ray * 22.5} 50 50)`} />
    ))}
    <circle cx="50" cy="50" r="31" fill="oklch(0.66 0.2 32)" stroke="oklch(0.95 0.1 95)" strokeWidth="3" />
    <path d="M27 58A23 23 0 0 1 73 58Z" fill="url(#art-gold)" />
    <path d="M23 58H77A28 28 0 0 1 23 58Z" fill="oklch(0.45 0.11 235)" />
    <path d="M32 65H68M38 71H62" stroke="oklch(0.85 0.14 82)" strokeWidth="2.6" strokeLinecap="round" />
    <text x="50" y="98" textAnchor="middle" fontSize="15" fontWeight="900" fill="oklch(0.42 0.17 26)" stroke="white" strokeWidth="4" paintOrder="stroke">FREE</text>
  </g>
);

/** In the order of SYMBOLS in shared/slots.mjs. The server sends only the number. */
const SLOT_ART: Array<() => ReactNode> = [Gem, Seven, Bell, Star, Cherry, Lemon, Grape, Wild, Sunset];

export function SlotSymbol({ symbol, className }: { symbol: number; className?: string }) {
  const Art = SLOT_ART[symbol];
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden>
      <Art />
    </svg>
  );
}

/** The kind that floats, for on a beach. */
export const SeaMine = () => (
  <g>
    {Array.from({ length: 8 }, (_, horn) => (
      <g key={horn} transform={`rotate(${horn * 45 + 22.5} 50 52)`}>
        <rect x="46" y="8" width="8" height="16" rx="3" fill="oklch(0.42 0.03 262)" stroke="oklch(0.16 0.02 265)" strokeWidth="1.5" />
        <circle cx="50" cy="9" r="5" fill="url(#art-red)" />
      </g>
    ))}
    <circle cx="50" cy="52" r="31" fill="url(#art-iron)" stroke="oklch(0.14 0.02 265)" strokeWidth="2" />
    <path d="M20 58C36 66 64 66 80 58" stroke="oklch(0.14 0.02 265)" strokeWidth="2.5" fill="none" />
    <path d="M30 42C33 34 39 30 46 29" stroke="white" strokeWidth="5" strokeLinecap="round" fill="none" opacity="0.55" />
  </g>
);

export function CoinFace({ side }: { side: "heads" | "tails" }) {
  return (
    <svg viewBox="0 0 100 100" className="block h-full w-full" aria-hidden>
      <circle cx="50" cy="50" r="50" fill="oklch(0.6 0.13 64)" />
      <circle cx="50" cy="50" r="48" fill="url(#art-coin)" />
      {Array.from({ length: 48 }, (_, notch) => (
        <path key={notch} d="M50 2V6" stroke="oklch(0.5 0.12 60)" strokeWidth="1.4" transform={`rotate(${notch * 7.5} 50 50)`} />
      ))}
      <circle cx="50" cy="50" r="40" fill="none" stroke="oklch(0.56 0.13 62)" strokeWidth="1.6" />
      <circle cx="50" cy="50.8" r="39" fill="none" stroke="white" strokeWidth="0.8" opacity="0.6" />
      <g strokeLinejoin="round" strokeLinecap="round" stroke="oklch(0.42 0.1 55)" strokeWidth="1.8" fill="oklch(0.72 0.15 74)">
        {side === "heads" ? (
          <>
            <path d="M24 62L20 32L36 45L50 25L64 45L80 32L76 62Z" />
            <rect x="24" y="64" width="52" height="9" rx="2" />
            {[[20, 31], [50, 24], [80, 31]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="4" fill="oklch(0.56 0.22 26)" />)}
          </>
        ) : (
          <>
            <path d="M26 54A24 24 0 0 1 74 54Z" />
            <path d="M50 22V14M32 28L27 21M68 28L73 21M20 42L12 39M80 42L88 39" fill="none" strokeWidth="3.2" />
            <path d="M18 60H82M24 67H76M32 74H68" fill="none" strokeWidth="3.6" />
          </>
        )}
      </g>
    </svg>
  );
}
