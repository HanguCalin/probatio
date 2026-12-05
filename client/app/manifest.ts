import type { MetadataRoute } from "next";

// Minimal PWA manifest (TASKS: "Next.js app shell (PWA)"): add to home screen, opens on /play.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Probatio",
    short_name: "Probatio",
    description: "Errare humanum est. A few short tests that look for the imperfections only people make.",
    start_url: "/play",
    display: "standalone",
    background_color: "#e6e6e1",
    theme_color: "#ffcc00",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
