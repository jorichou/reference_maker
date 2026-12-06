"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import {
  BookOpen,
  Library,
  Plus,
  Search,
  ArrowUpRight,
  Copy,
  Check,
  Code2,
  Settings2,
  Download,
  Upload,
  Trash2,
  Pencil,
  ArrowUp,
  ArrowDown,
  FileText,
  Globe,
  FolderOpen,
  ChevronRight,
  LoaderCircle,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  db,
  initialize,
  saveReference,
  duplicateOf,
  deleteList,
  exportBackup,
  importBackup,
  sortReferences,
} from "@/lib/db";
import {
  blankReference,
  defaultStyle,
  referenceSchema,
  styleSchema,
  type Reference,
  type CustomStyle,
  type ReferenceList,
  builtins,
  defaultOutputLanguage,
  type OutputLanguage,
  typeNames,
  authorName,
  missingFields,
  localDate,
} from "@/lib/model";
import { loadStyles, bibliography, bibtex, styleOrder } from "@/lib/citation";
import { parseInput, type InputKind } from "@/lib/input";
import { customFormat, tokenize, variables } from "@/lib/template";
const icons = { book: BookOpen, article: FileText, website: Globe };
const fields: [keyof Reference, string, string?][] = [
  ["title", "タイトル *"],
  ["publicationDate", "出版年・公開日", "例：2024 / 2024-05-20"],
  ["publisher", "出版社"],
  ["edition", "版"],
  ["isbn", "ISBN"],
  ["containerTitle", "雑誌名・会議録名"],
  ["volume", "巻"],
  ["issue", "号"],
  ["pages", "ページ範囲"],
  ["articleNumber", "論文番号"],
  ["doi", "DOI"],
  ["url", "URL"],
  ["siteName", "サイト名"],
  ["updatedDate", "更新日", "YYYY-MM-DD"],
  ["accessedDate", "閲覧日", "YYYY-MM-DD"],
  ["language", "言語", "ja / en"],
  ["citationKey", "BibTeX引用キー"],
  ["memo", "メモ"],
];
function Output({
  title,
  text,
  onCopy,
  onBib,
  disabled = false,
}: {
  title: string;
  text: string;
  onCopy: () => void;
  onBib?: () => void;
  disabled?: boolean;
}) {
  return (
    <section className="output">
      <div className="section-heading">
        <span className="eyebrow">{title}</span>
        <span className="tag">プレーンテキスト</span>
      </div>
      <textarea
        aria-label={title}
        readOnly
        value={text}
        placeholder="文献情報を入力すると、ここに参考文献が表示されます。"
      />
      <div className="actions">
        {onBib && (
          <button disabled={disabled} onClick={onBib}>
            <Code2 size={16} />
            BibTeX出力
          </button>
        )}
        <button className="primary" disabled={disabled} onClick={onCopy}>
          <Copy size={15} />
          コピー
        </button>
      </div>
    </section>
  );
}
export default function Workspace() {
  const lists =
    useLiveQuery(() => db.lists.orderBy("createdAt").toArray(), []) || [];
  const customs = useLiveQuery(() => db.styles.toArray(), []) || [];
  const [activeId, setActiveId] = useState("");
  const active = lists.find((l) => l.id === activeId) || lists[0];
  const refs =
    useLiveQuery<Reference[]>(
      () =>
        active
          ? db.references.where("listId").equals(active.id).toArray()
          : Promise.resolve([]),
      [active?.id],
    ) || [];
  const [tab, setTab] = useState<"create" | "library" | "styles" | "data">(
    "create",
  );
  const [draft, setDraft] = useState<Reference | null>(null);
  const [dirty, setDirty] = useState(false);
  const [ready, setReady] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<InputKind>("auto");
  const [busy, setBusy] = useState(false);
  const [candidates, setCandidates] = useState<Reference[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [onlySelected, setOnlySelected] = useState(false);
  const [blankLine, setBlankLine] = useState(false);
  const [bib, setBib] = useState<string | null>(null);
  const [undo, setUndo] = useState<Reference | null>(null);
  const [custom, setCustom] = useState<CustomStyle | null>(null);
  const [duplicate, setDuplicate] = useState<Reference | null>(null);
  const [nameDialog, setNameDialog] = useState<"new" | "rename" | null>(null);
  const [listName, setListName] = useState("");
  const [filter, setFilter] = useState("");
  const request = useRef<AbortController | null>(null);
  const requestSeq = useRef(0);
  const file = useRef<HTMLInputElement>(null);
  const bibRef = useRef<HTMLDialogElement>(null);
  const styleId = active?.styleId || "harvard";
  const outputLanguage =
    active?.outputLanguage ?? defaultOutputLanguage(styleId);
  const chosenCustom = customs.find((s) => s.id === styleId);
  const ordered = useMemo(() => {
    const base = sortReferences(refs, active?.sort || "style", styleId);
    if (ready && active?.sort === "style" && !chosenCustom) {
      try {
        return styleOrder(base, styleId, outputLanguage);
      } catch {
        return base;
      }
    }
    return base;
  }, [refs, active?.sort, styleId, ready, chosenCustom, outputLanguage]);
  const outputRefs = useMemo(
    () =>
      onlySelected ? ordered.filter((r) => selected.includes(r.id)) : ordered,
    [onlySelected, ordered, selected],
  );
  useEffect(() => {
    initialize()
      .then(async () => {
        const stored = await db.settings.get("activeList");
        if (stored) setActiveId(stored.value);
        const spacing = await db.settings.get("blankLine");
        setBlankLine(spacing?.value === "true");
      })
      .catch(() =>
        setError("ブラウザ保存を利用できません。設定を確認してください。"),
      );
    loadStyles()
      .then(() => setReady(true))
      .catch((e) => setError(e.message));
    return () => request.current?.abort();
  }, []);
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);
  useEffect(() => {
    if (bib !== null) bibRef.current?.showModal();
    else bibRef.current?.close();
  }, [bib]);
  function report(e: unknown) {
    setError(
      e instanceof Error
        ? e.message
        : "操作に失敗しました。内容を退避して再試行してください。",
    );
  }
  async function action(fn: () => Promise<unknown>) {
    setError("");
    try {
      await fn();
    } catch (e) {
      report(e);
    }
  }
  const format = useCallback(
    (items: Reference[]) => {
      if (!ready) return { text: "", error: "" };
      try {
        return {
          text: bibliography(
            items,
            styleId,
            chosenCustom,
            blankLine,
            outputLanguage,
          ),
          error: "",
        };
      } catch (e) {
        return {
          text: "",
          error: e instanceof Error ? e.message : "出力できません",
        };
      }
    },
    [styleId, chosenCustom, ready, blankLine, outputLanguage],
  );
  const preview = useMemo(
    () => format(draft?.title ? [draft] : []),
    [draft, format],
  );
  const batch = useMemo(() => format(outputRefs), [outputRefs, format]);
  function safeLeave() {
    return (
      !dirty || window.confirm("未保存の変更があります。変更を破棄しますか？")
    );
  }
  function begin(r?: Reference) {
    if (!safeLeave()) return;
    setDraft(r ? structuredClone(r) : blankReference());
    setDirty(false);
    setDuplicate(null);
    setTab("create");
    setError("");
  }
  function edit(key: keyof Reference, value: unknown) {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            [key]: value,
            provenance: {
              ...prev.provenance,
              [key]: {
                source: prev.provenance[key]?.source || "手動入力",
                retrievedAt:
                  prev.provenance[key]?.retrievedAt || new Date().toISOString(),
                edited: true,
              },
            },
          }
        : prev,
    );
    setDirty(true);
    setDuplicate(null);
  }
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice("コピーしました");
    } catch {
      setError(
        "コピーできませんでした。出力欄を選択して手動でコピーしてください。",
      );
    }
  }
  function showBib(items: Reference[]) {
    try {
      setBib(bibtex(items));
    } catch (e) {
      report(e);
    }
  }
  async function selectStyle(id: string) {
    if (id === "__custom__") {
      setTab("styles");
      if (!customs.length) setCustom(defaultStyle());
      return;
    }
    if (active) await action(() => db.lists.update(active.id, { styleId: id }));
  }
  const outputLanguageControl = (
    <label>
      出力言語
      <select
        value={outputLanguage}
        disabled={!active || !!chosenCustom}
        onChange={(e) => {
          const value = e.target.value as OutputLanguage;
          if (active)
            void action(() =>
              db.lists.update(active.id, { outputLanguage: value }),
            );
        }}
      >
        <option value="ja-JP">日本語</option>
        <option value="en-US">英語</option>
      </select>
    </label>
  );

  async function switchList(id: string) {
    setActiveId(id);
    setSelected([]);
    setOnlySelected(false);
    await action(() => db.settings.put({ id: "activeList", value: id }));
  }
  async function search() {
    setError("");
    let parsed;
    try {
      parsed = parseInput(query, kind);
    } catch (e) {
      report(e);
      return;
    }
    if (!safeLeave()) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const seq = ++requestSeq.current;
    setBusy(true);
    setCandidates([]);
    try {
      const res = await fetch("/api/metadata/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: parsed.value, kind: parsed.kind }),
        signal: controller.signal,
      });
      const body = await res.json();
      if (seq !== requestSeq.current) return;
      if (!res.ok) throw Error(body.error);
      const result = referenceSchema.array().parse(body.candidates);
      setCandidates(result);
      setNotice((body.warnings || []).join(" "));
      if (result.length === 1) {
        setDraft({ ...result[0], accessedDate: localDate() });
        setDirty(true);
      } else if (!result.length) {
        setDraft(blankReference());
        setDirty(false);
        setNotice("候補が見つかりませんでした。手動で入力できます。");
      }
    } catch (e) {
      if (!controller.signal.aborted) report(e);
    } finally {
      if (seq === requestSeq.current) setBusy(false);
    }
  }
  async function save(force = false) {
    if (!draft || !active) return;
    const d = {
      ...draft,
      id:
        draft.listId && draft.listId !== active.id
          ? crypto.randomUUID()
          : draft.id,
      listId: active.id,
    };
    const found = duplicateOf(d, refs);
    if (found && !force) {
      setDuplicate(found);
      return;
    }
    await action(async () => {
      const saved = await saveReference(d);
      setDraft(saved);
      setDirty(false);
      setDuplicate(null);
      setNotice("文献をリストに保存しました");
    });
  }
  async function move(r: Reference, delta: number) {
    const order = [...ordered];
    const index = order.findIndex((x) => x.id === r.id);
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target], order[index]];
    await action(() =>
      db.transaction("rw", db.references, db.lists, async () => {
        await db.references.bulkPut(
          order.map((x, i) => ({ ...x, position: i })),
        );
        await db.lists.update(active.id, { sort: "manual" });
      }),
    );
  }
  async function remove(r: Reference) {
    await action(async () => {
      await db.references.delete(r.id);
      setUndo(r);
      setSelected((s) => s.filter((id) => id !== r.id));
      setNotice("文献を削除しました");
    });
  }
  async function backup() {
    await action(async () => {
      const data = await exportBackup();
      if (dirty && draft) {
        const existing = data.references.findIndex((r) => r.id === draft.id);
        const list = active || data.lists[0];
        if (list) {
          const pending = { ...draft, listId: list.id };
          if (existing >= 0) data.references[existing] = pending;
          else data.references.push(pending);
        }
      }
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = `references-${localDate()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice("バックアップを出力しました");
    });
  }
  async function createList() {
    await action(async () => {
      const name = listName.trim();
      if (!name) throw Error("リスト名を入力してください");
      if (name.length > 100) throw Error("リスト名は100文字以内です");
      if (nameDialog === "rename") await db.lists.update(active.id, { name });
      else {
        const id = crypto.randomUUID();
        await db.lists.add({
          id,
          name,
          styleId: "harvard",
          sort: "style",
          createdAt: new Date().toISOString(),
        });
        await switchList(id);
      }
      setNameDialog(null);
      setListName("");
    });
  }
  const customError = (() => {
    if (!custom) return "";
    try {
      Object.values(custom.templates).forEach(tokenize);
      styleSchema.parse(custom);
      return "";
    } catch (e) {
      return e instanceof Error ? e.message : "書式を確認してください";
    }
  })();
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link className="brand" href="/" aria-label="Reference Maker ホーム">
          <span className="brand-icon">
            <BookOpen size={24} />
          </span>
          <span>
            reference<span className="brand-sub">MAKER</span>
          </span>
        </Link>
        <div className="side-label">ワークスペース</div>
        <nav>
          <button
            className={tab === "create" ? "nav-item active" : "nav-item"}
            onClick={() => setTab("create")}
          >
            <Plus size={18} />
            参考文献を作成
          </button>
          <button
            className={tab === "library" ? "nav-item active" : "nav-item"}
            onClick={() => setTab("library")}
          >
            <Library size={18} />
            ライブラリ<span className="count">{refs.length}</span>
          </button>
          <button
            className={tab === "styles" ? "nav-item active" : "nav-item"}
            onClick={() => setTab("styles")}
          >
            <Settings2 size={18} />
            記載スタイル
          </button>
        </nav>
        <div className="side-label list-label">
          マイリスト
          <button
            aria-label="リストを追加"
            onClick={() => {
              setNameDialog("new");
              setListName("");
            }}
          >
            <Plus size={15} />
          </button>
        </div>
        <div className="side-lists">
          {lists.map((l) => (
            <button
              key={l.id}
              className={
                active?.id === l.id ? "list-link current" : "list-link"
              }
              onClick={() => void switchList(l.id)}
            >
              <FolderOpen size={16} />
              <span>{l.name}</span>
            </button>
          ))}
        </div>
        <div className="side-bottom">
          <div className="local-note">
            <ShieldCheck size={18} />
            <div>
              このブラウザに保存<small>あなたの文献を、手元に。</small>
            </div>
          </div>
          <button className="nav-item" onClick={() => setTab("data")}>
            <Download size={17} />
            データ管理
          </button>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <span>
            ワークスペース <ChevronRight size={13} />{" "}
            {tab === "create"
              ? "参考文献を作成"
              : tab === "library"
                ? "ライブラリ"
                : tab === "styles"
                  ? "記載スタイル"
                  : "データ管理"}
          </span>
          <span className="top-badge">
            <span />
            LOCAL LIBRARY
          </span>
        </header>
        <main>
          <div className="page-heading">
            <div>
              <span className="eyebrow">
                {tab === "create"
                  ? "CITE WITH CONFIDENCE"
                  : tab === "library"
                    ? "YOUR RESEARCH, ORGANIZED"
                    : tab === "styles"
                      ? "MAKE IT YOUR STYLE"
                      : "KEEP YOUR WORK SAFE"}
              </span>
              <h1>
                {tab === "create"
                  ? "参考文献を、整える。"
                  : tab === "library"
                    ? "あなたのライブラリ"
                    : tab === "styles"
                      ? "記載スタイル"
                      : "データ管理"}
              </h1>
              <p>
                {tab === "create"
                  ? "文献情報を見つけて、必要な書式へ。調べる時間を、考える時間に。"
                  : tab === "library"
                    ? "集めた文献を整理して、まとめてコピー。"
                    : tab === "styles"
                      ? "提出先に合わせた書式を選択・作成できます。"
                      : "大切な文献をバックアップして、別のブラウザでも。"}
              </p>
            </div>
            <span className="heading-mark">“</span>
          </div>
          <div aria-live="polite" className={notice ? "notice" : "sr-only"}>
            {notice && <Check size={16} />} {notice}
            {undo && (
              <button
                onClick={() =>
                  void action(async () => {
                    await db.references.put(undo);
                    setUndo(null);
                    setNotice("削除を取り消しました");
                  })
                }
              >
                元に戻す
              </button>
            )}
            {notice && (
              <button aria-label="通知を閉じる" onClick={() => setNotice("")}>
                <X size={14} />
              </button>
            )}
          </div>
          {error && (
            <div role="alert" className="error">
              {error}
              <button onClick={() => setError("")} aria-label="エラーを閉じる">
                <X size={14} />
              </button>
            </div>
          )}
          {tab === "create" && (
            <>
              <section className="card search-card">
                <div className="section-heading">
                  <h2>
                    <span className="step">01</span>文献を探す
                  </h2>
                  <span className="muted small">
                    書籍・論文・Webサイトに対応
                  </span>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void search();
                  }}
                >
                  <div className="search-row">
                    <Search size={21} />
                    <input
                      aria-label="URL・DOI・書名・ISBN"
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value);
                        requestSeq.current++;
                        request.current?.abort();
                        setBusy(false);
                      }}
                      placeholder="URL、DOI、書名、ISBNを入力"
                    />
                    <button className="primary" disabled={busy}>
                      {busy ? (
                        <LoaderCircle className="spin" size={17} />
                      ) : (
                        <ArrowUpRight size={17} />
                      )}
                      情報を取得
                    </button>
                  </div>
                  <div className="search-options">
                    <label>
                      入力の種類
                      <select
                        aria-label="入力の種類"
                        value={kind}
                        onChange={(e) => setKind(e.target.value as InputKind)}
                      >
                        {[
                          ["auto", "自動判定"],
                          ["url", "URL"],
                          ["doi", "DOI"],
                          ["title", "書名"],
                          ["isbn", "ISBN"],
                        ].map(([v, t]) => (
                          <option key={v} value={v}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => begin()}
                    >
                      <Pencil size={14} />
                      手動で入力する
                    </button>
                  </div>
                </form>
                {candidates.length > 1 && (
                  <div className="candidates">
                    <h3>
                      文献を選択してください{" "}
                      <span className="muted">{candidates.length}件</span>
                    </h3>
                    {candidates.map((r) => (
                      <button
                        key={r.id}
                        onClick={() => {
                          if (!safeLeave()) return;
                          setDraft({ ...r, accessedDate: localDate() });
                          setDirty(true);
                          setCandidates([]);
                        }}
                      >
                        <BookOpen size={17} />
                        <div>
                          <strong>{r.title}</strong>
                          <small>
                            {r.authors.map(authorName).join("、")} ·{" "}
                            {r.publisher} · {r.publicationDate}{" "}
                            {r.edition && `第${r.edition}版`} · {r.isbn}
                          </small>
                        </div>
                        <ChevronRight size={17} />
                      </button>
                    ))}
                  </div>
                )}
              </section>
              {draft ? (
                <div className="editor-layout">
                  <section className="card editor">
                    <div className="section-heading">
                      <h2>
                        <span className="step">02</span>文献情報を確認
                      </h2>
                      <button className="text-button" onClick={() => begin()}>
                        入力をリセット
                      </button>
                    </div>
                    <div className="type-tabs">
                      {Object.entries(typeNames).map(([v, label]) => {
                        const Icon = icons[v as Reference["type"]];
                        return (
                          <button
                            key={v}
                            className={draft.type === v ? "selected" : ""}
                            onClick={() => edit("type", v)}
                          >
                            <Icon size={17} />
                            {label}
                          </button>
                        );
                      })}
                    </div>
                    <div className="form-grid">
                      {draft.type === "article" && (
                        <label>
                          論文の掲載区分
                          <select
                            value={draft.publicationKind}
                            onChange={(e) =>
                              edit("publicationKind", e.target.value)
                            }
                          >
                            <option value="journal">雑誌論文</option>
                            <option value="conference">会議論文</option>
                            <option value="other">その他・不明</option>
                          </select>
                        </label>
                      )}
                      {fields
                        .filter(
                          ([key]) =>
                            !(
                              ["isbn", "edition"].includes(key) &&
                              draft.type !== "book"
                            ) &&
                            !(
                              [
                                "containerTitle",
                                "volume",
                                "issue",
                                "pages",
                                "articleNumber",
                              ].includes(key) && draft.type !== "article"
                            ) &&
                            !(
                              ["siteName", "updatedDate"].includes(key) &&
                              draft.type !== "website"
                            ),
                        )
                        .map(([key, label, placeholder]) => (
                          <label
                            key={key}
                            className={
                              ["title", "url", "memo"].includes(key)
                                ? "wide"
                                : ""
                            }
                          >
                            {label}
                            {key === "memo" ? (
                              <textarea
                                value={String(draft[key])}
                                onChange={(e) => edit(key, e.target.value)}
                              />
                            ) : (
                              <input
                                value={String(draft[key])}
                                placeholder={placeholder}
                                onChange={(e) => edit(key, e.target.value)}
                              />
                            )}
                          </label>
                        ))}
                    </div>
                    <div className="authors">
                      <div className="section-heading">
                        <h3>
                          {draft.type === "website" ? "作成者（組織・個人）" : "著者"} <span className="muted small">登録順に出力</span>
                        </h3>
                        <button
                          className="text-button"
                          onClick={() =>
                            edit("authors", [
                              ...draft.authors,
                              {
                                type: "person",
                                familyName: "",
                                givenName: "",
                                displayName: "",
                              },
                            ])
                          }
                        >
                          <Plus size={14} />
                          著者を追加
                        </button>
                      </div>
                      {draft.authors.map((a, i) => (
                        <div className="author-row" key={i}>
                          <select
                            aria-label={`著者${i + 1}の種別`}
                            value={a.type}
                            onChange={(e) =>
                              edit(
                                "authors",
                                draft.authors.map((x, j) =>
                                  i === j ? { ...x, type: e.target.value } : x,
                                ),
                              )
                            }
                          >
                            <option value="person">個人</option>
                            <option value="organization">団体</option>
                          </select>
                          <input
                            aria-label={`著者${i + 1}の名前`}
                            placeholder={
                              a.type === "organization"
                                ? "団体名"
                                : "表示名（例：山田 太郎）"
                            }
                            value={a.displayName}
                            onChange={(e) =>
                              edit(
                                "authors",
                                draft.authors.map((x, j) =>
                                  i === j
                                    ? { ...x, displayName: e.target.value }
                                    : x,
                                ),
                              )
                            }
                          />
                          {a.type === "person" && (
                            <>
                              <input
                                aria-label={`著者${i + 1}の姓`}
                                placeholder="姓（任意）"
                                value={a.familyName}
                                onChange={(e) =>
                                  edit(
                                    "authors",
                                    draft.authors.map((x, j) =>
                                      i === j
                                        ? { ...x, familyName: e.target.value }
                                        : x,
                                    ),
                                  )
                                }
                              />
                              <input
                                aria-label={`著者${i + 1}の名`}
                                placeholder="名（任意）"
                                value={a.givenName}
                                onChange={(e) =>
                                  edit(
                                    "authors",
                                    draft.authors.map((x, j) =>
                                      i === j
                                        ? { ...x, givenName: e.target.value }
                                        : x,
                                    ),
                                  )
                                }
                              />
                            </>
                          )}
                          <button
                            aria-label={`著者${i + 1}を削除`}
                            onClick={() =>
                              edit(
                                "authors",
                                draft.authors.filter((_, j) => i !== j),
                              )
                            }
                          >
                            <X size={15} />
                          </button>
                        </div>
                      ))}
                    </div>
                    {Object.keys(draft.provenance).length > 0 && (
                      <details>
                        <summary>取得元・編集履歴</summary>
                        <ul className="provenance">
                          {Object.entries(draft.provenance).map(([k, v]) => (
                            <li key={k}>
                              {k}：{v.source} ·{" "}
                              {new Date(v.retrievedAt).toLocaleString("ja-JP")}
                              {v.edited ? "（編集済み）" : ""}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </section>
                  <div className="preview-stack">
                    <section className="card">
                      <h2>
                        <span className="step">03</span>整形してコピー
                      </h2>
                      <label className="style-select">
                        記載スタイル
                        <select
                          value={styleId}
                          onChange={(e) => void selectStyle(e.target.value)}
                        >
                          {builtins.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                          <option value="__custom__">ユーザー定義…</option>
                          <optgroup label="ユーザー定義">
                            {customs.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </optgroup>
                        </select>
                      </label>
                      {outputLanguageControl}
                      <button
                        className="text-button"
                        onClick={() => {
                          setCustom(defaultStyle());
                          setTab("styles");
                        }}
                      >
                        ＋ ユーザー定義の書式を作成
                      </button>
                      <p className="small muted">
                        {builtins.find((s) => s.id === styleId)?.guide ||
                          chosenCustom?.name}
                      </p>
                      {missingFields(draft).length > 0 && (
                        <p className="warning">
                          未入力：{missingFields(draft).join("、")}
                          。必要に応じて補ってください。
                        </p>
                      )}
                      {preview.error && (
                        <p role="alert" className="error">
                          {preview.error}
                        </p>
                      )}
                      <Output
                        title="個別プレビュー"
                        text={preview.text}
                        onCopy={() => void copy(preview.text)}
                        onBib={() => showBib([draft])}
                        disabled={!draft.title || !ready || !!preview.error}
                      />
                      <label className="style-select">
                        保存先リスト
                        <select
                          value={active?.id || ""}
                          onChange={(e) => void switchList(e.target.value)}
                        >
                          {lists.map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button
                        className="primary full"
                        onClick={() => void save()}
                        disabled={!draft.title.trim() || !active}
                      >
                        <Plus size={16} />
                        {refs.some((r) => r.id === draft.id)
                          ? "変更を保存"
                          : "リストに保存"}
                      </button>
                      {duplicate && (
                        <div className="warning">
                          <p>
                            同じ識別子の文献「{duplicate.title}
                            」が保存されています。
                          </p>
                          <button onClick={() => begin(duplicate)}>
                            既存の文献を編集
                          </button>
                          <button onClick={() => void save(true)}>
                            別の文献として追加
                          </button>
                        </div>
                      )}
                    </section>
                    <div className="help-note">
                      <ShieldCheck size={18} />
                      <p>
                        自動取得した情報は、保存前にご確認ください。取得できない項目も手動で補えます。
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <section className="getting-started">
                  <div className="empty-icon">
                    <BookOpen size={30} />
                  </div>
                  <h2>最初の一冊から、はじめよう。</h2>
                  <p>
                    上の検索欄に文献の情報を入力してください。
                    <br />
                    情報が手元にある場合は、手動でも作成できます。
                  </p>
                  <button onClick={() => begin()}>
                    <Plus size={16} />
                    手動で文献を作成
                  </button>
                  <div className="style-chips">
                    {builtins.map((s) => (
                      <span key={s.id}>{s.name}</span>
                    ))}
                    <span>ユーザー定義</span>
                  </div>
                </section>
              )}
            </>
          )}
          {tab === "library" && (
            <>
              <section className="card">
                <div className="section-heading">
                  <div>
                    <h2>
                      <FolderOpen size={19} />
                      {active?.name}
                    </h2>
                    <p className="small muted">
                      {refs.length}件の文献 · このブラウザに保存済み
                    </p>
                  </div>
                  <div className="actions">
                    <button
                      aria-label="リスト名を変更"
                      onClick={() => {
                        setNameDialog("rename");
                        setListName(active.name);
                      }}
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      aria-label="リストを削除"
                      onClick={() => {
                        if (
                          window.confirm(
                            `「${active.name}」と${refs.length}件の文献を削除しますか？`,
                          )
                        )
                          void action(async () => {
                            await deleteList(active.id);
                            setActiveId("");
                            setSelected([]);
                          });
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                    <button className="primary" onClick={() => begin()}>
                      <Plus size={16} />
                      文献を追加
                    </button>
                  </div>
                </div>
                <div className="library-tools">
                  <button
                    onClick={() => {
                      setNameDialog("new");
                      setListName("");
                    }}
                  >
                    <Plus size={15} />
                    新しいリスト
                  </button>
                  <input
                    aria-label="リスト内を検索"
                    placeholder="タイトル・著者で絞り込み"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  />
                  <select
                    aria-label="並び順"
                    value={active?.sort || "style"}
                    onChange={(e) =>
                      void action(() =>
                        db.lists.update(active.id, {
                          sort: e.target.value as ReferenceList["sort"],
                        }),
                      )
                    }
                  >
                    {[
                      ["style", "スタイル推奨順"],
                      ["created", "登録順"],
                      ["manual", "手動順"],
                      ["author", "著者順"],
                      ["year", "出版年順"],
                      ["title", "タイトル順"],
                    ].map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="references">
                  {ordered
                    .filter((r) =>
                      (r.title + r.authors.map(authorName).join(""))
                        .toLowerCase()
                        .includes(filter.toLowerCase()),
                    )
                    .map((r, i) => {
                      const Icon = icons[r.type];
                      return (
                        <article className="reference-row" key={r.id}>
                          <input
                            type="checkbox"
                            aria-label={`${r.title}を選択`}
                            checked={selected.includes(r.id)}
                            onChange={(e) =>
                              setSelected((prev) =>
                                e.target.checked
                                  ? [...prev, r.id]
                                  : prev.filter((id) => id !== r.id),
                              )
                            }
                          />
                          <span className="reference-icon">
                            <Icon size={20} />
                          </span>
                          <div className="reference-text">
                            <span className="eyebrow">
                              {typeNames[r.type]}{" "}
                              <span className="muted">
                                / {r.publicationDate || "年不明"}
                              </span>
                            </span>
                            <h3>{r.title}</h3>
                            <p>
                              {r.authors.map(authorName).join("、") ||
                                "著者未入力"}
                              {r.publisher && ` · ${r.publisher}`}
                            </p>
                          </div>
                          <div className="row-actions">
                            <button
                              aria-label={`${r.title}を上へ`}
                              disabled={i === 0}
                              onClick={() => void move(r, -1)}
                            >
                              <ArrowUp size={14} />
                            </button>
                            <button
                              aria-label={`${r.title}を下へ`}
                              disabled={i === ordered.length - 1}
                              onClick={() => void move(r, 1)}
                            >
                              <ArrowDown size={14} />
                            </button>
                            <button
                              aria-label={`${r.title}を編集`}
                              onClick={() => begin(r)}
                            >
                              <Pencil size={15} />
                            </button>
                            <button
                              aria-label={`${r.title}を削除`}
                              onClick={() => void remove(r)}
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  {!refs.length && (
                    <div className="empty-list">
                      <Library size={30} />
                      <h3>まだ文献がありません</h3>
                      <p>文献を追加すると、ここに一覧が表示されます。</p>
                    </div>
                  )}
                </div>
              </section>
              <section className="card batch-card">
                <div className="section-heading">
                  <h2>まとめて出力</h2>
                  <span className="tag">{outputRefs.length}件</span>
                </div>
                <div className="batch-controls">
                  <label>
                    記載スタイル
                    <select
                      value={styleId}
                      onChange={(e) => void selectStyle(e.target.value)}
                    >
                      {builtins.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                      <option value="__custom__">ユーザー定義…</option>
                      {customs.map((s) => (
                        <option key={s.id} value={s.id}>
                          ユーザー定義：{s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {outputLanguageControl}
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={onlySelected}
                      onChange={(e) => setOnlySelected(e.target.checked)}
                    />
                    選択した文献のみ
                  </label>
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={blankLine}
                      onChange={(e) => {
                        setBlankLine(e.target.checked);
                        void action(() =>
                          db.settings.put({
                            id: "blankLine",
                            value: String(e.target.checked),
                          }),
                        );
                      }}
                    />
                    文献間に空行
                  </label>
                </div>
                {batch.error && <p className="error">{batch.error}</p>}
                <Output
                  title="一括プレビュー"
                  text={batch.text}
                  onCopy={() => void copy(batch.text)}
                  onBib={() => showBib(outputRefs)}
                  disabled={!outputRefs.length || !ready || !!batch.error}
                />
              </section>
            </>
          )}
          {tab === "styles" && (
            <>
              <section className="card">
                <div className="section-heading">
                  <h2>組み込みスタイル</h2>
                  <span className="tag">4 STYLES</span>
                </div>
                <div className="style-grid">
                  {builtins.map((s) => (
                    <button
                      className={
                        s.id === styleId
                          ? "style-option selected"
                          : "style-option"
                      }
                      key={s.id}
                      onClick={() =>
                        void action(() =>
                          db.lists.update(active.id, { styleId: s.id }),
                        )
                      }
                    >
                      <div>
                        <h3>{s.name}</h3>
                        <p>{s.guide}</p>
                      </div>
                      {s.id === styleId ? (
                        <Check size={18} />
                      ) : (
                        <ChevronRight size={18} />
                      )}
                    </button>
                  ))}
                </div>
                <p className="small muted">
                  文字情報をプレーンテキストで出力します。斜体などの装飾は含みません。
                  <a
                    href="https://citationstyles.org/"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Citation Style Language
                  </a>{" "}
                  のスタイルを使用（CC BY-SA 3.0）。
                </p>
              </section>
              <section className="card">
                <div className="section-heading">
                  <h2>ユーザー定義</h2>
                  <button onClick={() => setCustom(defaultStyle())}>
                    <Plus size={16} />
                    書式を作成
                  </button>
                </div>
                {customs.map((s) => (
                  <div className="custom-row" key={s.id}>
                    <strong>{s.name}</strong>
                    <div className="actions">
                      <button
                        onClick={() =>
                          void action(() =>
                            db.lists.update(active.id, { styleId: s.id }),
                          )
                        }
                      >
                        使用する
                      </button>
                      <button onClick={() => setCustom(structuredClone(s))}>
                        編集
                      </button>
                      <button
                        onClick={() =>
                          setCustom({
                            ...structuredClone(s),
                            id: crypto.randomUUID(),
                            name: s.name + " コピー",
                          })
                        }
                      >
                        複製
                      </button>
                      <button
                        aria-label={`${s.name}を削除`}
                        onClick={() => {
                          if (window.confirm(`「${s.name}」を削除しますか？`))
                            void action(() =>
                              db.transaction(
                                "rw",
                                db.styles,
                                db.lists,
                                async () => {
                                  await db.styles.delete(s.id);
                                  await db.lists
                                    .filter((l) => l.styleId === s.id)
                                    .modify({ styleId: "harvard" });
                                  setNotice(
                                    "書式を削除しました。使用中のリストはハーバード方式に切り替わりました。",
                                  );
                                },
                              ),
                            );
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                ))}
                {!customs.length && !custom && (
                  <p className="muted">
                    独自の項目順や句読点を設定して、書式を保存できます。
                  </p>
                )}
                {custom && (
                  <div className="custom-editor">
                    <label>
                      書式名
                      <input
                        value={custom.name}
                        onChange={(e) =>
                          setCustom({ ...custom, name: e.target.value })
                        }
                      />
                    </label>
                    {Object.entries(typeNames).map(([type, name]) => (
                      <label key={type}>
                        {name}のテンプレート
                        <textarea
                          value={custom.templates[type as Reference["type"]]}
                          onChange={(e) =>
                            setCustom({
                              ...custom,
                              templates: {
                                ...custom.templates,
                                [type]: e.target.value,
                              },
                            })
                          }
                        />
                        <div className="variable-list">
                          {variables.map((v) => (
                            <button
                              key={v}
                              onClick={() =>
                                setCustom({
                                  ...custom,
                                  templates: {
                                    ...custom.templates,
                                    [type]:
                                      custom.templates[
                                        type as Reference["type"]
                                      ] + `{${v}}`,
                                  },
                                })
                              }
                            >{`{${v}}`}</button>
                          ))}
                        </div>
                      </label>
                    ))}
                    <p className="small muted">
                      条件付き表示：{"[[if publisher]]、{publisher}[[end]]"}
                      。入れ子は使えません。{"\{"}
                      で波括弧を文字として表示できます。
                    </p>
                    <div className="form-grid">
                      <label>
                        著者区切り
                        <input
                          value={custom.delimiter}
                          onChange={(e) =>
                            setCustom({ ...custom, delimiter: e.target.value })
                          }
                        />
                      </label>
                      <label>
                        著者表示人数（0で全員）
                        <input
                          type="number"
                          min="0"
                          max="200"
                          value={custom.maxAuthors}
                          onChange={(e) =>
                            setCustom({
                              ...custom,
                              maxAuthors: Number(e.target.value),
                            })
                          }
                        />
                      </label>
                      <label>
                        省略表記
                        <input
                          value={custom.etal}
                          onChange={(e) =>
                            setCustom({ ...custom, etal: e.target.value })
                          }
                        />
                      </label>
                      <label>
                        日付形式
                        <select
                          value={custom.dateFormat}
                          onChange={(e) =>
                            setCustom({
                              ...custom,
                              dateFormat: e.target
                                .value as CustomStyle["dateFormat"],
                            })
                          }
                        >
                          <option value="iso">YYYY-MM-DD</option>
                          <option value="slash">YYYY/MM/DD</option>
                          <option value="japanese">YYYY年MM月DD日</option>
                        </select>
                      </label>
                    </div>
                    {customError ? (
                      <p role="alert" className="error">
                        {customError}
                      </p>
                    ) : (
                      <div className="custom-preview">
                        <span className="eyebrow">ライブプレビュー</span>
                        <p>
                          {customFormat(
                            draft?.title
                              ? draft
                              : {
                                  ...blankReference(),
                                  title: "研究のための読書案内",
                                  publisher: "学術出版",
                                  publicationDate: "2024",
                                  authors: [
                                    {
                                      type: "person",
                                      familyName: "山田",
                                      givenName: "太郎",
                                      displayName: "山田 太郎",
                                    },
                                  ],
                                },
                            custom,
                          )}
                        </p>
                      </div>
                    )}
                    <div className="actions">
                      <button onClick={() => setCustom(null)}>閉じる</button>
                      <button
                        className="primary"
                        disabled={!!customError}
                        onClick={() =>
                          void action(async () => {
                            await db.styles.put(styleSchema.parse(custom));
                            setNotice("カスタム書式を保存しました");
                            setCustom(null);
                          })
                        }
                      >
                        書式を保存
                      </button>
                    </div>
                  </div>
                )}
              </section>
            </>
          )}
          {tab === "data" && (
            <section className="card data-card">
              <ShieldCheck size={30} />
              <h2>文献はこのブラウザに保存されます</h2>
              <p>
                ログインは不要です。ブラウザのデータを削除すると文献も削除されます。別の端末・ブラウザへ移す場合はJSONバックアップをご利用ください。
              </p>
              <div className="data-actions">
                <button className="primary" onClick={() => void backup()}>
                  <Download size={17} />
                  JSONバックアップを出力
                </button>
                <button onClick={() => file.current?.click()}>
                  <Upload size={17} />
                  JSONから復元
                </button>
                <input
                  ref={file}
                  type="file"
                  accept=".json,application/json"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f)
                      void action(async () => {
                        if (f.size > 10_000_000)
                          throw Error("バックアップは10MB以内にしてください");
                        const count = await importBackup(
                          JSON.parse(await f.text()),
                        );
                        setNotice(
                          `${count}件のリストを新規リストとして復元しました`,
                        );
                      });
                    e.target.value = "";
                  }}
                />
              </div>
              <h3>外部サービスへの送信</h3>
              <p>
                「情報を取得」を押すと、検索に必要なURL・DOI・書名・ISBNをサーバーおよびCrossref、DataCite、国立国会図書館サーチ、Google
                Booksなどの情報源へ送信します。保存したリスト全体は送信しません。
              </p>
              <h3>BibTeXについて</h3>
              <p>
                BibTeXは出力用です。メモ・カスタム書式を含む完全なバックアップにはJSONを使ってください。日本語の表示は利用先のTeX環境に依存します。
              </p>
              <button
                className="danger"
                onClick={() => {
                  if (
                    window.confirm(
                      "このブラウザの全文献・リスト・カスタム書式を削除しますか？先にバックアップを保存してください。",
                    )
                  )
                    void action(async () => {
                      await db.transaction(
                        "rw",
                        db.references,
                        db.lists,
                        db.styles,
                        db.settings,
                        async () => {
                          await Promise.all([
                            db.references.clear(),
                            db.lists.clear(),
                            db.styles.clear(),
                            db.settings.clear(),
                          ]);
                        },
                      );
                      await initialize();
                      setDraft(null);
                      setDirty(false);
                      setActiveId("");
                      setNotice("保存データを削除しました");
                    });
                }}
              >
                <Trash2 size={15} />
                すべての保存データを削除
              </button>
            </section>
          )}
          <footer>
            <span>reference maker</span>
            <span>読む。考える。書く。そのそばに。</span>
          </footer>
        </main>
      </div>
      <dialog ref={bibRef} onCancel={() => setBib(null)} className="bib-dialog">
        <div className="section-heading">
          <h2>
            <Code2 size={21} />
            BibTeX出力
          </h2>
          <button onClick={() => setBib(null)} aria-label="BibTeXを閉じる">
            <X size={20} />
          </button>
        </div>
        <textarea aria-label="BibTeX出力結果" value={bib || ""} readOnly />
        <div className="actions">
          <button onClick={() => setBib(null)}>閉じる</button>
          <button className="primary" onClick={() => void copy(bib || "")}>
            <Copy size={15} />
            BibTeXをコピー
          </button>
        </div>
      </dialog>
      {nameDialog && (
        <div className="modal-backdrop">
          <section
            role="dialog"
            aria-modal="true"
            aria-label="リスト名"
            className="name-dialog"
          >
            <h2>{nameDialog === "new" ? "新しいリスト" : "リスト名を変更"}</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void createList();
              }}
            >
              <label>
                リスト名
                <input
                  autoFocus
                  maxLength={100}
                  value={listName}
                  onChange={(e) => setListName(e.target.value)}
                  placeholder="例：卒業論文の参考文献"
                />
              </label>
              <div className="actions">
                <button type="button" onClick={() => setNameDialog(null)}>
                  キャンセル
                </button>
                <button className="primary" disabled={!listName.trim()}>
                  保存
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
