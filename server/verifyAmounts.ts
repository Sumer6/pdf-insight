import type { Analysis, ExtractedAmount } from "../shared/analysis.ts";
import { indexMoney, parseMoney } from "./money.ts";
import type { Scan } from "../shared/upload.ts";

// Mentioned by the model, with no corresponding extraction or reliable page.
// Never use a summary as evidence that the amount is in the PDF.
export function findUnlistedAmounts(
  narrative: string,
  candidates: ExtractedAmount[],
) {
  return amountsMissingFrom(
    narrative,
    candidates.map(({ printed, currency }) => currency + parseMoney(printed)),
  );
}

// Amounts with a currency in the narrative whose currency + value is not listed.
export function amountsMissingFrom(narrative: string, listedKeys: string[]) {
  const listed = new Set(listedKeys);
  const mentions = [];
  for (const [value, currencies] of indexMoney(narrative, "narrative").prices) {
    for (const currency of currencies) {
      if (!listed.has(currency + value)) mentions.push({ value, currency });
    }
  }
  return mentions;
}

export async function verifyAmounts(
  candidates: ExtractedAmount[],
  pageCount: number,
  unreadable: number[],
  readPage: (page: number) => Promise<string>,
  signal: AbortSignal,
  scans: Scan[] = [],
) {
  const ocr = new Map(scans.map((s) => [s.page, indexMoney(s.text).prices]));
  const indexes = new Map<number, ReturnType<typeof indexMoney>>();
  const amounts: Analysis["amounts"] = [];
  const omitted = new Map<number, number>();
  async function load(page: number) {
    signal.throwIfAborted();
    const cached = indexes.get(page);
    if (cached) return cached;
    const index = indexMoney(await readPage(page));
    indexes.set(page, index);
    return index;
  }

  async function locate({
    page,
    printed,
    currency,
    context,
  }: ExtractedAmount): Promise<Analysis["amounts"][number] | undefined> {
    const value = parseMoney(printed);
    if (value === undefined || unreadable.includes(page)) return;
    const price = { value, currency, context, page };
    const source = await load(page);
    if (source.empty) {
      const prices = ocr.get(page);
      return {
        ...price,
        verifiedInText: false,
        ...(prices && { ocrMatch: prices.get(value)?.has(currency) ?? false }),
      };
    }
    if (source.prices.get(value)?.has(currency))
      return { ...price, verifiedInText: true };
    // A local percentage, quantity or different currency is not a page offset.
    if (source.seen.has(value)) return;
    let alternative: number | undefined;
    for (let n = 1; n <= pageCount; n++) {
      if (n === page || unreadable.includes(n)) continue;
      if (!(await load(n)).prices.get(value)?.has(currency)) continue;
      if (alternative !== undefined) return;
      alternative = n;
    }
    if (alternative !== undefined)
      return {
        ...price,
        page: alternative,
        verifiedInText: true,
        sourcePageMismatch: true,
      };
  }
  for (const candidate of candidates) {
    const match = await locate(candidate);
    if (match) amounts.push(match);
    else omitted.set(candidate.page, (omitted.get(candidate.page) ?? 0) + 1);
  }
  const omittedAmounts = Array.from(omitted, ([page, count]) => ({
    page,
    count,
  })).sort((a, b) => a.page - b.page);
  return { amounts, omittedAmounts };
}
