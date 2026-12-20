import { useRef, useState } from "react";
import { PdfError, readPdf, type PdfSelection } from "../lib/pdf";
import { analyzePdf } from "../api/analyze";
import type { Analysis } from "../../shared/analysis";
import { Results } from "./Results";
import { History } from "./History";
import {
  browserStorage,
  clearHistory,
  loadHistory,
  removeFromHistory,
  saveToHistory,
} from "../lib/history";

async function openPdf(file: File) {
  const [pdf, worker] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  pdf.GlobalWorkerOptions.workerSrc = worker.default;
  return readPdf(file, pdf.getDocument);
}

export function FileInfo({
  metadata,
  size,
}: {
  metadata: PdfSelection["metadata"];
  size: number;
}) {
  const form = new Intl.PluralRules("pl").select(metadata.pages);
  const unit = form === "one" ? "strona" : form === "few" ? "strony" : "stron";
  const bytes = size >= 1_000_000 ? size / 1_000_000 : size / 1000;
  const amount = bytes.toLocaleString("pl-PL", { maximumFractionDigits: 2 });
  return (
    <>
      <h2>{metadata.fileName}</h2>
      <p>
        {metadata.pages} {unit} · {amount} {size >= 1_000_000 ? "MB" : "kB"}
      </p>
    </>
  );
}

const storage = browserStorage();

export function PdfPicker() {
  const input = useRef<HTMLInputElement>(null);
  const choose = useRef<HTMLButtonElement>(null);
  const [selection, setSelection] = useState<PdfSelection>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [result, setResult] = useState<Analysis>();
  const [history, setHistory] = useState(() => loadHistory(storage));
  async function run() {
    if (!selection || busy) return;
    setBusy(true);
    setError("");
    try {
      const analysis = await analyzePdf(selection);
      setResult(analysis);
      saveToHistory(storage, analysis);
      setHistory(loadHistory(storage));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Błąd analizy.");
    } finally {
      setBusy(false);
    }
  }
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
  if (result)
    return (
      <Results
        result={result}
        onReset={() => {
          setResult(undefined);
          setSelection(undefined);
          requestAnimationFrame(() => {
            choose.current?.focus();
            window.scrollTo(0, 0);
          });
        }}
      />
    );
  return (
    <section>
      <div
        className={`drop ${drag ? "active" : ""} ${selection ? "selected" : ""}`}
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
        {selection ? (
          <FileInfo metadata={selection.metadata} size={selection.file.size} />
        ) : (
          <>
            <h2>Przeciągnij tutaj PDF</h2>
            <p>Maksymalnie 10 MB</p>
          </>
        )}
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
          ref={choose}
          className={selection ? "secondary" : ""}
          aria-describedby="pdf-privacy"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          {selection
            ? "Zmień dokument"
            : busy
              ? "Odczytywanie…"
              : error
                ? "Spróbuj ponownie"
                : "Wybierz plik"}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <div role="status" className="sr-only">
        {busy &&
          (selection ? "Trwa analiza dokumentu…" : "Trwa odczytywanie tekstu…")}
      </div>
      {selection && (
        <button
          className="analyze"
          aria-describedby="pdf-privacy"
          disabled={busy}
          onClick={run}
        >
          {busy
            ? "Analizowanie…"
            : error
              ? "Ponów analizę"
              : "Analizuj dokument"}
        </button>
      )}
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
          Odczyt odbywa się lokalnie. Po uruchomieniu analizy nasz serwer
          przesyła plik PDF do OpenAI.
        </p>
      </div>
      <History
        entries={history}
        onOpen={(entry) => {
          setError("");
          setResult(entry.result);
        }}
        onRemove={(id) => {
          removeFromHistory(storage, id);
          setHistory(loadHistory(storage));
        }}
        onClear={() => {
          clearHistory(storage);
          setHistory([]);
        }}
      />
    </section>
  );
}
