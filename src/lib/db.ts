import Dexie, { type EntityTable } from "dexie";
import { z } from "zod";
import {
  referenceSchema,
  listSchema,
  styleSchema,
  type Reference,
  type ReferenceList,
  type CustomStyle,
  authorName,
  builtins,
} from "./model";
import { normalizeDOI, normalizeISBN } from "./input";
import { tokenize } from "./template";
export const db = new Dexie("reference-maker") as Dexie & {
  references: EntityTable<Reference, "id">;
  lists: EntityTable<ReferenceList, "id">;
  styles: EntityTable<CustomStyle, "id">;
  settings: EntityTable<{ id: string; value: string }, "id">;
};
db.version(1).stores({
  references: "id,listId,position",
  lists: "id,createdAt",
  styles: "id",
  settings: "id",
});
export async function initialize() {
  await db.transaction("rw", db.lists, async () => {
    if (!(await db.lists.count()))
      await db.lists.add({
        id: crypto.randomUUID(),
        name: "マイライブラリ",
        styleId: "harvard",
        sort: "style",
        createdAt: new Date().toISOString(),
      });
  });
}
export function duplicateOf(r: Reference, others: Reference[]) {
  return others.find(
    (o) =>
      o.id !== r.id &&
      ((r.doi && normalizeDOI(r.doi) === normalizeDOI(o.doi)) ||
        (r.isbn && normalizeISBN(r.isbn) === normalizeISBN(o.isbn)) ||
        (r.url && normalizeUrl(r.url) === normalizeUrl(o.url))),
  );
}
function normalizeUrl(s: string) {
  try {
    const u = new URL(s);
    u.hash = "";
    return u.href;
  } catch {
    return s;
  }
}
export function uniqueKey(r: Reference, others: Reference[]) {
  let base =
    r.citationKey ||
    (r.authors[0]
      ? (r.authors[0].familyName || authorName(r.authors[0])).replace(
          /[^A-Za-z]/g,
          "",
        )
      : "") + r.publicationDate.slice(0, 4);
  if (!base || /^\d+$/.test(base))
    base = "ref" + r.id.replaceAll("-", "").slice(0, 10);
  let key = base,
    i = 1;
  while (others.some((o) => o.id !== r.id && o.citationKey === key))
    key = `${base}_${i++}`;
  return key;
}
export async function saveReference(raw: Reference) {
  const r = referenceSchema.parse(raw);
  if (!r.title.trim()) throw new Error("タイトルを入力してください。");
  if (!r.listId) throw new Error("保存先リストを選んでください。");
  return db.transaction("rw", db.references, db.lists, async () => {
    if (!(await db.lists.get(r.listId)))
      throw new Error("保存先リストがありません");
    const others = await db.references
      .where("listId")
      .equals(r.listId)
      .toArray();
    if (others.length >= 500 && !others.some((x) => x.id === r.id))
      throw new Error("1リスト500件まで保存できます。");
    r.citationKey = uniqueKey(r, others);
    r.updatedAt = new Date().toISOString();
    if (!others.some((x) => x.id === r.id))
      r.position = Math.max(-1, ...others.map((x) => x.position)) + 1;
    await db.references.put(r);
    return r;
  });
}
export async function deleteList(id: string) {
  await db.transaction("rw", db.lists, db.references, async () => {
    await db.references.where("listId").equals(id).delete();
    await db.lists.delete(id);
  });
  await initialize();
}
export const backupSchema = z.object({
  schemaVersion: z.literal(1),
  lists: z.array(listSchema).max(100),
  references: z.array(referenceSchema).max(50000),
  styles: z.array(styleSchema).max(100),
  settings: z
    .array(z.object({ id: z.string(), value: z.string() }))
    .default([]),
});
export async function exportBackup() {
  return db.transaction(
    "r",
    db.lists,
    db.references,
    db.styles,
    db.settings,
    async () => ({
      schemaVersion: 1,
      lists: await db.lists.toArray(),
      references: await db.references.toArray(),
      styles: await db.styles.toArray(),
      settings: await db.settings.toArray(),
    }),
  );
}
export async function importBackup(raw: unknown) {
  const data = backupSchema.parse(raw);
  for (const s of data.styles) Object.values(s.templates).forEach(tokenize);
  for (const rows of [data.lists, data.references, data.styles])
    if (new Set(rows.map((r) => r.id)).size !== rows.length)
      throw new Error("バックアップに重複IDがあります");
  const ids = new Map(data.lists.map((l) => [l.id, crypto.randomUUID()]));
  const styles = new Map(data.styles.map((s) => [s.id, crypto.randomUUID()]));
  if (data.references.some((r) => !ids.has(r.listId)))
    throw new Error("保存先が不明な文献があります");
  for (const l of data.lists)
    if (data.references.filter((r) => r.listId === l.id).length > 500)
      throw new Error("1リスト500件を超えています");
  await db.transaction("rw", db.lists, db.references, db.styles, async () => {
    await db.styles.bulkAdd(
      data.styles.map((s) => ({ ...s, id: styles.get(s.id)! })),
    );
    await db.lists.bulkAdd(
      data.lists.map((l) => ({
        ...l,
        id: ids.get(l.id)!,
        name: `${l.name}（復元）`,
        styleId:
          styles.get(l.styleId) ||
          (builtins.some(({ id }) => id === l.styleId) ? l.styleId : "harvard"),
      })),
    );
    const refs: Reference[] = [];
    for (const r of data.references) {
      const copy = {
        ...r,
        id: crypto.randomUUID(),
        listId: ids.get(r.listId)!,
      };
      copy.citationKey = uniqueKey(
        copy,
        refs.filter((x) => x.listId === copy.listId),
      );
      refs.push(copy);
    }
    await db.references.bulkAdd(refs);
  });
  return data.lists.length;
}
export function sortReferences(
  refs: Reference[],
  sort: ReferenceList["sort"],
  styleId: string,
) {
  const numbered = styleId === "vancouver" || styleId === "ieee";
  const mode = sort === "style" ? (numbered ? "created" : "author") : sort;
  return [...refs].sort((a, b) => {
    if (mode === "manual") return a.position - b.position;
    const value = (r: Reference) =>
      mode === "author"
        ? r.authors.map(authorName).join(" ")
        : mode === "year"
          ? r.publicationDate
          : mode === "title"
            ? r.title
            : r.createdAt;
    const av = value(a),
      bv = value(b);
    return (
      (!av && !bv ? 0 : !av ? 1 : !bv ? -1 : av.localeCompare(bv, "ja")) ||
      a.createdAt.localeCompare(b.createdAt)
    );
  });
}
