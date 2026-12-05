// TEMPORARY STUB: replace with the real trap component from components/traps/ (lane A: faint_pixels,
// hidden_dom and X-ray) when it merges. The whole integration point is this file:
//   <TrapsStub traps={…} onDecoyClick={…} />  renders session A's traps inside the payment form
//   readTrips(formData, traps, clicked)       returns the tripped traps for trap_fields
// This stub renders the hidden_dom channel only (no faint pixels, no X-ray). Trap copy is exempt
// from contrast and accessibility rules (DESIGN.md, Trap Exemption Rule): keep it hidden.
import type { Trap } from "@/lib/api/types";

/** Visually hidden and out of the accessibility tree and the tab order. */
const HIDDEN = "sr-only";

export function TrapsStub({ traps, onDecoyClick }: { traps: Trap[]; onDecoyClick: (id: string) => void }) {
  return (
    <div className={HIDDEN} aria-hidden="true">
      {traps.map((t) => {
        const copy = t.label ?? t.text ?? "";
        if (t.type === "ghost_field") {
          return (
            <label key={t.id}>
              {copy}
              <input type="text" name={t.id} tabIndex={-1} autoComplete="off" defaultValue="" />
            </label>
          );
        }
        if (t.type === "decoy_shortcut") {
          return (
            <button key={t.id} type="button" tabIndex={-1} onClick={() => onDecoyClick(t.id)}>
              {copy}
            </button>
          );
        }
        return <p key={t.id}>{copy}</p>;
      })}
    </div>
  );
}

/**
 * Tripped traps, read when the form is submitted: a ghost field's value (read from the form data,
 * so a value set by script without input events still counts) and `true` for each clicked decoy.
 * Format rules are not detected by this stub.
 */
export function readTrips(form: FormData, traps: readonly Trap[], clicked: ReadonlySet<string>): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const t of traps) {
    if (t.type === "ghost_field") {
      const v = form.get(t.id);
      if (typeof v === "string" && v.trim() !== "") out[t.id] = v;
    } else if (t.type === "decoy_shortcut" && clicked.has(t.id)) {
      out[t.id] = true;
    }
  }
  return out;
}
