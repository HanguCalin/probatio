import Link from "next/link";
import type { ReactNode } from "react";
import { Pictogram, type PictogramName } from "@/components/play/Pictogram";

// The top of every page (DESIGN.md: Head Rule, sign band). No hooks, so Server Components
// such as the root 404 can use it too.

/**
 * Head rule: the wordmark left, the status line (or the motto) right, a 2px graphite rule below.
 * `home`: the wordmark links to `/`. Leave it off while a run is under way, so a stray tap can't end it.
 * `motto`: show "Errare humanum est" on the right, for pages without a status line; it can't be combined with `status`.
 */
export function HeadRule(
  props: { home?: boolean } & ({ motto: true; status?: never } | { motto?: false; status?: string | null }),
) {
  const { home = false } = props;
  return (
    <header className="border-b-2 border-graphite">
      <div className="mx-auto flex w-full max-w-xl items-center justify-between gap-4 px-5 py-3.5 lg:max-w-3xl">
        {home ? (
          <Link href="/" className="-my-2.5 py-2.5 text-[17px] font-extrabold underline decoration-transparent hover:decoration-current">
            Probatio
          </Link>
        ) : (
          <span className="text-[17px] font-extrabold">Probatio</span>
        )}
        {props.motto ? (
          <span lang="la" className="text-right text-[14px] font-semibold">
            Errare humanum est
          </span>
        ) : (
          props.status && <span className="text-right text-[14px] font-semibold tabular-nums">{props.status}</span>
        )}
      </div>
    </header>
  );
}

/**
 * Static yellow sign band: pictogram tile and the page title. The play flow's gate band
 * (`GateBand`: live region, number tile, arrow, terminus colours) lives in PlayFlow.
 */
export function SignBand({ picto, children }: { picto: PictogramName; children: ReactNode }) {
  return (
    <section className="bg-sign text-graphite">
      <div className="mx-auto grid w-full max-w-xl grid-cols-[auto_1fr] items-center gap-4 px-5 py-6 lg:max-w-3xl lg:gap-6 lg:py-9">
        <span className="grid size-16 place-items-center rounded-lg bg-graphite text-sign lg:size-20">
          <Pictogram name={picto} size={36} className="lg:size-11" />
        </span>
        <h1 className="text-[32px] leading-[1.05] font-extrabold lg:text-[48px]">{children}</h1>
      </div>
    </section>
  );
}
