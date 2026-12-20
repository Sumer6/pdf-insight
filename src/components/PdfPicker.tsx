import { useRef, useState } from "react";
import { PdfError, readPdf, type PdfSelection } from "../lib/pdf";

async function openPdf(file: File) {
  const [pdf, worker] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  pdf.GlobalWorkerOptions.workerSrc = worker.default;
  return readPdf(file, pdf.getDocument);
}

export function PdfPicker() {
  const input = useRef<HTMLInputElement>(null);
  const [selection, setSelection] = useState<PdfSelection>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  async function select(files: FileList) {
    if (busy || !files.length) return;
    setSelection(undefined);
    if (files.length !== 1) {
      setError("Wybierz jeden dokument PDF.");
      return;
    }
    const file = files[0];
    setBusy(true);
    setError("");
    try {
      setSelection(await openPdf(file));
    } catch (e) {
      setError(
        e instanceof PdfError
          ? e.message
          : "Nie udało się otworzyć pliku. Spróbuj ponownie.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      <div
        className={drag ? "drop active" : "drop"}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          void select(e.dataTransfer.files);
        }}
      >
        <svg
          aria-hidden="true"
          width="48"
          height="48"
          viewBox="0 0 48 48"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
        >
          <path d="M27 5H12a3 3 0 0 0-3 3v32a3 3 0 0 0 3 3h24a3 3 0 0 0 3-3V17L27 5v12h12M24 35V22m-6 6 6-6 6 6" />
        </svg>
        <h2>Przeciągnij tutaj PDF</h2>
        <p>Maksymalnie 10 MB</p>
        <input
          hidden
          ref={input}
          type="file"
          accept=".pdf,application/pdf"
          onChange={(e) => {
            if (e.target.files) void select(e.target.files);
            e.target.value = "";
          }}
        />
        <button
          aria-describedby="pdf-privacy"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          {busy
            ? "Odczytywanie…"
            : error
              ? "Spróbuj ponownie"
              : selection
                ? "Zmień dokument"
                : "Wybierz plik"}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <div role="status">
        {busy && "Trwa odczytywanie tekstu…"}
        {selection && (
          <>
            <h2>{selection.metadata.fileName}</h2>
            <p>
              Liczba stron: {selection.metadata.pages} · Z odczytanym tekstem:{" "}
              {selection.texts.length - selection.emptyPages.length}
            </p>
            {selection.emptyPages.length > 0 && (
              <p>
                Strony bez odczytanego tekstu: {selection.emptyPages.join(", ")}
                . Mogą zawierać skany lub obrazy.
              </p>
            )}
          </>
        )}
      </div>
      <div className="privacy">
        <svg
          aria-hidden="true"
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M12 3 4 6v5c0 5 3 8 8 10 5-2 8-5 8-10V6z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
        <p id="pdf-privacy">
          Odczyt lokalny. Przesłanie dokumentu przez nasz serwer do OpenAI
          następuje wyłącznie po uruchomieniu analizy AI.
        </p>
      </div>
    </section>
  );
}
