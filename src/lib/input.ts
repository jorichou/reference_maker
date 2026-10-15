export type InputKind = "auto" | "url" | "doi" | "isbn" | "title";
export function normalizeDOI(value: string) {
  return value
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
    .replace(/^doi:\s*/i, "")
    .toLowerCase();
}
export function normalizeISBN(value: string) {
  return value.replace(/[\s-]/g, "").toUpperCase();
}
export function validISBN(value: string) {
  const s = normalizeISBN(value);
  if (/^\d{9}[\dX]$/.test(s))
    return (
      [...s].reduce(
        (sum, c, i) => sum + (c === "X" ? 10 : Number(c)) * (10 - i),
        0,
      ) %
        11 ===
      0
    );
  if (/^\d{13}$/.test(s))
    return (
      [...s].reduce((sum, c, i) => sum + Number(c) * (i % 2 ? 3 : 1), 0) %
        10 ===
      0
    );
  return false;
}
export function parseInput(raw: string, kind: InputKind = "auto") {
  let value = raw.trim();
  if (!value) throw new Error("URL・DOI・書名・ISBNを入力してください。");
  if (value.length > 2000)
    throw new Error("入力は2,000文字以内にしてください。");
  if (kind === "auto") {
    if (/^(https?:\/\/(dx\.)?doi\.org\/|doi:|10\.\d{4,9}\/)/i.test(value))
      kind = "doi";
    else if (/^[a-z][\w+.-]*:\/\//i.test(value)) kind = "url";
    else if (/^(?:\d{9}[\dX]|\d{13})$/.test(normalizeISBN(value)))
      kind = "isbn";
    else kind = "title";
  }
  if (kind === "doi") {
    value = normalizeDOI(value);
    if (!/^10\.\d{4,9}\/\S+$/.test(value))
      throw new Error("DOIの形式を確認してください。");
  }
  if (kind === "isbn") {
    value = normalizeISBN(value);
    if (!validISBN(value))
      throw new Error("ISBNの桁数・チェックディジットを確認してください。");
  }
  if (kind === "url") {
    let u;
    try {
      u = new URL(value);
    } catch {
      throw new Error("URLの形式を確認してください。");
    }
    if (!["http:", "https:"].includes(u.protocol) || u.username || u.password)
      throw new Error("認証情報を含まないHTTP/HTTPSのURLを入力してください。");
    value = u.href;
  }
  return { kind, value };
}
