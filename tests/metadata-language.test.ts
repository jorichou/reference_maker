import { beforeEach, expect, it, vi } from "vitest";
import { resolveMetadata } from "../src/lib/server/metadata";
import { safeFetch } from "../src/lib/server/safe-fetch";

vi.mock("../src/lib/server/safe-fetch", () => ({ safeFetch: vi.fn() }));

const doi = "10.1234/metadata";
const crossref = `https://api.crossref.org/works/${encodeURIComponent(doi)}`;
const ja =
  "https://www.jstage.jst.go.jp/article/sample/36/2/36_027/_article/-char/ja/";
const en = ja.replace("/ja/", "/en/");
const pdf = ja.replace("_article/-char/ja/", "_pdf");
const record = {
  DOI: doi,
  URL: `https://doi.org/${doi}`,
  type: "journal-article",
  title: ["English title", "日本語の Q&amp;A 論文"],
  author: [{ family: "Test", given: "Hanako" }],
  "container-title": ["Journal of Testing"],
  language: "en",
  volume: "36",
  issue: "2",
  page: "161-174",
  link: [{ URL: pdf }],
};
const html = (id = doi, language = "ja") => `
  <meta name="citation_language" content="${language}">
  <meta name="citation_doi" content="${id}">
  <meta name="citation_title" content="日本語の Q&amp;A 論文">
  <meta name="citation_author" content="試験 花子">
  <meta name="citation_journal_title" content="試験学会誌">
`;
function mockCrossref() {
  vi.mocked(safeFetch).mockResolvedValueOnce({
    url: crossref,
    contentType: "application/json",
    body: JSON.stringify({ message: record }),
  });
}
function mockPage(url: string, body: string) {
  vi.mocked(safeFetch).mockResolvedValueOnce({
    url,
    contentType: "text/html",
    body,
  });
}
const signal = () => new AbortController().signal;

beforeEach(() => vi.mocked(safeFetch).mockReset());

it("combines verified Japanese J-STAGE metadata with Crossref fields", async () => {
  mockCrossref();
  mockPage(ja, html());
  const result = await resolveMetadata(doi, "doi", signal());
  expect(safeFetch).toHaveBeenNthCalledWith(2, ja, expect.any(AbortSignal));
  expect(result.candidates[0]).toMatchObject({
    title: "日本語の Q&A 論文",
    authors: [{ displayName: "試験 花子" }],
    containerTitle: "試験学会誌",
    language: "ja",
    volume: "36",
    issue: "2",
    pages: "161-174",
    provenance: { authors: { source: ja }, pages: { source: "Crossref" } },
  });
});

it("reuses an already fetched Japanese article page", async () => {
  mockPage(ja, html());
  mockCrossref();
  const result = await resolveMetadata(ja, "url", signal());
  expect(result.candidates[0].authors[0].displayName).toBe("試験 花子");
  expect(safeFetch).toHaveBeenCalledTimes(2);
});

it("loads the Japanese counterpart of an English J-STAGE article URL", async () => {
  mockPage(en, html(doi, "en"));
  mockCrossref();
  mockPage(ja, html());
  const result = await resolveMetadata(en, "url", signal());
  expect(result.candidates[0].provenance.authors.source).toBe(ja);
  expect(safeFetch).toHaveBeenNthCalledWith(3, ja, expect.any(AbortSignal));
});

it.each(["mismatched DOI", "unavailable", "missing fields"])(
  "keeps Crossref fields when Japanese source data is %s",
  async (scenario) => {
    mockCrossref();
    if (scenario === "unavailable")
      vi.mocked(safeFetch).mockRejectedValueOnce(Error("timeout"));
    else if (scenario === "missing fields")
      mockPage(
        ja,
        html().replace(
          /<meta name="citation_(author|journal_title)"[^>]+>/g,
          "",
        ),
      );
    else mockPage(ja, html("10.1234/different"));
    const result = await resolveMetadata(doi, "doi", signal());
    expect(result.candidates[0]).toMatchObject({
      title: "日本語の Q&A 論文",
      authors: [{ familyName: "Test", givenName: "Hanako" }],
      containerTitle: "Journal of Testing",
      provenance: { authors: { source: "Crossref" } },
    });
  },
);
