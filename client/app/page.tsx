import Link from "next/link";

// Dev index only: the real entry points are /play (QR), /stage (projector), /bank (demo).
export default function Home() {
  return (
    <main className="p-6">
      <h1>Probatio</h1>
      <ul>
        <li><Link href="/play">Play</Link></li>
        <li><Link href="/stage">Stage</Link></li>
        <li><Link href="/bank">Bank</Link></li>
      </ul>
    </main>
  );
}
