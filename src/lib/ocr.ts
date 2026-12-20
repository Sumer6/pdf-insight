import type { PDFPageProxy } from "pdfjs-dist";
import { createWorker, OEM, PSM } from "tesseract.js";
import workerPath from "tesseract.js/dist/worker.min.js?url";
import corePath from "tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url";
import language from "@tesseract.js-data/pol/4.0.0_best_int/pol.traineddata.gz?url";

export async function startOcr() {
  const worker = await createWorker("pol", OEM.LSTM_ONLY, {
    langPath: new URL(".", new URL(language, location.href)).href,
    workerPath,
    corePath: corePath.split("?")[0],
    errorHandler: () => undefined,
    workerBlobURL: false,
    cacheMethod: "none",
  });
  return {
    async recognize(page: PDFPageProxy) {
      const { width, height } = page.getViewport({ scale: 1 });
      const scale = Math.min(
        2,
        3200 / Math.max(width, height),
        Math.sqrt(4_000_000 / (width * height)),
      );
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      try {
        await page.render({ canvas, viewport }).promise;
        await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
        return (await worker.recognize(canvas)).data.text;
      } finally {
        canvas.width = canvas.height = 0;
      }
    },
    async close() {
      await worker.terminate();
    },
  };
}
