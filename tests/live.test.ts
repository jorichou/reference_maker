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
