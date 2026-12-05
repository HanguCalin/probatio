// Authored single-stroke pictograms, airport-signage style: 24px grid, 2.25 stroke, round joins.

export type PictogramName =
  | "camera"
  | "pursuit"
  | "light"
  | "hand"
  | "mirror"
  | "check"
  | "cross"
  | "lock"
  | "arrow"
  | "dash";

const paths: Record<PictogramName, React.ReactNode> = {
  camera: (
    <>
      <rect x="2.5" y="7" width="19" height="13" rx="2" />
      <circle cx="12" cy="13.5" r="3.5" />
      <path d="M8.5 7l1.5-3h4l1.5 3" />
    </>
  ),
  pursuit: (
    <>
      <path d="M3 17c3-6 6-9 9-6s5 1 9-5" strokeDasharray="0.5 3.5" />
      <circle cx="19" cy="7.5" r="2.5" />
    </>
  ),
  light: (
    <>
      <rect x="7" y="3" width="10" height="18" rx="1.5" />
      <path d="M2.5 9v6M21.5 9v6M12 17.5h0" />
    </>
  ),
  hand: (
    <>
      <path d="M8 13V6.5a1.5 1.5 0 0 1 3 0V12" />
      <path d="M11 11V5a1.5 1.5 0 0 1 3 0v6" />
      <path d="M14 11.5V7a1.5 1.5 0 0 1 3 0v7c0 4-2.5 7-6 7-2.5 0-4-1.2-5.2-3.2L4 14.5a1.4 1.4 0 0 1 2.3-1.6L8 15" />
    </>
  ),
  mirror: (
    <>
      <path d="M12 3v18" strokeDasharray="2 2.5" />
      <path d="M9 8L4 12l5 4M15 8l5 4-5 4" />
    </>
  ),
  check: <path d="M4.5 12.5l5 5 10-11" />,
  cross: <path d="M6 6l12 12M18 6L6 18" />,
  lock: (
    <>
      <rect x="4.5" y="10.5" width="15" height="10.5" rx="1.5" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
    </>
  ),
  arrow: <path d="M4 12h15M13 6l6 6-6 6" />,
  dash: <path d="M6 12h12" />,
};

export function Pictogram({
  name,
  size = 24,
  className,
}: {
  name: PictogramName;
  size?: number;
  className?: string;
}) {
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
      {paths[name]}
    </svg>
  );
}
