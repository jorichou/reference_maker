import Dexie, { type EntityTable } from "dexie";
import {
  referenceSchema,
  type Reference,
  type ReferenceList,
  type CustomStyle,
  authorName,
} from "./model";
import { normalizeDOI, normalizeISBN } from "./input";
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
  await db.transaction("rw", db.lists, db.references, db.settings, async () => {
    const lists = await db.lists.orderBy("createdAt").toArray();
    const activeId = (await db.settings.get("activeList"))?.value;
    const active = lists.find((list) => list.id === activeId) ?? lists[0];
    if (!active) {
      await db.lists.add({
        id: crypto.randomUUID(),
        name: "参考文献リスト",
        styleId: "harvard",
        sort: "manual",
        createdAt: new Date().toISOString(),
      });
      return;
    }
    if (lists.length === 1 && active.sort === "manual") return;

    const groups = [active, ...lists.filter((list) => list.id !== active.id)];
    const ordered = (
      await Promise.all(
        groups.map(async (list) =>
          sortReferences(
            await db.references.where("listId").equals(list.id).toArray(),
            list.sort,
            list.styleId,
          ),
        ),
      )
    ).flat();
    const usedKeys = new Set<string>();
    const merged = ordered.map((reference, position) => {
      const base = uniqueKey(reference, []);
      let citationKey = base;
      for (let suffix = 1; usedKeys.has(citationKey); suffix++) {
        citationKey = `${base}_${suffix}`;
      }
      usedKeys.add(citationKey);
      return { ...reference, listId: active.id, position, citationKey };
    });
    await db.references.bulkPut(merged);
    await db.lists.update(active.id, { sort: "manual" });
    await db.lists.bulkDelete(groups.slice(1).map(({ id }) => id));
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
  if (!r.listId) throw new Error("参考文献リストを読み込めませんでした。");
  return db.transaction("rw", db.references, db.lists, async () => {
    if (!(await db.lists.get(r.listId)))
      throw new Error("保存先リストがありません");
    const others = await db.references
      .where("listId")
      .equals(r.listId)
      .toArray();
    r.citationKey = uniqueKey(r, others);
    r.updatedAt = new Date().toISOString();
    if (!others.some((x) => x.id === r.id))
      r.position = Math.max(-1, ...others.map((x) => x.position)) + 1;
    await db.references.put(r);
    return r;
  });
}
export async function moveReference(
  listId: string,
  source: string,
  target: string,
) {
  if (source === target) return;
  await db.transaction("rw", db.references, async () => {
    const entries = sortReferences(
      await db.references.where("listId").equals(listId).toArray(),
      "manual",
      "",
    );
    const from = entries.findIndex(({ id }) => id === source);
    const to = entries.findIndex(({ id }) => id === target);
    if (from < 0 || to < 0) return;
    const [reference] = entries.splice(from, 1);
    entries.splice(to, 0, reference);
    await db.references.bulkPut(
      entries.map((entry, position) => ({ ...entry, position })),
    );
  });
}

export async function restoreReference(reference: Reference, nextId?: string) {
  await db.transaction("rw", db.references, async () => {
    const entries = sortReferences(
      await db.references.where("listId").equals(reference.listId).toArray(),
      "manual",
      "",
    );
    const next = entries.findIndex(({ id }) => id === nextId);
    entries.splice(next < 0 ? entries.length : next, 0, {
      ...reference,
      citationKey: uniqueKey(reference, entries),
    });
    await db.references.bulkPut(
      entries.map((entry, position) => ({ ...entry, position })),
    );
  });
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
