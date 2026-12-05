import type { Metadata } from "next";
import { BankScene } from "@/components/bank/BankScene";

export const metadata: Metadata = {
  title: "Nummus · Payments",
};

export default function BankPage() {
  return <BankScene />;
}
