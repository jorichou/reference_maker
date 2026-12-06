import { Cite, plugins } from "@citation-js/core";
import "@citation-js/plugin-csl";
import "@citation-js/plugin-bibtex";
import {
  builtins,
  defaultOutputLanguage,
  type CustomStyle,
  type OutputLanguage,
  type Reference,
} from "./model";
import { customFormat } from "./template";
import { normalizeDOI } from "./input";
let loading: Promise<void> | undefined;
export function registerStyles(files: Record<string, string>) {
  const config = plugins.config.get("@csl");
  for (const [id, xml] of Object.entries(files)) {
    if (id === "ja-JP" || id === "en-US") config.locales.add(id, xml);
    else config.styles.add(id, xml);
  }
}
export function loadStyles() {
  if (!loading)
    loading = Promise.all(
      [...builtins.map(({ id }) => id), "ja-JP", "en-US"].map(async (id) => {
        const res = await fetch(
          `/styles/${id}.${id === "ja-JP" || id === "en-US" ? "xml" : "csl"}`,
        );
        if (!res.ok)
          throw Error("記載スタイルを読み込めません。再読み込みしてください。");
        return [id, await res.text()];
      }),
    )
      .then((entries) => registerStyles(Object.fromEntries(entries)))
      .catch((e) => {
        loading = undefined;
        throw e;
      });
  return loading;
}
function dateParts(s: string) {
  return s ? { "date-parts": [s.split("-").map(Number)] } : undefined;
}
export function toCSL(r: Reference) {
  return {
    id: r.id,
    type:
      r.type === "book"
        ? "book"
        : r.type === "website"
          ? "webpage"
          : r.publicationKind === "conference"
            ? "paper-conference"
            : r.publicationKind === "journal"
              ? "article-journal"
              : "article",
    title: r.title,
    author: r.authors
      .filter((a) => a.displayName || a.familyName)
      .map((a) =>
        a.type === "organization" || !a.familyName
          ? { literal: a.displayName || a.familyName }
          : { family: a.familyName, given: a.givenName },
      ),
    issued: dateParts(r.publicationDate),
    accessed: dateParts(r.accessedDate),
    publisher: r.publisher || undefined,
    edition: r.edition || undefined,
    ISBN: r.isbn || undefined,
    "container-title": r.containerTitle || r.siteName || undefined,
    volume: r.volume || undefined,
    issue: r.issue || undefined,
    page: r.pages || undefined,
    "article-number": r.articleNumber || undefined,
    DOI: normalizeDOI(r.doi) || undefined,
    URL: r.url || undefined,
    language: r.language || undefined,
  };
}
export function bibliography(
  refs: Reference[],
  styleId: string,
  custom?: CustomStyle,
  blankLine = false,
  language: OutputLanguage = defaultOutputLanguage(styleId),
) {
  return [
    ...bibliographyEntries(refs, styleId, custom, language).values(),
  ].join(blankLine ? "\n\n" : "\n");
}

export function bibliographyEntries(
  refs: Reference[],
  styleId: string,
  custom?: CustomStyle,
  language: OutputLanguage = defaultOutputLanguage(styleId),
) {
  const entries = new Map<string, string>();
  if (!refs.length) return entries;
  if (custom) {
    for (const r of refs) entries.set(r.id, customFormat(r, custom));
    return entries;
  }
  const engine = plugins.config
    .get("@csl")
    .engine(refs.map(toCSL), styleId, language, "text");
  engine.updateItems(
    refs.map(({ id }) => id),
    true,
  );
  // Citation.js's entry wrapper links rendered text to its source ID, including
  // styles that deliberately omit some references from the bibliography.
  const ids: string[] = [];
  engine.sys.wrapBibliographyEntry = (id) => {
    ids.push(id);
    return ["", ""];
  };
  try {
    const [, output] = engine.makeBibliography();
    output.forEach((entry, index) => entries.set(ids[index], entry.trim()));
  } finally {
    engine.sys.wrapBibliographyEntry = undefined;
  }
  return entries;
}
// Explicit BibTeX field mapping preserves project-specific keys and access dates.
function escapeTex(s: string) {
  return s.replace(
    /[\\{}&%_$#~^]/g,
    (c) =>
      ({
        "\\": "\\textbackslash{}",
        "{": "\\{",
        "}": "\\}",
        "&": "\\&",
        "%": "\\%",
        _: "\\_",
        $: "\\$",
        "#": "\\#",
        "~": "\\textasciitilde{}",
        "^": "\\textasciicircum{}",
      })[c]!,
  );
}
export function bibtex(refs: Reference[]) {
  return refs
    .map((r) => {
      // Invoke the selected converter as a compatibility boundary; fields below are normalized explicitly.
      const converter = new Cite([toCSL(r)]);
      const converted = converter.format("bibtex", {
        format: "object",
      }) as unknown as {
        type: string;
        label: string;
        properties: Record<string, string>;
      }[];
      const type =
        r.type === "book"
          ? "book"
          : r.type === "article" && r.publicationKind === "journal"
            ? "article"
            : r.type === "article" && r.publicationKind === "conference"
              ? "inproceedings"
              : "misc";
      const fields: Record<string, string> = {
        ...converted[0].properties,
        title: escapeTex(r.title),
        author: r.authors
          .map((a) =>
            a.type === "organization"
              ? `{${escapeTex(a.displayName || a.familyName)}}`
              : a.familyName
                ? `${escapeTex(a.familyName)}${a.givenName ? ", " + escapeTex(a.givenName) : ""}`
                : `{${escapeTex(a.displayName)}}`,
          )
          .join(" and "),
        year: r.publicationDate.slice(0, 4),
        publisher: escapeTex(r.publisher),
        edition: escapeTex(r.edition),
        volume: escapeTex(r.volume),
        number: escapeTex(r.issue),
        pages: escapeTex(r.pages.replace(/\s*[-–—]+\s*/g, "--")),
        doi: escapeTex(normalizeDOI(r.doi)),
        url: escapeTex(r.url),
        isbn: escapeTex(r.isbn),
      };
      if (r.containerTitle)
        fields[type === "inproceedings" ? "booktitle" : "journal"] = escapeTex(
          r.containerTitle,
        );
      if (r.type === "website") fields.howpublished = escapeTex(r.siteName);
      fields.note = [
        r.accessedDate ? `Accessed: ${r.accessedDate}` : "",
        r.articleNumber ? `Article number: ${escapeTex(r.articleNumber)}` : "",
      ]
        .filter(Boolean)
        .join("; ");
      return `@${type}{${r.citationKey || "ref" + r.id.replaceAll("-", "").slice(0, 10)},\n${Object.entries(
        fields,
      )
        .filter(([, v]) => v)
        .map(([k, v]) => `  ${k} = {${v}}`)
        .join(",\n")}\n}`;
    })
    .join("\n\n");
}

/** Use CSL's own bibliography sort keys, including author/year/title tie-breaks. */
export function styleOrder(
  refs: Reference[],
  styleId: string,
  language: OutputLanguage = defaultOutputLanguage(styleId),
): Reference[] {
  if (!refs.length) return [];
  const data = refs.map(toCSL);
  const engine = plugins.config
    .get("@csl")
    .engine(data, styleId, language, "text");
  const ids = engine.updateItems(
    refs.map((r) => r.id),
    false,
  );
  const byId = new Map(refs.map((r) => [r.id, r]));
  return ids.map((id) => byId.get(String(id))!).filter(Boolean);
}
