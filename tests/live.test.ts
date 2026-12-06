import { it, expect } from "vitest";
import { resolveMetadata } from "../src/lib/server/metadata";
const live = process.env.LIVE_METADATA === "1" ? it : it.skip;
live(
  "live metadata providers",
  async () => {
    for (const [input, kind] of [
      ["10.1038/nphys1170", "doi"],
      ["9784003101018", "isbn"],
      ["吾輩は猫である", "title"],
      ["https://example.com", "url"],
    ] as const) {
      const r = await resolveMetadata(input, kind, AbortSignal.timeout(15000));
      console.log(
        kind,
        r.candidates
          .slice(0, 2)
          .map((c) => ({ title: c.title, source: c.provenance.title?.source })),
        r.warnings,
      );
      expect(r.candidates.length).toBeGreaterThan(0);
    }
  },
  70000,
);

live(
  "prefers Japanese metadata for the bilingual J-STAGE DOI",
  async () => {
    const result = await resolveMetadata(
      "10.2964/jsik_2026_027",
      "doi",
      AbortSignal.timeout(15000),
    );
    expect(result.candidates[0]).toMatchObject({
      title: expect.stringContaining("外部リンク参照の比較分析"),
      authors: [{ displayName: "田中 涼介" }, { displayName: "吉川 次郎" }],
      containerTitle: "情報知識学会誌",
      volume: "36",
      issue: "2",
      pages: "161-174",
    });
  },
  20000,
);
