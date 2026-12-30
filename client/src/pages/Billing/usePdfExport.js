import { useState } from "react";
import { exportDocument } from "./pdfExport";

// The state of one page's PDF export: busy while the server makes the file,
// and its error, if any
export default function usePdfExport(kind) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async (fileName, before) => {
    setBusy(true);
    setError("");
    try {
      await before?.();
      return await exportDocument({ kind, fileName });
    } catch (err) {
      setError(err.message);
      return null;
    } finally {
      setBusy(false);
    }
  };

  return { run, busy, error, clearError: () => setError("") };
}
