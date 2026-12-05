import type { Metadata } from "next";
import { PlayFlow } from "@/components/play/PlayFlow";

export const metadata: Metadata = {
  title: "Probatio · Are you human?",
};

export default function PlayPage() {
  return <PlayFlow />;
}
