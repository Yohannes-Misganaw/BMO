import Link from "next/link";
import { Icon, type IconShape } from "@/components/icon";

const button =
  "inline-flex items-center justify-center gap-2 rounded-full border font-semibold disabled:cursor-not-allowed disabled:opacity-50";
const solid = "border-transparent bg-ink text-white not-disabled:hover:bg-ink-2";
const light = "border-line bg-surface text-ink shadow-control not-disabled:hover:bg-ground";
const ghost = "border-transparent text-ink-2 not-disabled:hover:bg-fill";
const danger = "border-red-deep bg-surface text-red-deep not-disabled:hover:bg-red-soft";
const medium = "min-h-10 shrink-0 px-[1.125rem] text-sm whitespace-nowrap";
const small = "min-h-8 shrink-0 px-3.5 text-sm whitespace-nowrap";

export const primaryButton = `${button} ${medium} ${solid}`;
export const secondaryButton = `${button} ${medium} ${light}`;
export const ghostButton = `${button} ${medium} ${ghost}`;
export const dangerButton = `${button} ${medium} ${danger}`;
export const largeButton = `${button} min-h-12.5 shrink-0 px-6.5 text-base whitespace-nowrap ${solid}`;
export const smallButton = `${button} ${small} ${light}`;
export const suggestionButton = `${button} min-h-8 max-w-full px-3.5 py-1 text-sm ${light}`;
export const smallGhostButton = `${button} ${small} ${ghost}`;
const roundButton = "inline-grid size-11 shrink-0 place-items-center rounded-full border disabled:cursor-not-allowed disabled:opacity-50";
const lightRoundButton = `${roundButton} border-glass-edge bg-surface shadow-control not-disabled:hover:bg-ground`;
export const iconButton = `${lightRoundButton} text-ink`;
export const dangerIconButton = `${lightRoundButton} text-red-deep`;
export const solidIconButton = `${roundButton} ${solid}`;
export const smallIconButton =
  "inline-grid size-8 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-fill hover:text-ink disabled:cursor-not-allowed disabled:opacity-50";

export const inputClass =
  "min-h-11 min-w-0 rounded-sm border border-control bg-surface px-3.5 py-2 text-base text-ink focus:border-cobalt disabled:bg-fill disabled:text-ink-2";
export const labelClass = "text-sm font-semibold text-ink-2";
export const linkClass = "font-semibold text-ink underline underline-offset-2 hover:text-cobalt-deep";
export const cardClass = "rounded-md bg-surface px-4 py-3.5 shadow-card";
export const headingClass = "text-[clamp(2rem,4vw,2.75rem)] leading-[1.05] font-light tracking-tight text-balance";

export type Status = { kind: "error" | "ok"; text: string } | null;

export const failure = (error: unknown): Status => ({ kind: "error", text: (error as Error).message });
export const success = (text: string): Status => ({ kind: "ok", text });

export function StatusLine({ status }: { status: Status }) {
  if (!status) return null;
  return status.kind === "error" ? (
    <p role="alert" className="text-sm font-semibold text-red-deep">
      {status.text}
    </p>
  ) : (
    <p role="status" className="text-sm font-semibold text-emerald-deep">
      {status.text}
    </p>
  );
}

export type GlowScene = "home" | "work" | "calm" | "night";

export function Glow({ scene }: { scene: GlowScene }) {
  return <div aria-hidden className={`glow glow-${scene}`} />;
}

export function Panel({
  title,
  description,
  actions,
  className = "",
  children,
  ...props
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
} & Omit<React.HTMLAttributes<HTMLElement>, "title">) {
  return (
    <section {...props} className={`glass flex min-w-0 flex-col gap-4 rounded-lg p-4 shadow-panel sm:p-5.5 ${className}`}>
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1 basis-40">
            {title && <h2 className="text-lg leading-tight font-semibold break-words">{title}</h2>}
            {description && <p className="mt-1 text-sm text-ink-2">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function LabeledInput({
  label,
  note,
  className = "",
  ...props
}: { label: string; note?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className={labelClass}>{label}</span>
      <input {...props} className={`${inputClass} ${className}`} />
      {note && <span className="text-sm text-ink-2">{note}</span>}
    </label>
  );
}

export function Toggle({
  label,
  note,
  ...props
}: { label: string; note?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "role">) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4">
      <span className="min-w-0">
        <span className="block font-semibold">{label}</span>
        {note && <span className="block text-sm text-ink-2">{note}</span>}
      </span>
      <input {...props} type="checkbox" role="switch" className="switch" />
    </label>
  );
}

export type BadgeTone = "mint" | "amber" | "red" | "lilac" | "mist" | "plain";

const BADGE_TONES: Record<BadgeTone, string> = {
  mint: "bg-mint text-emerald-deep",
  amber: "bg-amber-soft text-amber-deep",
  red: "bg-red-soft text-red-deep",
  lilac: "bg-lilac text-ink",
  mist: "bg-mist text-cobalt-deep",
  plain: "bg-fill text-ink-2",
};

export function Badge({ tone, children }: { tone: BadgeTone; children: React.ReactNode }) {
  return (
    <span className={`inline-flex min-h-6.5 shrink-0 items-center gap-1.5 rounded-full px-2.75 text-xs font-semibold ${BADGE_TONES[tone]}`}>
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}

export type TileTone = "emerald" | "magenta" | "cobalt" | "night";

export function Tile({
  tone,
  icon,
  label,
  value,
  detail,
  href,
  children,
}: {
  tone: TileTone;
  icon: IconShape;
  label: string;
  value: string | number;
  detail?: string;
  href?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={`tile tile-${tone} relative flex min-w-0 items-center gap-4 overflow-hidden rounded-lg p-5 sm:min-h-54 sm:flex-col sm:items-start sm:gap-2.5`}>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2.5 sm:flex-none">
        <p className="flex items-center gap-2.5 font-semibold">
          <span aria-hidden className="grid size-8.5 shrink-0 place-items-center rounded-[11px] border border-white/30 bg-white/18">
            <Icon icon={icon} size={17} aria-hidden className={tone === "night" ? "text-lime" : undefined} />
          </span>
          {href ? (
            <Link href={href} className="after:absolute after:inset-0 after:rounded-lg">
              {label}
            </Link>
          ) : (
            label
          )}
        </p>
        <p className="font-mono text-[2.625rem] leading-none tracking-[-0.04em]">{value}</p>
        {detail && <p className="rounded-full border border-white/25 bg-white/8 px-2.75 py-1 text-sm font-semibold">{detail}</p>}
      </div>
      {children && <div className="w-2/5 shrink-0 sm:mt-auto sm:w-full sm:pt-1 [&_svg]:block [&_svg]:h-auto [&_svg]:w-full">{children}</div>}
    </div>
  );
}

export function SegmentedChoice<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { id: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="glass flex w-fit gap-1 rounded-full p-1">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
          className={`min-h-9 rounded-full px-4 text-sm font-semibold ${value === option.id ? "bg-ink text-white" : "text-ink-2 hover:text-ink"}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

const minutesOf = (time: string) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours! * 60 + minutes!;
};

export function DayWindow({ start, end, tone }: { start: string; end: string; tone: "cobalt" | "emerald" }) {
  const [from, to] = [minutesOf(start), minutesOf(end)];
  const fill = tone === "cobalt" ? "from-cobalt to-[#7f9bff]" : "from-emerald-deep to-emerald";
  return (
    <div aria-hidden>
      <div className="flex h-6.5 gap-0.75">
        {from > 0 && <span className="rounded-[8px] bg-fill" style={{ flex: from }} />}
        {to > from && <span className={`rounded-[8px] bg-linear-to-r ${fill}`} style={{ flex: to - from }} />}
        {to < 1440 && <span className="rounded-[8px] bg-fill" style={{ flex: 1440 - Math.max(from, to) }} />}
      </div>
      <div className="mt-2 flex justify-between font-mono text-xs text-ink-2">
        {["00", "06", "12", "18", "24"].map((hour) => (
          <span key={hour}>{hour}</span>
        ))}
      </div>
    </div>
  );
}

export function Meter({ ratio, tone = "emerald" }: { ratio: number; tone?: "emerald" | "amber" | "red" }) {
  const share = Math.min(1, Math.max(0, ratio));
  const fill = { emerald: "bg-emerald-deep", amber: "bg-amber", red: "bg-red-deep" }[tone];
  return (
    <div aria-hidden className="flex h-3 gap-1">
      {share > 0 && <span className={`rounded-full ${fill}`} style={{ flex: share }} />}
      {share < 1 && <span className="rounded-full bg-fill" style={{ flex: 1 - share }} />}
    </div>
  );
}
