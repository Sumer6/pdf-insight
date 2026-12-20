import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import "./style.css";

function App() {
  const [status, setStatus] = useState("Sprawdzanie połączenia z API…");
  useEffect(() => {
    const base = import.meta.env.VITE_API_URL || "";
    fetch(base + "/api/health", { signal: AbortSignal.timeout(5000) })
      .then(async (response) => {
        if (!response.ok || (await response.json()).status !== "ok")
          throw new Error();
        setStatus("Połączono z API");
      })
      .catch(() => setStatus("Nie udało się połączyć z API."));
  }, []);
  return (
    <main>
      <h1>
        PDF <span>Insight</span>
      </h1>
      <p role="status">{status}</p>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
