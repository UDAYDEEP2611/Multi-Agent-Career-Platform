import { useState } from "react";
import { exportDocument } from "./pdfExport";

// The state of one page's PDF export: busy while the server makes the file,
// and its error, if any
export default function usePdfExport(kind) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // template: the design shown ({ kind: "portfolio" | "resume", id }), so the
  // server can tell a Pro design from a standard one
  const run = async (fileName, before, template) => {
    setBusy(true);
    setError("");
    try {
      await before?.();
      return await exportDocument({ kind, fileName, template });
    } catch (err) {
      setError(err.message);
      return null;
    } finally {
      setBusy(false);
    }
  };

  return { run, busy, error, clearError: () => setError("") };
}
