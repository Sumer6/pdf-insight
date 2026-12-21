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
      page: z.int().positive().optional(),
      verifiedInText: z.boolean().optional(),
      sourcePageMismatch: z.literal(true).optional(),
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
  const count = splitSentences(summary, document.language).length;
  return count >= 3 && count <= 5;
}

export function splitSentences(text: string, language: string) {
  const segmenter = new Intl.Segmenter(language, { granularity: "sentence" });
  // The segmenter also splits after abbreviations. A sentence continues after
  // an abbreviation that never ends a sentence ("ul. Długa", "ok. 12 300 PLN")
  // and whenever the next fragment starts with a lowercase letter
  // ("12.03.2026 r. między", "Sp. z o.o."). "r." or "S.A." may end a sentence,
  // and a sentence may start with a number ("55 350 PLN to zaliczka.").
  const abbreviation =
    /(?:^|[\s(])(?:ul|al|pl|os|dr|mgr|inż|prof|nr|tel|tj|np|ok|ust|art|pkt|m\.in)\.\s*$/iu;
  const sentences: string[] = [];
  let continued = false;
  for (const { segment } of segmenter.segment(text)) {
    const last = sentences.length - 1;
    if (!/[\p{L}\p{N}]/u.test(segment)) {
      if (last >= 0) sentences[last] += segment;
      continue;
    }
    const startsMidSentence = /^\p{Ll}/u.test(segment.trimStart());
    if (last < 0 || (!continued && !startsMidSentence)) sentences.push(segment);
    else sentences[last] += segment;
    continued = abbreviation.test(segment);
  }
  return sentences.map((sentence) => sentence.trim());
}

export const modelAnalysisSchema = z
  .strictObject({ document: documentInfo, ...fields })
  .refine(validSummary);
export const extractionSchema = z
  .strictObject({
    document: documentInfo,
    // Let the model extract facts before summarizing them.
    amounts: z.array(
      fields.amounts.element
        .omit({
          value: true,
          verifiedInText: true,
          sourcePageMismatch: true,
        })
        .extend({ printed: text, page: z.int().positive() }),
    ),
    dates: fields.dates,
    entities: z.strictObject({
      people: fields.entities.shape.people,
      organizationCandidates: z.array(
        z.strictObject({
          name: text,
          kind: z.enum(["organization", "product_or_service", "unclear"]),
        }),
      ),
    }),
    keyPoints: fields.keyPoints,
    summary: fields.summary,
    keywords: fields.keywords,
  })
  .refine(validSummary);
export const analysisSchema = z
  .strictObject({
    document: documentInfo.extend(metadataSchema.shape),
    unreadablePages: z.array(z.int().positive()).optional(),
    unlistedAmounts: z
      .array(fields.amounts.element.pick({ value: true, currency: true }))
      .optional(),
    omittedAmounts: z
      .array(
        z.strictObject({ page: z.int().positive(), count: z.int().positive() }),
      )
      .optional(),
    ...fields,
    dates: z.array(
      fields.dates.element.extend({ verifiedInText: z.boolean().optional() }),
    ),
  })
  .refine(({ document, amounts }) =>
    amounts.every((a) => a.page === undefined || a.page <= document.pages),
  )
  .refine(
    ({ document, omittedAmounts }) =>
      omittedAmounts?.every((item) => item.page <= document.pages) ?? true,
  )
  .refine(
    ({ document, unreadablePages }) =>
      !unreadablePages ||
      unreadablePages.every((page) => page <= document.pages),
  )
  .refine(validSummary);

export type Analysis = z.infer<typeof analysisSchema>;
export type ExtractedAmount = z.infer<
  typeof extractionSchema
>["amounts"][number];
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
