import "fake-indexeddb/auto";
import { beforeEach, it, expect } from "vitest";
import {
  db,
  initialize,
  saveReference,
  exportBackup,
  importBackup,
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
it("saves and restores without overwriting existing lists", async () => {
  const list = (await db.lists.toArray())[0];
  const r = referenceSchema.parse({
    id: "r1",
    title: "Saved book",
    listId: list.id,
    doi: "10.1000/test",
  });
  const saved = await saveReference(r);
  expect(saved.citationKey).toBeTruthy();
  await db.lists.update(list.id, {
    styleId: "chicago",
    outputLanguage: "ja-JP",
  });
  const backup = await exportBackup();
  await importBackup(backup);
  const restored = await db.lists.filter((item) => item.id !== list.id).first();
  expect(restored).toMatchObject({
    styleId: "chicago",
    outputLanguage: "ja-JP",
  });
  expect(await db.lists.count()).toBe(2);
  expect(await db.references.count()).toBe(2);
});
it("rejects orphaned and duplicate backup IDs", async () => {
  const backup = await exportBackup();
  backup.lists.push(backup.lists[0]);
  await expect(importBackup(backup)).rejects.toThrow("重複ID");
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
