"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { usePathname } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import {
  bibliography,
  bibliographyEntries,
  bibtex,
  loadStyles,
} from "@/lib/citation";
import {
  db,
  duplicateOf,
  initialize,
  moveReference,
  restoreReference,
  saveReference,
  sortReferences,
} from "@/lib/db";
import { parseInput } from "@/lib/input";
import {
  authorName,
  blankReference,
  builtins,
  defaultOutputLanguage,
  defaultStyle,
  localDate,
  referenceSchema,
  typeNames,
  type CustomStyle,
  type OutputLanguage,
  type Reference,
} from "@/lib/model";
import { NewStyleDialog, StyleForm } from "./style-editor";

type Kind = Reference["type"];
type OutputFormat = "txt" | "bib";
type TabState = {
  draft: Reference;
  query: string;
  candidates: Reference[];
  busy: boolean;
  searchResult?: { summary: string; warnings: string[] };
  savedId?: string;
};
type Editing = {
  id: string;
  key: string;
  original: string;
  value: string;
  prefix: string;
};
const kinds = Object.keys(typeNames) as Kind[];
const searchFields = {
  book: ["ISBN または書名", "例：978-4-00-310101-8", "検索"],
  article: ["DOI または URL", "例：10.1234/example.2024", "取り込む"],
  website: ["WebページのURL", "例：https://example.org/", "取り込む"],
};
const emptyReferences: Reference[] = [];
const emptyStyles: CustomStyle[] = [];
const prefixes: Record<string, RegExp> = {
  ieee: /^\[\d+\]\s*/,
  vancouver: /^\d+\.\s*/,
  sist02: /^\(\d+\)\s*/,
};

function newTab(type: Kind): TabState {
  return {
    draft: { ...blankReference(), type },
    query: "",
    candidates: [],
    busy: false,
  };
}
function message(e: unknown) {
  return e instanceof Error ? e.message : "操作に失敗しました。";
}

export default function Workspace() {
  const pathname = usePathname();
  const managing = pathname === "/styles";
  const active = useLiveQuery(() => db.lists.toCollection().first(), []);
  const customs = useLiveQuery(() => db.styles.toArray(), []) ?? emptyStyles;
  const refs =
    useLiveQuery(
      () =>
        active ? db.references.where("listId").equals(active.id).toArray() : [],
      [active?.id],
    ) ?? emptyReferences;
  const ordered = useMemo(() => sortReferences(refs, "manual", ""), [refs]);
  const [kind, setKind] = useState<Kind>("book");
  const [tabs, setTabs] = useState<Record<Kind, TabState>>(() => ({
    book: newTab("book"),
    article: newTab("article"),
    website: newTab("website"),
  }));
  const tab = tabs[kind];
  const { draft } = tab;
  const [ready, setReady] = useState(false);
  const [format, setFormat] = useState<OutputFormat>("txt");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [newStyle, setNewStyle] = useState<CustomStyle>();
  const [managedStyle, setManagedStyle] = useState<CustomStyle>();
  const [editing, setEditing] = useState<Editing>();
  const [duplicate, setDuplicate] = useState<Reference>();
  const [saving, setSaving] = useState(false);
  const [undo, setUndo] = useState<{ reference: Reference; nextId?: string }>();
  const [dragging, setDragging] = useState<string>();
  const [dropTarget, setDropTarget] = useState<string>();
  const requests = useRef(new Map<Kind, AbortController>());
  const drag = useRef<{ id: string; x: number; y: number }>(undefined);
  const [pendingOverride, setPendingOverride] = useState<{
    id: string;
    key: string;
    value: string;
  }>();
  const activeStyleId = active?.styleId ?? "harvard";
  const chosenCustom = customs.find(({ id }) => id === activeStyleId);
  const language =
    active?.outputLanguage ?? defaultOutputLanguage(activeStyleId);
  const styleId =
    chosenCustom || builtins.some(({ id }) => id === activeStyleId)
      ? activeStyleId
      : "harvard";
  const textKey = JSON.stringify([styleId, language]);

  useEffect(() => {
    const pending = requests.current;
    initialize().catch((e) => setError(message(e)));
    loadStyles()
      .then(() => setReady(true))
      .catch((e) => setError(message(e)));
    return () => pending.forEach((controller) => controller.abort());
  }, []);

  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => setUndo(undefined), 8000);
    return () => window.clearTimeout(timer);
  }, [undo]);

  function updateTab(type: Kind, change: (current: TabState) => TabState) {
    setTabs((previous) => ({ ...previous, [type]: change(previous[type]) }));
  }

  function edit<K extends keyof Reference>(key: K, value: Reference[K]) {
    setDuplicate(undefined);
    updateTab(kind, (current) => ({
      ...current,
      savedId: undefined,
      draft: {
        ...current.draft,
        [key]: value,
        provenance: {
          ...current.draft.provenance,
          [key]: {
            source: current.draft.provenance[key]?.source ?? "手動入力",
            retrievedAt:
              current.draft.provenance[key]?.retrievedAt ??
              new Date().toISOString(),
            edited: true,
          },
        },
      },
    }));
  }

  function applyCandidate(type: Kind, candidate: Reference) {
    setDuplicate(undefined);
    updateTab(type, (current) => ({
      ...current,
      ...(type === "website" && candidate.url ? { query: candidate.url } : {}),
      draft: {
        ...candidate,
        type,
        accessedDate: candidate.accessedDate || localDate(),
      },
      savedId: undefined,
      candidates: [],
    }));
  }

  async function search() {
    setError("");
    setNotice("");
    const type = kind;
    let input;
    try {
      input = parseInput(tab.query, type === "website" ? "url" : "auto");
      if (type === "book" && input.kind !== "isbn" && input.kind !== "title")
        throw Error("ISBNまたは書名を入力してください。");
      if (type === "article" && input.kind !== "doi" && input.kind !== "url")
        throw Error("DOIまたは論文のURLを入力してください。");
    } catch (e) {
      setError(message(e));
      return;
    }
    requests.current.get(type)?.abort();
    const controller = new AbortController();
    requests.current.set(type, controller);
    updateTab(type, (current) => ({
      ...current,
      candidates: [],
      busy: true,
      searchResult: undefined,
    }));
    try {
      const response = await fetch("/api/metadata/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: input.value, kind: input.kind }),
        signal: controller.signal,
      });
      const body = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) throw Error(body.error);
      const candidates = referenceSchema.array().parse(body.candidates);
      const summary =
        candidates.length === 1
          ? "書誌情報を取得しました。"
          : candidates.length > 1
            ? `候補を${candidates.length}件取得しました。`
            : body.searchUnavailable
              ? "書誌情報を取得できませんでした。再検索するか、手動で入力してください。"
              : "候補が見つかりませんでした。手動で入力できます。";
      updateTab(type, (current) => ({
        ...current,
        searchResult: { summary, warnings: body.warnings ?? [] },
        candidates: candidates.length === 1 ? [] : candidates,
      }));
      if (candidates.length === 1) applyCandidate(type, candidates[0]);
    } catch (e) {
      if (!controller.signal.aborted) setError(message(e));
    } finally {
      if (requests.current.get(type) === controller) {
        requests.current.delete(type);
        updateTab(type, (current) => ({ ...current, busy: false }));
      }
    }
  }

  async function action(fn: () => Promise<unknown>) {
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(message(e));
    }
  }

  async function add(force = false) {
    if (!active || saving || tab.savedId) return;
    const duplicate = duplicateOf(draft, ordered);
    if (duplicate && !force) {
      setDuplicate(duplicate);
      return;
    }
    const type = kind;
    setSaving(true);
    await action(async () => {
      const saved = await saveReference({
        ...draft,
        id: crypto.randomUUID(),
        listId: active.id,
      });
      updateTab(type, (current) =>
        current.draft === draft
          ? {
              ...current,
              draft: { ...draft, citationKey: saved.citationKey },
              savedId: saved.id,
            }
          : current,
      );
      setDuplicate(undefined);
      setNotice("文献をリストに追加しました。");
    });
    setSaving(false);
  }

  const preview = useMemo(() => {
    try {
      if (!draft.title.trim()) return { text: "", error: "" };
      return {
        text:
          format === "bib"
            ? bibtex([draft])
            : ready
              ? bibliography([draft], styleId, chosenCustom, false, language)
              : "",
        error: "",
      };
    } catch (e) {
      return { text: "", error: message(e) };
    }
  }, [draft, format, ready, styleId, chosenCustom, language]);

  const listOutput = useMemo(() => {
    try {
      return {
        entries: ready
          ? bibliographyEntries(ordered, styleId, chosenCustom, language)
          : new Map<string, string>(),
        bib: format === "bib" ? bibtex(ordered) : "",
        error: "",
      };
    } catch (e) {
      return { entries: new Map<string, string>(), bib: "", error: message(e) };
    }
  }, [format, ready, styleId, chosenCustom, language, ordered]);

  function rowText(reference: Reference) {
    const generatedText = listOutput.entries.get(reference.id) ?? "";
    const prefix = prefixes[styleId]?.exec(generatedText)?.[0] ?? "";
    const pending = pendingOverride;
    const customText =
      pending?.id === reference.id && pending.key === textKey
        ? pending.value
        : reference.textOverrides?.[textKey];
    return {
      prefix,
      value: customText ?? generatedText.slice(prefix.length),
      generatedText,
    };
  }

  function collectionText() {
    if (format === "bib") return listOutput.bib;
    return ordered
      .map((reference) => {
        const { prefix, value, generatedText } = rowText(reference);
        if (
          editing?.id === reference.id &&
          editing.key === textKey &&
          editing.value.trim()
        )
          return prefix + editing.value;
        return value ? prefix + value : generatedText;
      })
      .filter(Boolean)
      .join("\n");
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice("コピーしました。");
    } catch {
      setError(
        "コピーできませんでした。プレビューのテキストを選択してコピーしてください。",
      );
    }
  }

  function download(value: string, batch = false) {
    const url = URL.createObjectURL(
      new Blob([value], { type: "text/plain;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `${batch ? "references" : "reference"}-${localDate()}.${format}`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function commit(edit: Editing) {
    setEditing(undefined);
    const value = edit.value.trim();
    if (value === edit.original || !value) return;
    const pending = { id: edit.id, key: edit.key, value };
    setPendingOverride(pending);
    void action(async () => {
      try {
        await db.references
          .where("id")
          .equals(edit.id)
          .modify((r) => {
            r.textOverrides = { ...r.textOverrides, [edit.key]: value };
          });
      } finally {
        setPendingOverride((current) =>
          current === pending ? undefined : current,
        );
      }
    });
  }

  function reorder(id: string, target?: string) {
    if (!active || !target || id === target) return;
    void action(async () => {
      await moveReference(active.id, id, target);
      setNotice("参考文献の順序を変更しました。");
    });
  }

  function keyboardReorder(e: KeyboardEvent, r: Reference, index: number) {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    reorder(r.id, ordered[index + (e.key === "ArrowUp" ? -1 : 1)]?.id);
  }

  function targetAt(x: number, y: number) {
    return document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>("[data-reference-id]")?.dataset.referenceId;
  }

  function remove(reference: Reference, index: number) {
    void action(async () => {
      const nextId = ordered[index + 1]?.id;
      await db.references.delete(reference.id);
      setUndo({ reference, nextId });
      for (const type of kinds) {
        updateTab(type, (current) =>
          current.savedId === reference.id
            ? { ...current, savedId: undefined }
            : current,
        );
      }
    });
  }

  async function saveStyle(style: CustomStyle, select: boolean) {
    await db.transaction("rw", db.styles, db.lists, async () => {
      await db.styles.put(style);
      if (select && active)
        await db.lists.update(active.id, { styleId: style.id });
    });
    if (select) setNewStyle(undefined);
    else setManagedStyle(style);
    setNotice("書式を保存しました。");
  }

  async function deleteStyle(style: CustomStyle) {
    await db.transaction("rw", db.styles, db.lists, db.references, async () => {
      await db.styles.delete(style.id);
      if (active) {
        const list = await db.lists.get(active.id);
        if (list?.styleId === style.id)
          await db.lists.update(active.id, { styleId: "harvard" });
      }
      const keys = [
        JSON.stringify([style.id, "en-US"]),
        JSON.stringify([style.id, "ja-JP"]),
      ];
      await db.references.toCollection().modify((r) => {
        if (!r.textOverrides) return;
        for (const key of keys) delete r.textOverrides[key];
      });
    });
    setManagedStyle(undefined);
    setNotice("書式を削除しました。");
  }

  const field = (
    key: keyof Pick<
      Reference,
      | "title"
      | "publisher"
      | "publicationDate"
      | "containerTitle"
      | "volume"
      | "issue"
      | "pages"
      | "siteName"
      | "accessedDate"
      | "url"
      | "doi"
      | "isbn"
      | "edition"
      | "articleNumber"
      | "updatedDate"
      | "language"
      | "citationKey"
      | "memo"
    >,
    label: string,
    placeholder?: string,
  ) => (
    <label>
      {label}
      <input
        value={draft[key]}
        placeholder={placeholder}
        onChange={(e) => edit(key, e.target.value)}
      />
    </label>
  );
  const [searchLabel, searchPlaceholder, searchButton] = searchFields[kind];
  const readyForBatch = !!collectionText();
  return (
    <>
      <header className="site-header">
        <div className="topbar">
          <Link href="/" className="brand">
            Reference Maker
          </Link>
          {managing ? (
            <Link href="/">作成画面へ戻る</Link>
          ) : (
            <Link href="/styles">ユーザー定義書式</Link>
          )}
        </div>
      </header>
      <main className="page">
        <h1>{managing ? "ユーザー定義書式" : "参考文献を作成"}</h1>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="status" role="status">
          {notice}
        </div>
        {managing ? (
          <div className="workspace management">
            <section className="card">
              <h2>保存済みの書式</h2>
              {customs.length ? (
                <div className="style-list">
                  {customs.map((style) => (
                    <button
                      key={style.id}
                      aria-pressed={managedStyle?.id === style.id}
                      onClick={() => setManagedStyle(style)}
                    >
                      {style.name}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="hint">
                  作成画面の「記載スタイル」から書式を作成できます。
                </p>
              )}
            </section>
            {managedStyle && (
              <section className="card">
                <h2>{managedStyle.name}</h2>
                <StyleForm
                  key={managedStyle.id}
                  initial={managedStyle}
                  onSave={(style) => saveStyle(style, false)}
                  onDelete={() => deleteStyle(managedStyle)}
                />
              </section>
            )}
          </div>
        ) : (
          <div className="workspace">
            <section className="card input-card" aria-labelledby="input-title">
              <h2 id="input-title">文献を入力</h2>
              <div role="tablist" aria-label="文献種別" className="controls">
                {kinds.map((type, i) => (
                  <button
                    key={type}
                    id={`tab-${type}`}
                    role="tab"
                    aria-selected={type === kind}
                    aria-controls="reference-fields"
                    tabIndex={type === kind ? 0 : -1}
                    onClick={() => {
                      setKind(type);
                      setDuplicate(undefined);
                    }}
                    onKeyDown={(e) => {
                      if (
                        !["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                          e.key,
                        )
                      )
                        return;
                      e.preventDefault();
                      const next =
                        kinds[
                          e.key === "Home"
                            ? 0
                            : e.key === "End"
                              ? kinds.length - 1
                              : (i +
                                  (e.key === "ArrowLeft" ? -1 : 1) +
                                  kinds.length) %
                                kinds.length
                        ];
                      setKind(next);
                      setDuplicate(undefined);
                      document.getElementById(`tab-${next}`)?.focus();
                    }}
                  >
                    {typeNames[type]}
                  </button>
                ))}
              </div>
              <div
                id="reference-fields"
                role="tabpanel"
                aria-labelledby={`tab-${kind}`}
                className="form-stack"
              >
                <form
                  className="search-row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void search();
                  }}
                >
                  <label>
                    {searchLabel}
                    <input
                      placeholder={searchPlaceholder}
                      value={tab.query}
                      maxLength={2000}
                      onChange={(e) => {
                        const value = e.target.value;
                        updateTab(kind, (current) => ({
                          ...current,
                          query: value,
                          ...(kind === "website"
                            ? {
                                draft: { ...current.draft, url: value.trim() },
                                savedId: undefined,
                              }
                            : {}),
                        }));
                      }}
                    />
                  </label>
                  <button className="primary" disabled={tab.busy}>
                    {tab.busy ? "取得中…" : searchButton}
                  </button>
                </form>
                {tab.searchResult && (
                  <div className="search-result">
                    <p role="status">{tab.searchResult.summary}</p>
                    {tab.searchResult.warnings.length > 0 && (
                      <details>
                        <summary>取得先の詳細</summary>
                        <ul className="hint">
                          {tab.searchResult.warnings.map((warning) => (
                            <li key={warning}>{warning}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                )}
                {tab.candidates.length > 0 && (
                  <div className="candidates">
                    <h3>検索結果</h3>
                    {tab.candidates.map((candidate) => (
                      <button
                        key={candidate.id}
                        type="button"
                        onClick={() => applyCandidate(kind, candidate)}
                      >
                        {candidate.title}{" "}
                        <small>{candidate.publicationDate}</small>
                      </button>
                    ))}
                  </div>
                )}
                <hr />
                {field(
                  "title",
                  kind === "book"
                    ? "書名"
                    : kind === "article"
                      ? "論文タイトル"
                      : "ページタイトル",
                )}
                <label>
                  {kind === "website" ? "作成者" : "著者"}
                  <input
                    key={draft.id}
                    defaultValue={draft.authors.map(authorName).join("、")}
                    onChange={(e) =>
                      edit(
                        "authors",
                        e.target.value
                          .split("、")
                          .map((name) => name.trim())
                          .filter(Boolean)
                          .map(
                            (displayName) =>
                              draft.authors.find(
                                (author) => authorName(author) === displayName,
                              ) ?? {
                                displayName,
                                familyName: "",
                                givenName: "",
                                type:
                                  kind === "website"
                                    ? "organization"
                                    : "person",
                              },
                          ),
                      )
                    }
                  />
                </label>
                {kind === "book" && (
                  <div className="field-grid">
                    {field("publisher", "出版社")}
                    {field("publicationDate", "出版年", "YYYY")}
                  </div>
                )}
                {kind === "article" && (
                  <>
                    <div className="field-grid">
                      {field("containerTitle", "掲載誌・会議録")}
                      {field("publicationDate", "発表年", "YYYY")}
                    </div>
                    <div className="field-grid three">
                      {field("volume", "巻")}
                      {field("issue", "号")}
                      {field("pages", "ページ")}
                    </div>
                  </>
                )}
                {kind === "website" && (
                  <>
                    {field("siteName", "サイト名")}
                    {field("accessedDate", "閲覧日", "YYYY-MM-DD")}
                  </>
                )}
                <details>
                  <summary>その他の文献情報</summary>
                  <div className="field-grid">
                    {kind === "book" && (
                      <>
                        {field("isbn", "ISBN")}
                        {field("edition", "版")}
                      </>
                    )}
                    {kind === "article" && (
                      <>
                        <label>
                          論文の掲載区分
                          <select
                            value={draft.publicationKind}
                            onChange={(e) =>
                              edit(
                                "publicationKind",
                                e.target.value as Reference["publicationKind"],
                              )
                            }
                          >
                            <option value="journal">雑誌論文</option>
                            <option value="conference">会議論文</option>
                            <option value="other">その他</option>
                          </select>
                        </label>
                        {field("articleNumber", "論文番号")}
                      </>
                    )}
                    {kind === "website" ? (
                      <>
                        {field("publicationDate", "公開日")}
                        {field("updatedDate", "更新日")}
                      </>
                    ) : (
                      field("url", "URL")
                    )}
                    {field("doi", "DOI")}
                    {field("language", "文献の言語")}
                    {field("citationKey", "BibTeX引用キー")}
                    {field("memo", "メモ")}
                  </div>
                </details>
                <button
                  className="text-button start"
                  type="button"
                  onClick={() => {
                    requests.current.get(kind)?.abort();
                    requests.current.delete(kind);
                    updateTab(kind, () => newTab(kind));
                    setDuplicate(undefined);
                  }}
                >
                  入力をクリア
                </button>
              </div>
            </section>
            <div className="output-column">
              <section className="card" aria-labelledby="preview-title">
                <h2 id="preview-title">個別プレビュー</h2>
                <div className="field-grid">
                  <label>
                    記載スタイル
                    <select
                      value={styleId}
                      disabled={!active}
                      onChange={(e) => {
                        const id = e.target.value;
                        if (id === "__new__") {
                          setNewStyle({ ...defaultStyle(), name: "" });
                          return;
                        }
                        if (active)
                          void action(() =>
                            db.lists.update(active.id, { styleId: id }),
                          );
                      }}
                    >
                      {builtins.map((style) => (
                        <option key={style.id} value={style.id}>
                          {style.id === "apa" ? "APA 第7版" : style.name}
                        </option>
                      ))}
                      {customs.length > 0 && (
                        <optgroup label="ユーザー定義書式">
                          {customs.map((style) => (
                            <option key={style.id} value={style.id}>
                              {style.name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <option value="__new__">
                        ＋ スタイルを自分で定義する
                      </option>
                    </select>
                  </label>
                  <label>
                    出力言語
                    <select
                      value={language}
                      disabled={!active || !!chosenCustom}
                      onChange={(e) => {
                        const outputLanguage = e.target.value as OutputLanguage;
                        if (active)
                          void action(() =>
                            db.lists.update(active.id, { outputLanguage }),
                          );
                      }}
                    >
                      <option value="ja-JP">日本語</option>
                      <option value="en-US">英語</option>
                    </select>
                  </label>
                </div>
                <div className="controls" role="group" aria-label="出力形式">
                  <button
                    aria-pressed={format === "txt"}
                    onClick={() => setFormat("txt")}
                  >
                    プレーンテキスト
                  </button>
                  <button
                    aria-pressed={format === "bib"}
                    onClick={() => setFormat("bib")}
                  >
                    BibTeX
                  </button>
                </div>
                {preview.error && (
                  <p className="error" role="alert">
                    {preview.error}
                  </p>
                )}
                <pre
                  className={`preview ${format === "bib" ? "code" : ""}`}
                  aria-label="個別プレビュー"
                >
                  {preview.text ||
                    "文献情報を入力すると、ここにプレビューが表示されます。"}
                </pre>
                <div className="controls">
                  <button
                    disabled={!preview.text}
                    onClick={() => void copy(preview.text)}
                  >
                    コピー
                  </button>
                  <button
                    className="primary"
                    disabled={
                      !active || !draft.title.trim() || saving || !!tab.savedId
                    }
                    onClick={() => void add()}
                  >
                    {tab.savedId ? "追加済み" : "リストに追加"}
                  </button>
                </div>
                {duplicate && (
                  <div className="duplicate">
                    <p>
                      同じ識別子の文献「{duplicate.title}」がリストにあります。
                    </p>
                    <button type="button" onClick={() => void add(true)}>
                      追加する
                    </button>
                  </div>
                )}
                <button
                  className="text-button start"
                  disabled={!preview.text}
                  onClick={() => download(preview.text)}
                >
                  ダウンロード（.{format}）
                </button>
              </section>
              <section className="card" aria-labelledby="list-title">
                <div className="controls split">
                  <h2 id="list-title">参考文献リスト</h2>
                  <span className="hint">{ordered.length}件</span>
                </div>
                {listOutput.error && (
                  <p className="error" role="alert">
                    {listOutput.error}
                  </p>
                )}
                {ordered.length ? (
                  <ul className="reference-list">
                    {ordered.map((reference, index) => {
                      const { value, prefix } = rowText(reference);
                      const editValue =
                        editing?.id === reference.id ? editing : undefined;
                      return (
                        <li
                          key={reference.id}
                          data-reference-id={reference.id}
                          className={
                            dropTarget === reference.id &&
                            dragging !== reference.id
                              ? "drop-target"
                              : ""
                          }
                        >
                          <button
                            className="icon-button grip"
                            aria-label={`${reference.title}を並べ替え（上下矢印キー）`}
                            onKeyDown={(e) =>
                              keyboardReorder(e, reference, index)
                            }
                            onPointerDown={(e) => {
                              if (e.button !== 0) return;
                              e.currentTarget.setPointerCapture(e.pointerId);
                              drag.current = {
                                id: reference.id,
                                x: e.clientX,
                                y: e.clientY,
                              };
                            }}
                            onPointerMove={(e) => {
                              const current = drag.current;
                              if (
                                !current ||
                                Math.hypot(
                                  e.clientX - current.x,
                                  e.clientY - current.y,
                                ) < 5
                              )
                                return;
                              setDragging(current.id);
                              setDropTarget(targetAt(e.clientX, e.clientY));
                            }}
                            onPointerUp={(e) => {
                              if (
                                drag.current &&
                                Math.hypot(
                                  e.clientX - drag.current.x,
                                  e.clientY - drag.current.y,
                                ) >= 5
                              )
                                reorder(
                                  reference.id,
                                  targetAt(e.clientX, e.clientY),
                                );
                              drag.current = undefined;
                              setDragging(undefined);
                              setDropTarget(undefined);
                            }}
                            onPointerCancel={() => {
                              drag.current = undefined;
                              setDragging(undefined);
                              setDropTarget(undefined);
                            }}
                          >
                            <Image
                              src="/icons/reorder.svg"
                              width={16}
                              height={16}
                              alt=""
                              draggable={false}
                            />
                          </button>
                          {editValue ? (
                            <div className="inline-editor">
                              {editValue.prefix && (
                                <span>{editValue.prefix}</span>
                              )}
                              <textarea
                                autoFocus
                                aria-label={`${reference.title}の参考文献を編集`}
                                rows={Math.max(
                                  2,
                                  Math.ceil(editValue.value.length / 65),
                                )}
                                maxLength={20000}
                                value={editValue.value}
                                onChange={(e) =>
                                  setEditing({
                                    ...editValue,
                                    value: e.target.value,
                                  })
                                }
                                onBlur={() => commit(editValue)}
                                onKeyDown={(e) => {
                                  if (e.key === "Escape") {
                                    e.preventDefault();
                                    setEditing(undefined);
                                  }
                                }}
                              />
                            </div>
                          ) : (
                            <button
                              className="reference-text"
                              type="button"
                              aria-label={`${reference.title}の参考文献を編集`}
                              onClick={() =>
                                setEditing({
                                  id: reference.id,
                                  key: textKey,
                                  prefix,
                                  value,
                                  original: value,
                                })
                              }
                            >
                              {prefix + value || reference.title}
                            </button>
                          )}
                          <button
                            className="icon-button"
                            aria-label={`${reference.title}を削除`}
                            onClick={() => remove(reference, index)}
                          >
                            <Image
                              src="/icons/delete.svg"
                              width={16}
                              height={16}
                              alt=""
                            />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="hint">追加された文献はありません。</p>
                )}
                {undo && (
                  <div className="undo controls split" role="status">
                    <span>文献を削除しました。</span>
                    <button
                      className="text-button"
                      onClick={() =>
                        void action(async () => {
                          await restoreReference(undo.reference, undo.nextId);
                          setUndo(undefined);
                        })
                      }
                    >
                      元に戻す
                    </button>
                  </div>
                )}
                <div className="controls">
                  <button
                    className="primary"
                    disabled={!readyForBatch}
                    onClick={() => void copy(collectionText())}
                  >
                    一括コピー
                  </button>
                  <button
                    disabled={!readyForBatch}
                    onClick={() => download(collectionText(), true)}
                  >
                    全件ダウンロード（.{format}）
                  </button>
                </div>
              </section>
            </div>
          </div>
        )}
      </main>
      {newStyle && (
        <NewStyleDialog
          initial={newStyle}
          onClose={() => setNewStyle(undefined)}
          onSave={(style) => saveStyle(style, true)}
        />
      )}
    </>
  );
}
