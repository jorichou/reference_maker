import { load } from "cheerio";
import { XMLParser } from "fast-xml-parser";
import { z } from "zod";
import { referenceSchema, type Reference } from "../model";
import { parseInput, type InputKind, normalizeDOI } from "../input";
import { safeFetch } from "./safe-fetch";
const object = z.record(z.string(), z.unknown());
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {};
const arr = (v: unknown): unknown[] =>
  Array.isArray(v) ? v : v == null ? [] : [v];
const str = (v: unknown): string =>
  typeof v === "string"
    ? v
    : typeof v === "number"
      ? String(v)
      : Array.isArray(v)
        ? str(v[0])
        : v && typeof v === "object"
          ? str(obj(v)["#text"])
          : "";
function ref(values: Partial<Reference>, source: string) {
  const r = referenceSchema.parse({
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    ...values,
  });
  for (const [key, value] of Object.entries(values))
    if (value)
      r.provenance[key] = {
        source,
        retrievedAt: new Date().toISOString(),
        edited: false,
      };
  return r;
}
function authors(v: unknown) {
  return arr(v)
    .map((a) => {
      const o = obj(a);
      return {
        type: (arr(o["@type"]).includes("Organization") ||
        o.nameType === "Organizational"
          ? "organization"
          : "person") as "person" | "organization",
        familyName: str(o.family || o.familyName),
        givenName: str(o.given || o.givenName),
        displayName: str(o.name) || str(a),
      };
    })
    .filter((a) => a.familyName || a.displayName);
}
async function json(url: string, signal: AbortSignal) {
  return object.parse(JSON.parse((await safeFetch(url, signal)).body));
}
const japaneseLanguage = (language: string) => /^ja(?:[-_]|$)/i.test(language);
const hasKana = (value: string) =>
  /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(value);
const hasKanji = (value: string) => /\p{Script=Han}/u.test(value);

function preferredCrossrefText(values: unknown, language: string) {
  const candidates = arr(values).map(str).filter(Boolean);
  const value =
    candidates.find(hasKana) ??
    (japaneseLanguage(language) ? candidates.find(hasKanji) : undefined) ??
    candidates[0] ??
    "";
  // Crossref can return HTML entities in otherwise plain text.
  if (!value.includes("&")) return value;
  return load(
    value.replaceAll("<", "&lt;").replaceAll(">", "&gt;"),
    {},
    false,
  ).text();
}

function japaneseJstageUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (
    url.origin !== "https://www.jstage.jst.go.jp" ||
    url.username ||
    url.password
  )
    return undefined;
  const article = url.pathname.match(
    /^\/article\/([^/]+\/(?:[^/]+\/){1,2}[^/]+)\/_(?:article|pdf)(?:\/-char\/(?:ja|en))?\/?$/,
  );
  if (!article) return undefined;
  return new URL(`/article/${article[1]}/_article/-char/ja/`, url.origin).href;
}

function mergeJapaneseMetadata(
  base: Reference,
  localized: Reference,
): Reference {
  const merged = { ...base, provenance: { ...base.provenance } };
  function adopt<K extends keyof Reference>(key: K) {
    merged[key] = localized[key];
    if (localized.provenance[key])
      merged.provenance[key] = localized.provenance[key];
  }
  for (const key of ["title", "containerTitle", "publisher"] as const) {
    const value = localized[key];
    if (value && (!base[key] || hasKana(value) || hasKanji(value))) adopt(key);
  }
  if (
    localized.authors.length &&
    (!base.authors.length ||
      (localized.authors.length >= base.authors.length &&
        localized.authors.some(({ displayName, familyName, givenName }) =>
          [displayName, familyName, givenName].some(
            (name) => hasKana(name) || hasKanji(name),
          ),
        )))
  )
    adopt("authors");
  for (const key of ["publicationDate", "volume", "issue", "pages"] as const) {
    if (!base[key] && localized[key]) adopt(key);
  }
  if (merged.title === localized.title && localized.title && localized.language)
    adopt("language");
  return merged;
}

async function japaneseJstageRecord(
  value: string,
  locations: string[],
  signal: AbortSignal,
  currentPage?: Reference,
) {
  if (
    currentPage &&
    normalizeDOI(currentPage.doi) === value &&
    japaneseLanguage(currentPage.language) &&
    japaneseJstageUrl(currentPage.url) &&
    /\/_article\/-char\/ja\/?$/.test(new URL(currentPage.url).pathname)
  )
    return currentPage;

  const url = locations.map(japaneseJstageUrl).find(Boolean);
  if (!url) return undefined;
  try {
    const result = await safeFetch(
      url,
      AbortSignal.any([signal, AbortSignal.timeout(4000)]),
    );
    if (
      japaneseJstageUrl(result.url) !== url ||
      !result.contentType.includes("html")
    )
      return undefined;
    const localized = htmlRecord(result.body, result.url);
    if (
      normalizeDOI(localized.doi) === value &&
      japaneseLanguage(localized.language)
    )
      return localized;
  } catch {
    signal.throwIfAborted();
  }
}
export function crossrefRecord(m: Obj) {
  const date = obj(m.published || m.issued)["date-parts"];
  const language = str(m.language);
  const title = preferredCrossrefText(
    [...arr(m.title), ...arr(m["original-title"])],
    language,
  );
  return ref(
    {
      type: m.type === "book" ? "book" : "article",
      publicationKind:
        m.type === "proceedings-article" ? "conference" : "journal",
      title,
      language: hasKana(title) ? "ja" : language,
      authors: authors(m.author),
      publicationDate: arr(arr(date)[0])
        .map((n, i) => (i ? String(n).padStart(2, "0") : String(n)))
        .join("-"),
      publisher: str(m.publisher),
      containerTitle: preferredCrossrefText(m["container-title"], language),
      volume: str(m.volume),
      issue: str(m.issue),
      pages: str(m.page),
      articleNumber: str(m["article-number"]),
      doi: str(m.DOI),
      url: str(m.URL),
      isbn: str(m.ISBN),
    },
    "Crossref",
  );
}
async function doi(
  value: string,
  signal: AbortSignal,
  currentPage?: Reference,
) {
  let metadata: Obj;
  let base: Reference;
  try {
    const data = await json(
      `https://api.crossref.org/works/${encodeURIComponent(value)}`,
      AbortSignal.any([signal, AbortSignal.timeout(7000)]),
    );
    metadata = obj(data.message);
    base = crossrefRecord(metadata);
  } catch {
    signal.throwIfAborted();
    const data = await json(
      `https://api.datacite.org/dois/${encodeURIComponent(value)}`,
      signal,
    );
    const a = obj(obj(data.data).attributes);
    const titles = arr(a.titles).map(obj);
    const title =
      titles.find((entry) => japaneseLanguage(str(entry.lang))) ?? titles[0];
    return [
      ref(
        {
          type:
            str(obj(a.types).resourceTypeGeneral) === "Book"
              ? "book"
              : "article",
          publicationKind: "other",
          title: str(title?.title),
          authors: authors(a.creators),
          publicationDate: str(a.publicationYear),
          publisher: str(a.publisher),
          doi: str(a.doi),
          url: str(a.url),
          language: str(title?.lang) || str(a.language),
        },
        "DataCite",
      ),
    ];
  }
  const localized = await japaneseJstageRecord(
    value,
    [
      currentPage?.url ?? "",
      str(obj(obj(metadata.resource).primary).URL),
      str(metadata.URL),
      ...arr(metadata.link).map((entry) => str(obj(entry).URL)),
    ],
    signal,
    currentPage,
  );
  return [localized ? mergeJapaneseMetadata(base, localized) : base];
}
export function googleRecords(data: Obj) {
  return arr(data.items).map((item) => {
    const v = obj(obj(item).volumeInfo);
    return ref(
      {
        type: "book",
        title: str(v.title),
        authors: authors(v.authors),
        publisher: str(v.publisher),
        publicationDate: str(v.publishedDate),
        isbn: str(
          obj(
            arr(v.industryIdentifiers).find((x) => obj(x).type === "ISBN_13") ||
              arr(v.industryIdentifiers)[0],
          ).identifier,
        ),
        url: str(v.infoLink),
        language: str(v.language),
      },
      "Google Books",
    );
  });
}
export function ndlRecords(xml: string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error("安全でないXMLです");
  const parser = new XMLParser({
    ignoreAttributes: false,
    processEntities: true,
    removeNSPrefix: true,
  });
  const parsed = parser.parse(xml);
  const records = arr(
    obj(obj(obj(parsed).searchRetrieveResponse).records).record,
  );
  return records
    .map((record) => {
      const rawData = obj(record).recordData;
      if (typeof rawData === "string" && /<!DOCTYPE|<!ENTITY/i.test(rawData))
        throw Error("安全でないXMLです");
      const data =
        typeof rawData === "string" ? obj(parser.parse(rawData)) : obj(rawData);
      const rdf = obj(data.RDF);
      const book = obj(
        arr(rdf.BibResource || rdf.Description || data.dc).find(
          (x) => obj(x).title,
        ) || arr(rdf.BibResource || rdf.Description || data.dc)[0],
      );
      const ids = arr(book.identifier);
      return ref(
        {
          type: "book",
          title: str(book.title) || str(obj(obj(book.title).Title).title),
          authors: authors(
            arr(book.creator).some((x) => typeof x === "string")
              ? arr(book.creator)
                  .filter((x): x is string => typeof x === "string")
                  // DC creator text may append a responsibility marker to the name.
                  .map((name) => name.trim().replace(/\s+著$/, ""))
              : arr(book.creator).map((x) => str(obj(obj(x).Agent).name)),
          ),
          publisher:
            str(book.publisher) || str(obj(obj(book.publisher).Agent).name),
          publicationDate:
            (str(book.date) || str(book.issued)).match(
              /\d{4}(?:-\d{2})?(?:-\d{2})?/,
            )?.[0] || "",
          isbn: ids.map(str).find((x) => /^\d[\d-]{8,16}[\dX]$/.test(x)) || "",
          edition: str(book.edition),
        },
        "国立国会図書館サーチ",
      );
    })
    .filter((r) => r.title);
}
async function books(value: string, kind: string, signal: AbortSignal) {
  const warnings: string[] = [];
  const result = await Promise.allSettled([
    (async () => {
      const cql = `${kind === "isbn" ? "isbn" : "title"}="${value.replace(/["\\]/g, " ")}"`;
      const u = new URL("https://ndlsearch.ndl.go.jp/api/sru");
      u.search = new URLSearchParams({
        operation: "searchRetrieve",
        version: "1.2",
        query: cql,
        maximumRecords: "10",
        recordSchema: "dcndl",
        recordPacking: "xml",
        onlyBib: "true",
      }).toString();
      return ndlRecords((await safeFetch(u.href, signal)).body);
    })(),
    (async () => {
      const u = new URL("https://www.googleapis.com/books/v1/volumes");
      u.searchParams.set(
        "q",
        `${kind === "isbn" ? "isbn" : "intitle"}:${value}`,
      );
      u.searchParams.set("maxResults", "10");
      if (process.env.GOOGLE_BOOKS_API_KEY)
        u.searchParams.set("key", process.env.GOOGLE_BOOKS_API_KEY);
      return googleRecords(await json(u.href, signal));
    })(),
  ]);
  const candidates: Reference[] = [];
  result.forEach((r, i) => {
    if (r.status === "fulfilled") candidates.push(...r.value);
    else
      warnings.push(
        `${i === 0 ? "国立国会図書館サーチ" : "Google Books"}から取得できませんでした。`,
      );
  });
  return {
    candidates,
    warnings,
    searchUnavailable: result.every(({ status }) => status === "rejected"),
  };
}
export function htmlRecord(html: string, url: string) {
  const $ = load(html);
  const meta = (name: string) =>
    $(`meta[name="${name}"],meta[property="${name}"]`)
      .first()
      .attr("content") || "";
  let structured: Obj = {};
  const nodes: Obj[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const data = JSON.parse($(el).text());
      for (const entry of arr(data).flatMap((x) =>
        obj(x)["@graph"] ? arr(obj(x)["@graph"]) : [x],
      )) {
        const o = obj(entry);
        nodes.push(o);
        if (/Article|WebPage|Book|BlogPosting/.test(str(o["@type"])))
          structured = o;
      }
    } catch {
      /* invalid structured data is ignored */
    }
  });
  // Resolve JSON-LD references locally; never fetch an @id URL.
  const dereference = (value: unknown) =>
    arr(value).map((entry) => {
      const o = obj(entry);
      const id = str(o["@id"]);
      return id ? { ...nodes.find((node) => node["@id"] === id), ...o } : entry;
    });
  const site = obj(
    dereference(structured.isPartOf).find((entry) =>
      arr(obj(entry)["@type"]).includes("WebSite"),
    ) || nodes.find((node) => arr(node["@type"]).includes("WebSite")),
  );
  const type =
    meta("citation_journal_title") ||
    /Article|BlogPosting/.test(str(structured["@type"]))
      ? "article"
      : str(structured["@type"]) === "Book"
        ? "book"
        : "website";
  const title =
    meta("citation_title") ||
    str(structured.headline || structured.name) ||
    meta("og:title") ||
    $("title").text().trim();
  const nameList = $('meta[name="citation_author"]')
    .map((_, el) => $(el).attr("content") || "")
    .get();
  let authorData = nameList.length
    ? authors(nameList)
    : authors(dereference(structured.author));
  if (!authorData.length) authorData = authors(meta("author"));
  if (type === "website" && !authorData.length) {
    for (const value of [
      structured.creator,
      structured.publisher,
      site.author,
      site.creator,
      site.publisher,
    ]) {
      authorData = authors(dereference(value));
      if (authorData.length) break;
    }
    if (!authorData.length) {
      const publisher =
        meta("citation_publisher") || meta("publisher") || meta("DC.publisher");
      if (publisher)
        authorData = authors({ "@type": "Organization", name: publisher });
    }
  }
  const date =
    (
      meta("citation_publication_date") ||
      str(structured.datePublished) ||
      meta("article:published_time")
    )
      .replaceAll("/", "-")
      .match(/^\d{4}(?:-\d{2})?(?:-\d{2})?/)?.[0] || "";
  return ref(
    {
      type,
      title,
      authors: authorData,
      publicationDate: date,
      publisher:
        meta("citation_publisher") || str(obj(structured.publisher).name),
      containerTitle: meta("citation_journal_title"),
      volume: meta("citation_volume"),
      issue: meta("citation_issue"),
      pages: [meta("citation_firstpage"), meta("citation_lastpage")]
        .filter(Boolean)
        .join("-"),
      doi: normalizeDOI(meta("citation_doi")),
      language:
        meta("citation_language") ||
        str(structured.inLanguage) ||
        $("html").attr("lang") ||
        "",
      isbn: meta("citation_isbn") || str(structured.isbn),
      siteName: meta("og:site_name") || str(obj(structured.publisher).name),
      url,
      updatedDate: str(structured.dateModified).slice(0, 10),
    },
    url,
  );
}
export async function resolveMetadata(
  raw: string,
  kind: InputKind,
  signal: AbortSignal,
) {
  const input = parseInput(raw, kind);
  if (input.kind === "doi")
    return { candidates: await doi(input.value, signal), warnings: [] };
  if (input.kind === "isbn" || input.kind === "title")
    return books(input.value, input.kind, signal);
  const result = await safeFetch(input.value, signal);
  if (!result.contentType.includes("html"))
    throw Error("HTML以外はDOI・ISBNを入力するか、手動で登録してください。");
  const r = htmlRecord(result.body, result.url);
  if (r.doi) {
    try {
      return {
        candidates: await doi(r.doi, signal, r),
        warnings: ["ページ内のDOIから取得しました。"],
      };
    } catch {
      /* retain HTML metadata */
    }
  }
  if (r.isbn) {
    try {
      const found = await books(r.isbn, "isbn", signal);
      if (found.candidates.length) return found;
    } catch {
      /* retain HTML metadata */
    }
  }
  return {
    candidates: r.title ? [r] : [],
    warnings: r.title
      ? r.type === "website" && !r.authors.length
        ? [
            "サイトの作成者を取得できませんでした。組織名または個人名を手動で入力してください。",
          ]
        : []
      : ["文献情報が見つかりませんでした。手動入力できます。"],
  };
}
