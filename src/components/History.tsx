import type { HistoryEntry } from "../lib/history";

type Props = {
  entries: HistoryEntry[];
  onOpen: (entry: HistoryEntry) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
};

const savedFormat = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "short",
  timeStyle: "short",
});

export function History({ entries, onOpen, onRemove, onClear }: Props) {
  if (!entries.length) return null;
  return (
    <section className="history" aria-labelledby="history-heading">
      <h2 id="history-heading">Historia analiz</h2>
      <p className="hint">
        Wyniki analiz (bez plików PDF) są zapisane tylko w tej przeglądarce.
        Możesz je usunąć w każdej chwili.
      </p>
      <ul>
        {entries.map((entry) => {
          const doc = entry.result.document;
          return (
            <li key={entry.id}>
              <div>
                <strong>{doc.title ?? doc.fileName}</strong>
                <span>
                  {doc.fileName} · {doc.type} ·{" "}
                  {savedFormat.format(new Date(entry.savedAt))}
                </span>
              </div>
              <div className="actions">
                <button className="secondary" onClick={() => onOpen(entry)}>
                  Otwórz
                </button>
                <button
                  className="secondary"
                  onClick={() => onRemove(entry.id)}
                  aria-label={`Usuń ${doc.fileName} z historii`}
                >
                  Usuń
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <button className="secondary" onClick={onClear}>
        Wyczyść historię
      </button>
    </section>
  );
}
