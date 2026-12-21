import { useEffect, useRef, useState } from "react";
import type { Analysis } from "../../shared/analysis";

type Props = { result: Analysis; onReset: () => void };

const moneyFormat = new Intl.NumberFormat("pl-PL", {
  useGrouping: "always",
  maximumFractionDigits: 20,
});

function AmountRows({ items }: { items: Analysis["amounts"] }) {
  return items.map(
    (
      { value, currency, context, page, sourcePageMismatch, verifiedInText },
      index,
    ) => (
      <div className="row" key={index}>
        <strong>
          {moneyFormat.format(value)} {currency}
        </strong>
        <div>
          {context}
          {page && (
            <div className="source">
              Strona {page}
              {sourcePageMismatch &&
                " · Kwotę znaleziono na innej stronie niż wskazał model. Sprawdź opis."}
              {verifiedInText === false &&
                " · Odczyt z obrazu. Sprawdź w oryginale."}
            </div>
          )}
        </div>
      </div>
    ),
  );
}

export function Amounts({
  amounts,
  omittedAmounts = [],
  unlistedAmounts = [],
}: Pick<Analysis, "amounts" | "omittedAmounts" | "unlistedAmounts">) {
  const needsReview = (item: Analysis["amounts"][number]) =>
    item.verifiedInText === false || item.sourcePageMismatch;
  const matched = amounts.filter((item) => !needsReview(item));
  const review = amounts.filter(needsReview);
  const shown = matched.length === 7 ? 7 : 6;
  return (
    <>
      <h2>Kwoty</h2>
      {!amounts.length && !omittedAmounts.length && !unlistedAmounts.length && (
        <p>Brak danych</p>
      )}
      {unlistedAmounts.length > 0 && (
        <div className="notice">
          <strong>Tylko w opisie AI</strong>
          <div>
            {unlistedAmounts
              .map(
                ({ value, currency }) =>
                  `${moneyFormat.format(value)} ${currency}`,
              )
              .join(" · ")}
          </div>
          Brak wskazania strony. Sprawdź w oryginale.
        </div>
      )}
      {omittedAmounts.length > 0 && (
        <div className="notice">
          <strong>
            Pominięte pozycje:{" "}
            {omittedAmounts.reduce((sum, item) => sum + item.count, 0)}
          </strong>
          <div>
            Nie udało się potwierdzić tych kwot w dokumencie. Sprawdź strony
            wskazane przez model:{" "}
            {omittedAmounts.map((item) => item.page).join(", ")}.
          </div>
        </div>
      )}
      {/* Folding a single row would only hide it, e.g. an invoice total. */}
      <AmountRows items={matched.slice(0, shown)} />
      {matched.length > shown && (
        <details className="more-amounts">
          <summary>Pozostałe kwoty ({matched.length - shown})</summary>
          <AmountRows items={matched.slice(shown)} />
        </details>
      )}
      {review.length > 0 && (
        <>
          <h3>Do sprawdzenia ({review.length})</h3>
          <AmountRows items={review} />
        </>
      )}
    </>
  );
}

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
      <section className="overview">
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
        <p className="ai-note">
          Podsumowanie, opisy i podział na organizacje i osoby tworzy AI.
          Aplikacja sprawdza w tekście PDF tylko kwoty i daty, a nie ich
          znaczenie ani kompletność wyniku. Ważne informacje sprawdź w
          oryginale.
        </p>
        <PageNotice pages={result.unreadablePages ?? []} />
        <nav aria-label="Sekcje wyniku">
          <a href="#amounts">Kwoty ({amounts.length})</a>
          <a href="#dates">Daty ({dates.length})</a>
          <a href="#entities">Organizacje i osoby</a>
          <a href="#export">JSON</a>
        </nav>
        <div className="insights">
          <div>
            <h3>Podsumowanie</h3>
            <p lang={doc.language}>{summary}</p>
          </div>
          <div>
            <h3>Kluczowe punkty</h3>
            <ul lang={doc.language}>
              {keyPoints.map((point, i) => (
                <li key={i}>{point}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>
      <section id="amounts" tabIndex={-1}>
        <Amounts
          amounts={amounts}
          omittedAmounts={result.omittedAmounts}
          unlistedAmounts={result.unlistedAmounts}
        />
      </section>
      <section id="dates" tabIndex={-1}>
        <h2>Daty</h2>
        {dates.length === 0 && <p>Brak danych</p>}
        {dates.map(({ date, context, verifiedInText }, i) => (
          <div className="row" key={i}>
            <strong>
              <time dateTime={date}>{date}</time>
            </strong>
            <div>
              {context}
              {verifiedInText === false && (
                <div className="source">
                  Nie znaleziono w tekście PDF. Sprawdź w oryginale.
                </div>
              )}
            </div>
          </div>
        ))}
      </section>
      <section id="entities" tabIndex={-1}>
        <h2>Organizacje</h2>
        <p>{entities.organizations.join(" · ") || "Brak danych"}</p>
        <h2>Osoby</h2>
        <p>{entities.people.join(" · ") || "Brak danych"}</p>
        <h2>Słowa kluczowe</h2>
        {keywords.length ? (
          <ul className="keywords">
            {keywords.map((word, i) => (
              <li key={i}>{word}</li>
            ))}
          </ul>
        ) : (
          <p>Brak danych</p>
        )}
      </section>
      <section id="export" tabIndex={-1}>
        <details>
          <summary>Podgląd JSON</summary>
          <pre tabIndex={0}>{json}</pre>
        </details>
        <div className="actions">
          <button className="secondary" onClick={copy}>
            Kopiuj JSON
          </button>
          <a href="#top">Wróć na górę ↑</a>
        </div>
        <div role="status">{copyStatus}</div>
      </section>
    </article>
  );
}
