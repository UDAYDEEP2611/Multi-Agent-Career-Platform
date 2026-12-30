import { useState } from "react";
import { createPortal } from "react-dom";
import { PRINT_MARK } from "../../branding";
import { usePlan, wantsCleanExport } from "../Billing/planStore";
import "./printMark.css";

// Drawn this many times finer than the page needs, so it stays sharp when zoomed
const DETAIL = 8;
const CSS_PX_PER_PT = 96 / 72;

// The trademark text as a transparent PNG. A picture, not text: a PDF keeps it
// out of the text layer, so ATS parsing and copy-paste never see it.
function drawMark() {
  const { text, fontFamily, fontWeight, sizePt, color, opacity } = PRINT_MARK;
  const fontPx = sizePt * CSS_PX_PER_PT * DETAIL;
  const font = `${fontWeight} ${fontPx}px ${fontFamily}`;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return "";
  context.font = font;
  canvas.width = Math.ceil(context.measureText(text).width) + 2;
  canvas.height = Math.ceil(fontPx * 1.3);
  // Resizing the canvas resets its state
  context.font = font;
  context.textBaseline = "middle";
  context.fillStyle = `rgba(${color}, ${opacity})`;
  context.fillText(text, 1, canvas.height / 2);
  return canvas.toDataURL("image/png");
}

// Hidden on screen; on every printed page it sits in the bottom-right corner.
// Mounted once for the whole app, straight under <body>, so the print styles
// that hide everything except a resume or letter leave it alone.
export default function PrintMark() {
  const [src] = useState(drawMark);
  const plan = usePlan();
  // Pro, with the mark switched off. Downloads are made by the server, which
  // checks the plan itself; this covers the browser's own print (and the demo).
  if (!src || wantsCleanExport(plan)) return null;

  return createPortal(
    <img
      className="uuv-print-mark"
      src={src}
      alt=""
      aria-hidden="true"
      style={{
        height: `${PRINT_MARK.sizePt * 1.3}pt`,
        right: PRINT_MARK.right,
        bottom: PRINT_MARK.bottom
      }}
    />,
    document.body
  );
}
