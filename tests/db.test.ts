import "fake-indexeddb/auto";
import { beforeEach, it, expect } from "vitest";
import {
  db,
  initialize,
  saveReference,
  moveReference,
  restoreReference,
  duplicateOf,
  uniqueKey,
} from "../src/lib/db";
import { referenceSchema } from "../src/lib/model";
beforeEach(async () => {
  await db.references.clear();
  await db.lists.clear();
  await db.styles.clear();
  await db.settings.clear();
  await initialize();
});
it("combines legacy lists and preferences without losing records", async () => {
  const first = (await db.lists.toArray())[0];
  const recent = {
    ...first,
    id: "recent",
    styleId: "chicago",
    outputLanguage: "ja-JP" as const,
  };
  await db.lists.add(recent);
  await db.settings.put({ id: "activeList", value: recent.id });
  for (const list of [first, recent]) {
    await saveReference(
      referenceSchema.parse({
        id: `ref-${list.id}`,
        listId: list.id,
        title: list.name,
        citationKey: "shared",
      }),
    );
  }
  await initialize();
  await initialize();
  expect(await db.lists.toArray()).toEqual([recent]);
  const entries = await db.references.orderBy("position").toArray();
  expect(
    entries.map(({ listId, citationKey }) => [listId, citationKey]),
  ).toEqual([
    [recent.id, "shared"],
    [recent.id, "shared_1"],
  ]);
});

it("moves an entry and restores it before its previous neighbor", async () => {
  const list = (await db.lists.toArray())[0];
  for (const id of ["a", "b", "c"]) {
    await saveReference(
      referenceSchema.parse({ id, title: id, listId: list.id }),
    );
  }
  await moveReference(list.id, "c", "a");
  const b = (await db.references.get("a"))!;
  await db.references.delete("a");
  await restoreReference(b, "b");
  expect(
    (await db.references.orderBy("position").toArray()).map(({ id }) => id),
  ).toEqual(["c", "a", "b"]);
});

it("detects normalized identifiers and keeps stable keys", () => {
  const a = referenceSchema.parse({
    id: "a",
    title: "A",
    doi: "https://doi.org/10.1000/TEST",
    citationKey: "Smith2020",
  });
  const b = referenceSchema.parse({
    id: "b",
    title: "B",
    doi: "10.1000/test",
    citationKey: "Smith2020",
  });
  expect(duplicateOf(b, [a])).toBe(a);
  expect(uniqueKey(b, [a])).toBe("Smith2020_1");
  expect(uniqueKey(a, [a])).toBe("Smith2020");
});
