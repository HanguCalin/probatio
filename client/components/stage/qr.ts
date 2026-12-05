import QRCode from "qrcode";

/**
 * A QR code as one SVG path (one 1×1 square per dark module), so it renders crisp at any size with
 * no canvas or data URL. `size` is the module count per side, without the quiet zone.
 */
export function qrPath(text: string): { size: number; d: string } {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
  let d = "";
  for (let y = 0; y < modules.size; y++) {
    for (let x = 0; x < modules.size; x++) {
      if (modules.get(y, x)) d += `M${x} ${y}h1v1h-1z`;
    }
  }
  return { size: modules.size, d };
}
