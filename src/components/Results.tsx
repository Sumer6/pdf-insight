import { useEffect, useRef, useState } from "react";
import type { Analysis } from "../../shared/analysis";

type Props = { result: Analysis; onReset: () => void };

export function PageNotice({ pages }: { pages: number[] }) {
  if (!pages.length) return null;
  return (
    <p className="notice">
      AI zgłosiła problem z odczytem treści{" "}
      {pages.length === 1 ? "na stronie" : "na stronach"} {pages.join(", ")}.
      Sprawdź te informacje w oryginale.
    </p>
  );
}

export function Results({ result, onReset }: Props) {
  const {
    document: doc,
    summary,
    keyPoints,
    entities,
    amounts,
    dates,
    keywords,
  } = result;
  const heading = useRef<HTMLHeadingElement>(null);
  const [copyStatus, setCopyStatus] = useState("");
  const json = JSON.stringify(result, null, 2);
  useEffect(() => {
    heading.current?.focus();
    window.scrollTo(0, 0);
  }, []);
  function download() {
    const url = URL.createObjectURL(
      new Blob([json], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = doc.fileName.replace(/\.pdf$/i, ".json");
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(json);
      setCopyStatus("Skopiowano JSON.");
    } catch {
      setCopyStatus(
        "Brak dostępu do schowka. Zaznacz tekst w podglądzie i skopiuj go ręcznie.",
      );
    }
  }
  return (
    <article className="results">
      <div className="actions">
        <button className="secondary" onClick={onReset}>
          Nowa analiza
        </button>
        <button onClick={download}>Pobierz JSON</button>
      </div>
      <section>
        <div className="eyebrow">
          {doc.type} · {doc.language.toUpperCase()}
        </div>
        <h2 className="title" ref={heading} tabIndex={-1}>
          {doc.title ?? doc.fileName}
        </h2>
        <p className="meta">
          {doc.title && doc.fileName + " · "}Liczba stron: {doc.pages} · Data:{" "}
          {doc.date ?? "brak danych"}
        </p>
        <PageNotice pages={result.unreadablePages ?? []} />
        <h3>Podsumowanie</h3>
        <p lang={doc.language}>{summary}</p>
        <h3>Kluczowe punkty</h3>
        <ul lang={doc.language}>
          {keyPoints.map((point, i) => (
            <li key={i}>{point}</li>
          ))}
        </ul>
      </section>
      <section>
        <h2>Kwoty</h2>
        {amounts.length === 0 && <p>Brak danych</p>}
        {amounts.map(({ value, currency, context }, i) => (
          <div className="row" key={i}>
            <strong>
              {value.toLocaleString("pl-PL", { maximumFractionDigits: 20 })}{" "}
              {currency}
            </strong>
            <div>{context}</div>
          </div>
        ))}
        <h2>Daty</h2>
        {dates.length === 0 && <p>Brak danych</p>}
        {dates.map(({ date, context }, i) => (
          <div className="row" key={i}>
            <strong>{date}</strong>
            <div>{context}</div>
          </div>
        ))}
        <h2>Organizacje</h2>
        <p>{entities.organizations.join(" · ") || "Brak danych"}</p>
        <h2>Osoby</h2>
        <p>{entities.people.join(" · ") || "Brak danych"}</p>
        <h2>Słowa kluczowe</h2>
        <p>{keywords.join(" · ") || "Brak danych"}</p>
      </section>
      <section>
        <details>
          <summary>Podgląd JSON</summary>
          <pre tabIndex={0}>{json}</pre>
        </details>
        <div className="actions">
          <button className="secondary" onClick={copy}>
            Kopiuj JSON
          </button>
          <button onClick={download}>Pobierz JSON</button>
        </div>
        <div role="status">{copyStatus}</div>
      </section>
    </article>
  );
}
