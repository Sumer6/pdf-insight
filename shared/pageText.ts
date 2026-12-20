type PageItem =
  | { str: string; width?: number; transform?: number[]; hasEOL?: boolean }
  | { type: string };

export function pageText(items: PageItem[]) {
  return items
    .map((item) => {
      if (!("str" in item)) return "";
      // PDF.js can represent a gap between table cells as a single wide space.
      const fontSize = Math.abs(item.transform?.[0] ?? 0);
      const gap =
        item.str === " " && fontSize > 0 && (item.width ?? 0) > fontSize;
      return (gap ? "\t" : item.str) + (item.hasEOL ? "\n" : "");
    })
    .join("")
    .trim();
}
