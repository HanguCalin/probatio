import { SkipButton } from "./SkipButton";

/** Stand-in until a lane replaces its test's index.tsx. */
export function Placeholder({ onSkip }: { onSkip(): void }) {
  return (
    <div className="mt-4 flex flex-col gap-4">
      <p className="border-2 border-graphite bg-panel px-4 py-3 text-[15px] leading-snug">
        This test is still being built. Skip it for now to see the next gate.
      </p>
      <SkipButton onSkip={onSkip} />
    </div>
  );
}
