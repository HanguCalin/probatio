import type { Metadata } from "next";
import Link from "next/link";
import { Pictogram } from "@/components/play/Pictogram";

// Root 404: Next renders this for every URL no route matches (and for notFound()).
// Server Component on purpose: Next ships the root not-found with every page.
export const metadata: Metadata = {
  title: "Probatio · Page not found",
};

export default function NotFound() {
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
            <Pictogram name="cross" size={36} className="lg:size-11" />
          </span>
          <h1 className="text-[32px] leading-[1.05] font-extrabold lg:text-[48px]">Page not found</h1>
        </div>
      </section>

      <div className="mx-auto w-full max-w-xl px-5 pb-10 lg:max-w-3xl">
        <p className="mt-5 max-w-[40ch] text-[17px] leading-relaxed">
          There&apos;s nothing at this address: check the link, or start from the home page.
        </p>
        <div className="mt-6">
          <Link
            href="/"
            className="on-graphite flex min-h-16 w-full items-center justify-between gap-4 rounded-[10px] bg-graphite px-6 py-3 text-[21px] leading-tight font-extrabold text-panel transition-colors duration-150 hover:bg-graphite-hover active:translate-y-px motion-reduce:transition-none"
          >
            Go to the home page
            <Pictogram name="arrow" size={28} className="shrink-0 text-sign" />
          </Link>
        </div>
      </div>
    </main>
  );
}
