import { publicUrl } from "../../staticSite";
import "./brandMark.css";

// A faint trademark: the logo and an italic UltraUnityVerse™, barely there
// until you look for it (it comes forward on hover or focus).
// variant: "page" sits in the screen's corner over any background;
// "paper" sits on a white resume page. Neither is printed.
export default function BrandMark({ variant = "page", className = "" }) {
  return (
    <a
      href={publicUrl("")}
      className={`uuv-mark uuv-mark-${variant} d-print-none ${className}`.trim()}
      aria-label="Made with UltraUnityVerse"
      title="Made with UltraUnityVerse™"
    >
      <img src={publicUrl("logo-icon.png")} alt="" width="16" height="16" />
      <em>UltraUnityVerse</em><sup>™</sup>
    </a>
  );
}
