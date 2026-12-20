import { createRoot } from "react-dom/client";
import { PdfPicker } from "./components/PdfPicker";
import "./style.css";

createRoot(document.getElementById("root")!).render(
  <main>
    <header>
      PDF <span>Insight</span>
    </header>
    <h1>Analiza dokumentu PDF</h1>
    <PdfPicker />
  </main>,
);
