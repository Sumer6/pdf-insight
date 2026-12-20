import { z } from "zod";

// ISO 639-1. Locale parsers also accept unassigned two-letter codes.
const languages = new Set(
  `aa ab ae af ak am an ar as av ay az
ba be bg bh bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz
ee el en eo es et eu fa ff fi fj fo fr fy ga gd gl gn gu gv
ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu ja jv
ka kg ki kj kk kl km kn ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv
mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny
oc oj om or os pa pi pl ps pt qu rm rn ro ru rw
sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw
ta te tg th ti tk tl tn to tr ts tt tw ty ug uk ur uz ve vi vo
wa wo xh yi yo za zh zu`.split(/\s+/),
);
const currencies = new Set(Intl.supportedValuesOf("currency"));
const text = z.string().trim().min(1);
const date = z.iso.date();
const documentInfo = z.strictObject({
  language: z.string().refine((code) => languages.has(code)),
  type: z.enum(["faktura", "umowa", "oferta", "raport", "inne"]),
  title: text.nullable(),
  date: date.nullable(),
});

export const metadataSchema = z.strictObject({
  fileName: z.string().regex(/^[^/\\\p{Cc}]+\.pdf$/iu),
  pages: z.int().positive(),
});

const fields = {
  summary: text,
  keyPoints: z.array(text).min(3).max(7),
  entities: z.strictObject({
    organizations: z.array(text),
    people: z.array(text),
  }),
  amounts: z.array(
    z.strictObject({
      value: z.number(),
      currency: z.string().refine((code) => currencies.has(code)),
      context: text,
    }),
  ),
  dates: z.array(z.strictObject({ date, context: text })),
  keywords: z.array(text),
};

function validSummary({
  document,
  summary,
}: {
  document: { language: string };
  summary: string;
}) {
  if (!languages.has(document.language)) return false;
  const segmenter = new Intl.Segmenter(document.language, {
    granularity: "sentence",
  });
  const count = Array.from(segmenter.segment(summary)).filter(({ segment }) =>
    /[\p{L}\p{N}]/u.test(segment),
  ).length;
  return count >= 3 && count <= 5;
}

export const modelAnalysisSchema = z
  .strictObject({ document: documentInfo, ...fields })
  .refine(validSummary);
export const analysisSchema = z
  .strictObject({
    document: documentInfo.extend(metadataSchema.shape),
    unreadablePages: z.array(z.int().positive()).optional(),
    ...fields,
  })
  .refine(
    ({ document, unreadablePages }) =>
      !unreadablePages ||
      unreadablePages.every((page) => page <= document.pages),
  )
  .refine(validSummary);

export type Analysis = z.infer<typeof analysisSchema>;
export type PdfMetadata = z.infer<typeof metadataSchema>;

export function assembleAnalysis(
  output: unknown,
  metadata: PdfMetadata,
): Analysis {
  const result = modelAnalysisSchema.parse(output);
  return {
    ...result,
    document: { ...result.document, ...metadataSchema.parse(metadata) },
  };
}
