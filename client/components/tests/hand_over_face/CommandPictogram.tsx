// Command hints in the shared pictogram style (components/play/Pictogram.tsx): 24px grid,
// single stroke 2.25, round caps and joins, current colour. Drawn as the user sees themselves
// in the mirrored preview, so their left eye is on the picture's left.
import type { CommandId } from "./features";

const paths: Record<CommandId, React.ReactNode> = {
  cover_left_eye_right_hand: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M15.5 10.5h0M9.5 16c1.5 1 3.5 1 5 0" />
      <rect x="3" y="7.5" width="9" height="5" rx="2.5" />
    </>
  ),
  touch_nose: (
    <>
      <circle cx="12" cy="11" r="8" />
      <path d="M8.5 9h0M15.5 9h0M12 12.5h0" />
      <path d="M21 21.5l-6.5-7" />
    </>
  ),
  turn_head_left_right: (
    <>
      <circle cx="12" cy="9" r="6" />
      <path d="M3.5 19.5h17M7 16.5l-3.5 3 3.5 3M17 16.5l3.5 3-3.5 3" />
    </>
  ),
  show_three_fingers: (
    <>
      <path d="M8 12V4.5M12 12V3M16 12V4.5" />
      <path d="M6 11.5v3.5c0 3.5 2.5 6 6 6s6-2.5 6-6v-3.5" />
    </>
  ),
};

export function CommandPictogram({ command, size = 24, className }: { command: CommandId; size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.25}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {paths[command]}
    </svg>
  );
}
