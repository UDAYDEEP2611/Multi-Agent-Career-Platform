import { publicUrl } from "../../staticSite";
import { LOGO_ALT, LOGO_FILE } from "../../branding";
import "./brandLogo.css";

// The one place the logo is drawn. size is in pixels (the logo is square);
// decorative logos next to the name pass alt="" so screen readers skip them.
export default function BrandLogo({ size = 36, alt = LOGO_ALT, className = "" }) {
  return (
    <img
      src={publicUrl(LOGO_FILE)}
      alt={alt}
      width={size}
      height={size}
      className={`uuv-logo ${className}`.trim()}
      style={{ "--uuv-logo-size": `${size}px` }}
      decoding="async"
    />
  );
}
