import { createWorker, PSM } from "tesseract.js";

type OcrWorker = Awaited<ReturnType<typeof createWorker>>;

let workerPromise: Promise<OcrWorker> | null = null;

async function getWorker(): Promise<OcrWorker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const worker = await createWorker("eng");
      await worker.setParameters({
        tessedit_char_whitelist: "0123456789",
        tessedit_pageseg_mode: PSM.SINGLE_WORD,
      });
      return worker;
    })();
  }
  return workerPromise;
}

export async function recognizeDigits(canvas: HTMLCanvasElement): Promise<{ text: string; confidence: number }> {
  const worker = await getWorker();
  const result = await worker.recognize(canvas);
  return { text: result.data.text ?? "", confidence: result.data.confidence ?? 0 };
}
