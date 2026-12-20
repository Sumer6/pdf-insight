// Money has at most two decimal places, so groups of exactly three digits
// after "," or "." are thousands (25,000 / 1.200 / 1,200,000).
export function parseMoney(raw: string): number | undefined {
  const s = raw
    .trim()
    .replace(/[\u00a0\u202f]/g, " ")
    .replace(/^−/, "-");
  let normalized: string;
  if (/^[+-]?(?:\d+|\d{1,3}(?: \d{3})+)(?:[.,]\d{1,2})?$/.test(s)) {
    normalized = s.replaceAll(" ", "").replace(",", ".");
  } else if (/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(s)) {
    normalized = s.replaceAll(",", "");
  } else if (/^[+-]?\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(s)) {
    normalized = s.replaceAll(".", "").replace(",", ".");
  } else return undefined;
  const value = Number(normalized);
  return Math.abs(value) <= Number.MAX_SAFE_INTEGER / 100 ? value : undefined;
}

const currencies = new Set(Intl.supportedValuesOf("currency"));
function currencyCode(unit?: string) {
  if (unit === "zł") return "PLN";
  if (unit === "€") return "EUR";
  if (unit === "£") return "GBP";
  if (unit === "US$" || unit === "$") return "USD";
  return unit && currencies.has(unit) ? unit : undefined;
}

function invoiceCurrency(source: string) {
  if (
    !/\b(?:waluta|currency|netto|brutto|subtotal|gross|total)\b/i.test(source)
  )
    return;
  const units = new Set<string>();
  for (const match of source.matchAll(/zł|€|£|US\$|\b[A-Z]{3}\b/g)) {
    const code = currencyCode(match[0]);
    if (code) units.add(code);
  }
  if (units.size === 1) return [...units][0];
}

// Keep numerical evidence only. A local percentage or quantity can rule out
// a false match with a price found elsewhere in the PDF.
export function indexMoney(text: string, mode: "page" | "narrative" = "page") {
  const seen = new Set<number>();
  const prices = new Map<number, Set<string>>();
  const source = text
    .replace(/\b\d{4}-\d{2}-\d{2}\b|\b\d+(?:\/\d+)+\b/g, "#")
    .replace(/[\u00a0\u202f]/g, " ")
    .replace(/(\d)\r?\n(?=\d{3}[.,]\d{1,2}\b)/g, "$1 ");
  const tableCurrency = mode === "page" ? invoiceCurrency(source) : undefined;
  const numbers = /[+−-]?(?:\d{1,3}(?: \d{3})+|\d+)(?:[.,]\d+)*/g;
  for (const item of source.matchAll(numbers)) {
    const value = parseMoney(item[0]);
    if (value === undefined) continue;
    seen.add(value);
    const end = item.index + item[0].length;
    const after = source.slice(end, end + 16);
    if (/^\s*%/.test(after)) continue;
    const before = source.slice(Math.max(0, item.index - 16), item.index);
    const suffix = currencyCode(after.match(/^[ \t]*(zł|€|£|[A-Z]{3}\b)/)?.[1]);
    const prefix = currencyCode(
      before.match(/(zł|€|£|US\$|\$|\b[A-Z]{3})(?:[ \t]*\$)?[ \t]*$/)?.[1],
    );
    // Decimal invoice cells can share a currency declared once in the header.
    const decimal = /[.,]\d{2}$/.test(item[0]);
    const code = suffix ?? prefix ?? (decimal ? tableCurrency : undefined);
    if (!code && !decimal) continue;
    const labels = prices.get(value) ?? new Set<string>();
    if (code) labels.add(code);
    prices.set(value, labels);
  }
  return { empty: !text.trim(), seen, prices };
}

export function containsAmount(text: string, value: number, currency?: string) {
  const { prices } = indexMoney(text);
  return currency
    ? (prices.get(value)?.has(currency) ?? false)
    : prices.has(value);
}
