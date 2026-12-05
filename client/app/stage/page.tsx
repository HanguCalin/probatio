import type { Metadata } from "next";
import { StageView } from "@/components/stage/StageView";

export const metadata: Metadata = {
  title: "Probatio · Stage",
};

export default function StagePage() {
  return <StageView />;
}
