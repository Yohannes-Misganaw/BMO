export const inputClass = "rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900";
export const primaryButton =
  "rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50";
export const secondaryButton =
  "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100 disabled:opacity-50";
export const dangerButton =
  "rounded-lg bg-rose-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-50";

export type Status = { kind: "error" | "ok"; text: string } | null;

export const failure = (error: unknown): Status => ({ kind: "error", text: (error as Error).message });
export const success = (text: string): Status => ({ kind: "ok", text });

export function StatusLine({ status }: { status: Status }) {
  if (!status) return null;
  return status.kind === "error" ? (
    <p role="alert" className="text-sm text-rose-700">
      {status.text}
    </p>
  ) : (
    <p role="status" className="text-sm text-emerald-700">
      {status.text}
    </p>
  );
}

export function Panel({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="text-base font-semibold text-slate-900">{title}</h2>
      {description && <p className="mt-0.5 text-sm text-slate-500">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function LabeledInput({
  label,
  className = "",
  ...props
}: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block text-sm text-slate-600">
      <span className="block text-xs font-medium">{label}</span>
      <input {...props} className={`${inputClass} mt-1 ${className}`} />
    </label>
  );
}

export function Tile({ label, value, detail }: { label: string; value: string | number; detail?: string }) {
  return (
    <div className="rounded-lg border border-slate-200 px-3 py-2.5">
      <p className="text-xs text-slate-600">{label}</p>
      <p className="text-2xl font-semibold text-slate-900">{value}</p>
      {detail && <p className="text-xs text-slate-500">{detail}</p>}
    </div>
  );
}
