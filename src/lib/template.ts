import { type Reference, type CustomStyle, authorName } from "./model";
export const variables = [
  "authors",
  "title",
  "year",
  "publication_date",
  "publisher",
  "edition",
  "isbn",
  "journal",
  "volume",
  "issue",
  "pages",
  "article_number",
  "doi",
  "doi_url",
  "url",
  "site_name",
  "accessed_date",
];
type Token = { kind: "text" | "field" | "if" | "end"; value: string };
export function tokenize(template: string): Token[] {
  if (template.length > 20000)
    throw new Error("テンプレートは20,000文字以内です");
  const tokens: Token[] = [];
  let index = 0,
    open = false;
  while (index < template.length) {
    if (template[index] === "\\" && index + 1 < template.length) {
      tokens.push({ kind: "text", value: template[index + 1] });
      index += 2;
      continue;
    }
    if (template.startsWith("[[", index)) {
      const end = template.indexOf("]]", index);
      if (end < 0)
        throw new Error(`${index + 1}文字目: ブロックを閉じてください`);
      const command = template.slice(index + 2, end);
      if (command === "end") {
        if (!open)
          throw new Error(`${index + 1}文字目: 対応するifがありません`);
        open = false;
        tokens.push({ kind: "end", value: "" });
      } else if (command.startsWith("if ")) {
        const key = command.slice(3);
        if (open || !variables.includes(key))
          throw new Error(`${index + 1}文字目: 未定義変数または入れ子です`);
        open = true;
        tokens.push({ kind: "if", value: key });
      } else throw new Error(`${index + 1}文字目: 不明なブロックです`);
      index = end + 2;
      continue;
    }
    if (template[index] === "{") {
      const end = template.indexOf("}", index);
      const key = template.slice(index + 1, end);
      if (end < 0 || !variables.includes(key))
        throw new Error(`${index + 1}文字目: 不明な変数です`);
      tokens.push({ kind: "field", value: key });
      index = end + 1;
      continue;
    }
    if (template[index] === "}")
      throw new Error(`${index + 1}文字目: 括弧は\\でエスケープしてください`);
    tokens.push({ kind: "text", value: template[index++] });
  }
  if (open) throw new Error("[[end]]がありません");
  return tokens;
}
export function customFormat(r: Reference, s: CustomStyle) {
  const date = (v: string) =>
    s.dateFormat === "slash"
      ? v.replaceAll("-", "/")
      : s.dateFormat === "japanese"
        ? v
            .split("-")
            .map((p, i) => p + ["年", "月", "日"][i])
            .join("")
        : v;
  const names = r.authors.map(authorName);
  const authors =
    (s.maxAuthors ? names.slice(0, s.maxAuthors) : names).join(s.delimiter) +
    (s.maxAuthors && names.length > s.maxAuthors ? s.delimiter + s.etal : "");
  const values: Record<string, string> = {
    authors,
    title: r.title,
    year: r.publicationDate.slice(0, 4),
    publication_date: date(r.publicationDate),
    publisher: r.publisher,
    edition: r.edition,
    isbn: r.isbn,
    journal: r.containerTitle,
    volume: r.volume,
    issue: r.issue,
    pages: r.pages,
    article_number: r.articleNumber,
    doi: r.doi,
    doi_url: r.doi ? `https://doi.org/${r.doi}` : "",
    url: r.url,
    site_name: r.siteName,
    accessed_date: date(r.accessedDate),
  };
  let enabled = true,
    output = "";
  for (const token of tokenize(s.templates[r.type])) {
    if (token.kind === "if") enabled = !!values[token.value];
    else if (token.kind === "end") enabled = true;
    else if (enabled)
      output += token.kind === "field" ? values[token.value] : token.value;
  }
  return output;
}
