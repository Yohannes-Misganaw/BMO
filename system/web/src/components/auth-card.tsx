import Link from "next/link";
import { Badge, Glow, largeButton, LabeledInput, linkClass } from "@/components/ui";
import { Logo, StackedBars } from "./logo";

type Art = "sea" | "dusk";

const artHeading = "max-w-120 font-light tracking-tight text-balance";

function Brand({ className = "" }: { className?: string }) {
  return (
    <p className={`flex items-center gap-3 text-xl font-semibold ${className}`}>
      <Logo />
      TaPS
    </p>
  );
}

function ArtPanel({ art }: { art: Art }) {
  if (art === "sea") {
    return (
      <aside aria-label="About TaPS" className="art art-sea hidden min-w-0 flex-col overflow-hidden rounded-[40px] p-11 text-white lg:flex">
        <Brand />
        <p className={`mt-8 text-[3.25rem] leading-[1.1] ${artHeading}`}>Know what to do next, and why.</p>
        <StackedBars className="m-auto w-105 max-w-full" />
      </aside>
    );
  }
  return (
    <aside aria-label="About TaPS" className="art art-dusk hidden min-w-0 flex-col overflow-hidden rounded-[40px] p-11 text-white lg:flex">
      <Brand />
      <div aria-hidden className="my-auto flex flex-col gap-3.5 py-8">
        <p className="ml-auto max-w-110 rounded-[24px_24px_6px_24px] bg-ink px-5.5 py-4 text-lg leading-snug font-medium">
          Submit the assignment Friday 5pm, about 3 hours
        </p>
        <div className="rounded-lg bg-white/90 p-4.5 text-ink">
          <div className="flex items-center gap-3.5 rounded-md bg-surface px-4 py-3.25 shadow-card">
            <span className="check" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Submit the assignment</p>
              <p className="mt-1 flex gap-3 text-sm text-ink-2">
                <span className="font-mono text-xs">Fri 17:00</span>
                <span className="font-mono text-xs">3 h</span>
                Academic
              </p>
            </div>
            <Badge tone="red">High</Badge>
          </div>
        </div>
      </div>
      <p className={`text-[2.75rem] leading-[1.1] ${artHeading}`}>Write it once. It lands in the right place.</p>
    </aside>
  );
}

export function AuthCard({
  title,
  subtitle,
  footer,
  art,
  children,
}: {
  title: string;
  subtitle: string;
  footer: { text: string; href: string; link: string };
  art?: Art;
  children: React.ReactNode;
}) {
  const form = (
    <>
      <h1 className="text-[clamp(2.25rem,5vw,2.75rem)] leading-[1.05] font-light tracking-tight text-balance">{title}</h1>
      <p className="mt-3 text-ink-2">{subtitle}</p>
      <div className="mt-6">{children}</div>
      <p className="mt-6 text-ink-2">
        {footer.text}{" "}
        <Link href={footer.href} className={linkClass}>
          {footer.link}
        </Link>
      </p>
    </>
  );

  if (art) {
    return (
      <div className="mx-auto grid w-full max-w-400 flex-1 gap-8 p-5 sm:p-8 lg:grid-cols-[1.1fr_1fr]">
        <Glow scene="calm" />
        <ArtPanel art={art} />
        <main className="mx-auto flex w-full max-w-105 flex-col justify-center py-6">
          <Brand className="mb-10 lg:hidden" />
          {form}
        </main>
      </div>
    );
  }
  return (
    <div className="flex flex-1 flex-col p-5 sm:p-11">
      <Glow scene="home" />
      <header>
        <Brand />
      </header>
      <main className="glass m-auto w-full max-w-115 rounded-lg p-6 shadow-panel sm:p-9">{form}</main>
    </div>
  );
}

export function Field({ className = "", ...props }: React.ComponentProps<typeof LabeledInput>) {
  return <LabeledInput {...props} className={`w-full ${className}`} />;
}

export function SubmitButton({ busy, children }: { busy: boolean; children: React.ReactNode }) {
  return (
    <button type="submit" disabled={busy} className={`${largeButton} w-full`}>
      {busy ? "Please wait…" : children}
    </button>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-md bg-red-soft px-4 py-3 text-red-deep">
      {message}
    </p>
  );
}
