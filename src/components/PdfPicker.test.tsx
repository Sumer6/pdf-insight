import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { FileInfo } from "./PdfPicker";
import { PageNotice } from "./Results";

it.each([
  [1, "1 strona"],
  [2, "2 strony"],
  [12, "12 stron"],
  [22, "22 strony"],
] as const)("shows file details for %i pages", (pages, label) => {
  const html = renderToStaticMarkup(
    <FileInfo metadata={{ fileName: "test.pdf", pages }} size={1500000} />,
  );
  expect(html).toContain("test.pdf");
  expect(html).toContain(label);
  expect(html).toContain("1,5 MB");
  expect(html).not.toContain("skan");
});
it("does not warn about a readable scan", () => {
  expect(renderToStaticMarkup(<PageNotice pages={[]} />)).toBe("");
});
it("identifies one unreadable page by its number", () => {
  expect(renderToStaticMarkup(<PageNotice pages={[11]} />)).toContain(
    "na stronie 11",
  );
});
