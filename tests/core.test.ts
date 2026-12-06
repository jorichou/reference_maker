import { beforeAll, describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { Cite } from "@citation-js/core";
import {
  referenceSchema,
  defaultStyle,
  builtins,
  type Reference,
} from "../src/lib/model";
import { parseInput, validISBN } from "../src/lib/input";
import { tokenize, customFormat } from "../src/lib/template";
import {
  bibliography,
  bibliographyEntries,
  bibtex,
  registerStyles,
  styleOrder,
} from "../src/lib/citation";
import { publicIP, validateURL } from "../src/lib/server/safe-fetch";
import {
  htmlRecord,
  crossrefRecord,
  googleRecords,
  ndlRecords,
} from "../src/lib/server/metadata";
const sample = (overrides: Partial<Reference> = {}) =>
  referenceSchema.parse({
    id: "test-id",
    title: "Research & Writing",
    authors: [{ type: "person", familyName: "Smith", givenName: "Jane" }],
    publicationDate: "2024",
    publisher: "Academic Press",
    ...overrides,
  });
beforeAll(() =>
  registerStyles(
    Object.fromEntries(
      [...builtins.map(({ id }) => id), "ja-JP", "en-US"].map((id) => [
        id,
        readFileSync(
          `public/styles/${id}.${id.includes("-") ? "xml" : "csl"}`,
          "utf8",
        ),
      ]),
    ),
  ),
);
describe("input", () => {
  it("validates ISBN checksums", () => {
    expect(validISBN("978-4-00-310101-8")).toBe(true);
    expect(validISBN("0-306-40615-2")).toBe(true);
    expect(validISBN("9784003101019")).toBe(false);
  });
  it("normalizes DOI URL", () =>
    expect(parseInput("https://doi.org/10.1000/TEST")).toEqual({
      kind: "doi",
      value: "10.1000/test",
    }));
  it("rejects unsupported schemes", () =>
    expect(() => parseInput("file:///etc/passwd")).toThrow());
});
describe("templates", () => {
  it("omits optional punctuation and escapes literal braces", () => {
    const style = defaultStyle();
    style.templates.book =
      "\\{文献\\} {title}[[if publisher]], {publisher}[[end]]";
    expect(customFormat(sample({ publisher: "" }), style)).toBe(
      "{文献} Research & Writing",
    );
  });
  it("rejects unknown and nested blocks", () => {
    expect(() => tokenize("{not_a_field}")).toThrow();
    expect(() => tokenize("[[if title]][[if year]]x[[end]][[end]]")).toThrow();
  });
  it("limits authors and formats partial dates", () => {
    const style = defaultStyle();
    style.maxAuthors = 1;
    style.dateFormat = "japanese";
    style.templates.book = "{authors} {publication_date}";
    const r = sample();
    r.authors.push({ ...r.authors[0], familyName: "Jones" });
    expect(customFormat(r, style)).toBe("Smith Jane、ほか 2024年");
  });
});
describe("citation output", () => {
  it("uses CSL title tie-breaks in style order", () => {
    const a = sample({ id: "a", title: "Zebra" });
    const b = sample({ id: "b", title: "Alpha" });
    expect(styleOrder([a, b], "apa").map((r) => r.id)).toEqual(["b", "a"]);
  });
  for (const { id: style } of builtins)
    for (const type of ["book", "article", "website"] as const)
      it(`${style} ${type}`, () => {
        const text = bibliography(
          [
            sample({
              type,
              containerTitle: "Journal of Research",
              url: "https://example.org",
              accessedDate: "2026-01-01",
            }),
          ],
          style,
        );
        expect(text).toContain("Research");
        expect(text).not.toContain("<i>");
        expect(text).not.toContain("undefined");
      });
  it("switches citation labels and dates without translating source metadata", () => {
    const ref = sample({
      type: "website",
      title: "参考文献の例",
      url: "https://example.org",
      accessedDate: "2026-01-15",
    });
    const ja = bibliography([ref], "ieee", undefined, false, "ja-JP");
    const en = bibliography([ref], "ieee", undefined, false, "en-US");
    expect(ja).toMatch(/参照.*2026年1月15日/);
    expect(en).toMatch(/Accessed: Jan\. 15, 2026/);
    expect(ja).toContain(ref.title);
    expect(en).toContain(ref.title);
    expect(bibliography([ref], "ieee", undefined, false, "ja-JP")).toBe(ja);
  });
  it("associates a numbered bibliography entry with its source after reordering", () => {
    const a = sample({ id: "a", title: "First book" });
    const b = sample({ id: "b", title: "Second book" });
    const entries = bibliographyEntries([b, a], "ieee");
    expect(entries.get("b")).toMatch(/^\[1\].*Second book/);
    expect(entries.get("a")).toMatch(/^\[2\].*First book/);
  });
  it("uses APA author/date order", () =>
    expect(bibliography([sample()], "apa")).toBe(
      "Smith, J. (2024). Research & Writing. Academic Press.",
    ));
  it("preserves selected order and sequential numbers", () => {
    const out = bibliography(
      [
        sample({ id: "b", title: "Zebra" }),
        sample({ id: "a", title: "Alpha" }),
      ],
      "vancouver",
    );
    expect(out.indexOf("Zebra")).toBeLessThan(out.indexOf("Alpha"));
    expect(out).toMatch(/1\./);
    expect(out).toMatch(/2\./);
  });
  it("exports parseable BibTeX with explicit keys and organization names", () => {
    const output = bibtex([
      sample({
        citationKey: "stable_2024",
        authors: [
          {
            type: "organization",
            displayName: "研究 & 開発",
            familyName: "",
            givenName: "",
          },
        ],
        accessedDate: "2026-01-01",
      }),
    ]);
    expect(output).toContain("@book{stable_2024");
    expect(output).toContain("Accessed: 2026-01-01");
    const parsed = new Cite(output);
    expect(parsed.data).toHaveLength(1);
    expect(parsed.data[0].title).toContain("Research");
  });
  it("renders 500 references", () => {
    const refs = Array.from({ length: 500 }, (_, i) =>
      sample({ id: String(i), title: `Research ${i}` }),
    );
    const started = performance.now();
    const out = bibliography(refs, "apa");
    expect(out.split("\n")).toHaveLength(500);
    console.log(
      `500 APA references: ${Math.round(performance.now() - started)}ms`,
    );
  });
});
describe("SSRF validation", () => {
  for (const ip of [
    "127.0.0.1",
    "10.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "192.168.1.1",
    "::1",
    "::ffff:127.0.0.1",
    "fc00::1",
    "fe80::1",
    "0.0.0.0",
  ])
    it(`rejects ${ip}`, () => expect(publicIP(ip)).toBe(false));
  it("accepts globally routed IP", () =>
    expect(publicIP("8.8.8.8")).toBe(true));
  it("rejects credentials and unusual ports", () => {
    expect(() => validateURL("https://user:secret@example.com")).toThrow();
    expect(() => validateURL("http://example.com:3000")).toThrow();
    expect(() => validateURL("http://2130706433")).toThrow();
  });
});
describe("metadata", () => {
  const page = (data: unknown) =>
    htmlRecord(
      `<title>Example page</title><script type="application/ld+json">${JSON.stringify(data)}</script>`,
      "https://example.org",
    );
  it("uses the website publisher as a corporate author in text and BibTeX", () => {
    const r = page({
      "@type": "WebPage",
      publisher: { "@type": "Organization", name: "Example Institute" },
    });
    expect(r.authors[0]).toMatchObject({
      type: "organization",
      displayName: "Example Institute",
    });
    expect(bibliography([r], "apa")).toContain("Example Institute");
    expect(bibtex([r])).toContain("{Example Institute}");
  });
  it("preserves an explicit personal author ahead of the publisher", () => {
    const r = page({
      "@type": "WebPage",
      author: { "@type": "Person", name: "Jane Smith" },
      publisher: { "@type": "Organization", name: "Institute" },
    });
    expect(r.authors).toHaveLength(1);
    expect(r.authors[0]).toMatchObject({
      type: "person",
      displayName: "Jane Smith",
    });
  });
  it("resolves site creators through JSON-LD graph references", () => {
    const r = page({
      "@graph": [
        { "@type": "WebPage", isPartOf: { "@id": "#site" } },
        { "@type": "WebSite", "@id": "#site", creator: { "@id": "#creator" } },
        {
          "@type": ["Organization"],
          "@id": "#creator",
          name: "Example Institute",
        },
      ],
    });
    expect(r.authors[0]).toMatchObject({
      type: "organization",
      displayName: "Example Institute",
    });
  });
  it("uses a personal creator when the author field is empty", () => {
    expect(
      page({
        "@type": "WebPage",
        author: {},
        creator: { "@type": "Person", name: "Jane" },
      }).authors[0],
    ).toMatchObject({ type: "person", displayName: "Jane" });
  });
  it("reads publisher metadata without inventing authors from site names", () => {
    expect(
      htmlRecord(
        '<title>Page</title><meta name="publisher" content="Institute">',
        "https://example.org",
      ).authors[0],
    ).toMatchObject({ type: "organization", displayName: "Institute" });
    expect(
      htmlRecord(
        '<title>Page</title><meta property="og:site_name" content="Some site">',
        "https://example.org",
      ).authors,
    ).toEqual([]);
  });
  it("does not assign article publishers as authors", () => {
    expect(
      page({
        "@type": "Article",
        publisher: { "@type": "Organization", name: "Publisher" },
      }).authors,
    ).toEqual([]);
  });
  it("extracts article metadata without executing HTML", () => {
    const r = htmlRecord(
      '<title>Fallback</title><meta name="citation_title" content="A study"><meta name="citation_author" content="Jane"><meta name="citation_journal_title" content="Nature"><meta name="citation_publication_date" content="2024/05/01">',
      "https://example.org",
    );
    expect(r.type).toBe("article");
    expect(r.title).toBe("A study");
    expect(r.publicationDate).toBe("2024-05-01");
  });
  it("maps Crossref partial dates", () =>
    expect(
      crossrefRecord({
        title: ["Paper"],
        issued: { "date-parts": [[2024]] },
        author: [{ family: "Smith" }],
      }).publicationDate,
    ).toBe("2024"));
  it("maps Google books", () =>
    expect(
      googleRecords({
        items: [
          {
            volumeInfo: {
              title: "Book",
              publishedDate: "2020",
              authors: ["Writer"],
            },
          },
        ],
      })[0].authors[0].displayName,
    ).toBe("Writer"));
  it("maps NDL XML", () => {
    expect(
      ndlRecords(
        "<searchRetrieveResponse><records><record><recordData><dc><title>本</title><creator>山田</creator><date>2020</date></dc></recordData></record></records></searchRetrieveResponse>",
      )[0].title,
    ).toBe("本");
  });
  it.each([
    ["サプー 著", "サプー"],
    ["サプー　著", "サプー"],
    ["山田 著子", "山田 著子"],
    ["山田著", "山田著"],
  ])("maps the NDL text creator %s to %s", (creator, expected) => {
    const [record] = ndlRecords(
      `<searchRetrieveResponse><records><record><recordData><dc><title>本</title><creator>${creator}</creator></dc></recordData></record></records></searchRetrieveResponse>`,
    );
    expect(record.authors[0].displayName).toBe(expected);
  });
  it("rejects XML entities", () =>
    expect(() => ndlRecords('<!DOCTYPE x [<!ENTITY x "xx">]><x/>')).toThrow());
});
