/** The shared skip control: every test renders it the whole time it is on screen (AGENTS.md §8). */
export function SkipButton({ onSkip, label = "Skip this test" }: { onSkip(): void; label?: string }) {
  return (
    <button
      type="button"
      data-testid="test-skip-btn"
      onClick={onSkip}
      className="min-h-14 w-full rounded-[10px] border-2 border-graphite px-6 py-2.5 text-[18px] leading-tight font-semibold transition-colors duration-150 hover:bg-panel"
    >
      {label}
    </button>
  );
}
