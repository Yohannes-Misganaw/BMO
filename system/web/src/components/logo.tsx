import { useId } from "react";

export function Logo({ plain = false }: { plain?: boolean }) {
  const bar = plain ? "fill-ink" : "fill-white";
  return (
    <span aria-hidden className={`inline-block size-11 shrink-0 rounded-[14px] ${plain ? "" : "bg-ink"}`}>
      <svg viewBox="0 0 44 44" className="size-full">
        <rect className={bar} x="10" y="29" width="24" height="7" rx="3" />
        <rect className={bar} x="10" y="19.5" width="17" height="7" rx="3" />
        <rect className="fill-emerald" x="11" y="8.5" width="23" height="7.5" rx="3" transform="rotate(-9 22 12)" />
      </svg>
    </span>
  );
}

export function StackedBars({ className = "", onLight = false }: { className?: string; onLight?: boolean }) {
  const id = useId();
  const [glass, green] = [`${id}-glass`, `${id}-green`];
  return (
    <svg viewBox="0 0 200 140" aria-hidden className={`drop-shadow-[0_18px_22px_rgb(5_20_90/0.3)] ${className}`}>
      <defs>
        <linearGradient id={glass} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#fff" stopOpacity={onLight ? 1 : 0.95} />
          <stop offset=".5" stopColor={onLight ? "#b9c9ff" : "#d8e4ff"} stopOpacity={onLight ? 0.6 : 0.45} />
          <stop offset="1" stopColor="#fff" stopOpacity={onLight ? 0.9 : 0.8} />
        </linearGradient>
        <linearGradient id={green} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#7dffb4" />
          <stop offset=".45" stopColor="#18c964" />
          <stop offset="1" stopColor="#086b32" />
        </linearGradient>
      </defs>
      <g stroke="#fff" strokeOpacity=".75" strokeWidth="1.5">
        <rect x="30" y="99" width="140" height="32" rx="13" fill={`url(#${glass})`} />
        <rect x="30" y="59" width="100" height="32" rx="13" fill={`url(#${glass})`} />
        <rect x="34" y="14" width="132" height="34" rx="13" fill={`url(#${green})`} transform="rotate(-8 100 31)" />
      </g>
    </svg>
  );
}
