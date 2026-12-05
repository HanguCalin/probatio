import Link from "next/link";
import { Pictogram } from "@/components/play/Pictogram";

// Home: the way in for people who type the bare address. The demo itself starts from
// /play (QR), /stage (projector) and /bank; this page only points at them.
const PAGES = [
  { href: "/play", name: "Play", what: "Take the check here: a few short tests, about a minute." },
  { href: "/stage", name: "Stage", what: "The projector view: humans and bots, scored side by side." },
  { href: "/bank", name: "Bank", what: "A demo bank where an AI agent tries to pay an invoice." },
] as const;

export default function Home() {
  return (
    <main className="flex min-h-dvh flex-col">
      <header className="border-b-2 border-graphite">
        <div className="mx-auto flex w-full max-w-xl items-center justify-between gap-4 px-5 py-3.5 lg:max-w-3xl">
          <span className="text-[17px] font-extrabold">Probatio</span>
          <span lang="la" className="text-right text-[14px] font-semibold">
            Errare humanum est
          </span>
        </div>
      </header>

      <section className="bg-sign text-graphite">
        <div className="mx-auto grid w-full max-w-xl grid-cols-[auto_1fr] items-center gap-4 px-5 py-6 lg:max-w-3xl lg:gap-6 lg:py-9">
          <span className="grid size-16 place-items-center rounded-lg bg-graphite text-sign lg:size-20">
            <Pictogram name="hand" size={36} className="lg:size-11" />
          </span>
          <h1 className="text-[32px] leading-[1.05] font-extrabold lg:text-[48px]">Are you human?</h1>
        </div>
      </section>

      <div className="mx-auto w-full max-w-xl px-5 pb-10 lg:max-w-3xl">
        <p className="mt-5 max-w-[40ch] text-[17px] leading-relaxed">
          Probatio checks whether you&apos;re human with a few short live tests, then explains the score it
          gives you.
        </p>

        <nav aria-label="Pages">
          <ul className="mt-6 border-t-2 border-graphite">
            {PAGES.map((p) => (
              <li key={p.href} className="border-b border-rule">
                <Link
                  href={p.href}
                  className="-mx-3 grid min-h-16 grid-cols-[1fr_auto] items-center gap-4 px-3 py-3 transition-colors duration-150 hover:bg-panel focus-visible:outline-offset-[-3px] motion-reduce:transition-none"
                >
                  <span>
                    <span className="block text-[21px] leading-tight font-extrabold">{p.name}</span>
                    <span className="mt-0.5 block text-[15px] leading-snug text-muted">{p.what}</span>
                  </span>
                  <Pictogram name="arrow" size={28} className="shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </main>
  );
}
