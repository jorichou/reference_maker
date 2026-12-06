import { z } from "zod";
const text = z.string().max(20000).default("");
export const authorSchema = z.object({
  type: z.enum(["person", "organization"]).default("person"),
  familyName: text,
  givenName: text,
  displayName: text,
});
export function validDate(v: string) {
  if (!v) return true;
  if (!/^\d{4}(-\d{2})?(-\d{2})?$/.test(v)) return false;
  const [year, month, day] = v.split("-").map(Number);
  if (year < 1 || (month !== undefined && (month < 1 || month > 12)))
    return false;
  if (day !== undefined) {
    const limit = new Date(Date.UTC(year, month, 0)).getUTCDate();
    if (day < 1 || day > limit) return false;
  }
  return true;
}
const date = text.refine(
  validDate,
  "有効な日付をYYYY、YYYY-MM、YYYY-MM-DDで入力してください",
);
export const referenceSchema = z.object({
  id: z.string().min(1),
  listId: text,
  type: z.enum(["book", "article", "website"]).default("book"),
  publicationKind: z
    .enum(["journal", "conference", "other"])
    .default("journal"),
  title: text,
  authors: z.array(authorSchema).max(200).default([]),
  publicationDate: date,
  publisher: text,
  edition: text,
  isbn: text,
  containerTitle: text,
  volume: text,
  issue: text,
  pages: text,
  articleNumber: text,
  doi: text,
  url: text,
  siteName: text,
  updatedDate: date,
  accessedDate: date,
  language: text,
  memo: text,
  citationKey: z
    .string()
    .regex(
      /^[A-Za-z0-9_:-]*$/,
      "引用キーは半角英数字・_・:・-で入力してください",
    )
    .default(""),
  provenance: z
    .record(
      z.string(),
      z.object({
        source: z.string(),
        retrievedAt: z.string(),
        edited: z.boolean(),
      }),
    )
    .default({}),
  createdAt: text,
  updatedAt: text,
  position: z.number().default(0),
  textOverrides: z.record(z.string(), z.string().max(20000)).optional(),
});
export type Reference = z.infer<typeof referenceSchema>;
export type Author = z.infer<typeof authorSchema>;
export const styleSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(100),
  templates: z.object({ book: text, article: text, website: text }),
  delimiter: z.string().max(30).default("、"),
  maxAuthors: z.number().int().min(0).max(200).default(0),
  etal: z.string().max(50).default("ほか"),
  dateFormat: z.enum(["iso", "slash", "japanese"]).default("iso"),
});
export type CustomStyle = z.infer<typeof styleSchema>;
const outputLanguageSchema = z.enum(["ja-JP", "en-US"]);
export type OutputLanguage = z.infer<typeof outputLanguageSchema>;
export const defaultOutputLanguage = (styleId: string): OutputLanguage =>
  styleId === "sist02" ? "ja-JP" : "en-US";

export const listSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(100),
  styleId: z.string().default("harvard"),
  outputLanguage: outputLanguageSchema.optional(),
  sort: z
    .enum(["style", "manual", "created", "author", "year", "title"])
    .default("style"),
  createdAt: z.string(),
});
export type ReferenceList = z.infer<typeof listSchema>;
export const builtins = [
  { id: "harvard", name: "ハーバード方式", guide: "Cite Them Right 第12版" },
  {
    id: "vancouver",
    name: "バンクーバー方式",
    guide: "NLM Citing Medicine 第2版",
  },
  { id: "sist02", name: "SIST 02", guide: "SIST 02-2007" },
  { id: "apa", name: "APAスタイル", guide: "第7版" },
  { id: "ieee", name: "IEEE", guide: "IEEE Reference Guide" },
  { id: "mla", name: "MLA 第9版", guide: "MLA Handbook 第9版" },
  {
    id: "chicago",
    name: "Chicago 第18版",
    guide: "Notes and Bibliography方式の文献一覧",
  },
];
export const typeNames = {
  book: "書籍",
  article: "論文",
  website: "Webサイト",
};
export const localDate = () => new Date().toLocaleDateString("sv-SE");
export const blankReference = (): Reference =>
  referenceSchema.parse({
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    accessedDate: localDate(),
  });
export function authorName(a: Author) {
  return a.displayName || [a.familyName, a.givenName].filter(Boolean).join(" ");
}
export function missingFields(r: Reference) {
  const missing = [];
  if (!r.title.trim()) missing.push("タイトル");
  if (!r.authors.some((a) => authorName(a).trim())) missing.push("著者");
  if (!r.publicationDate) missing.push("出版年・公開日");
  if (r.type === "book" && !r.publisher) missing.push("出版社");
  if (r.type === "article" && !r.containerTitle) missing.push("掲載誌・会議録");
  if (r.type === "website" && !r.url) missing.push("URL");
  return missing;
}
export const defaultStyle = (): CustomStyle => ({
  id: crypto.randomUUID(),
  name: "新しい書式",
  templates: {
    book: "{authors}（{year}）『{title}』[[if publisher]]、{publisher}[[end]]。",
    article:
      "{authors}（{year}）「{title}」[[if journal]]『{journal}』[[end]]。",
    website:
      "{authors}「{title}」。{url}[[if accessed_date]]（閲覧日：{accessed_date}）[[end]]",
  },
  delimiter: "、",
  maxAuthors: 0,
  etal: "ほか",
  dateFormat: "iso",
});
