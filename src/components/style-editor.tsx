"use client";

import { useEffect, useRef, useState } from "react";
import { type CustomStyle, styleSchema, typeNames } from "@/lib/model";
import { tokenize, variables } from "@/lib/template";

export function StyleForm({
  initial,
  onSave,
  onCancel,
  onDelete,
}: {
  initial: CustomStyle;
  onSave: (style: CustomStyle) => Promise<void>;
  onCancel?: () => void;
  onDelete?: () => Promise<void>;
}) {
  const [style, setStyle] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "書式を保存できませんでした。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="form-stack"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          const value = styleSchema.parse({
            ...style,
            name: style.name.trim(),
          });
          Object.values(value.templates).forEach(tokenize);
          await onSave(value);
        });
      }}
    >
      <label>
        書式名
        <input
          required
          maxLength={100}
          value={style.name}
          onChange={(e) => setStyle({ ...style, name: e.target.value })}
        />
      </label>
      {Object.entries(typeNames).map(([type, label]) => {
        const key = type as keyof CustomStyle["templates"];
        return (
          <label key={key}>
            {label}
            <textarea
              rows={2}
              maxLength={20000}
              value={style.templates[key]}
              onChange={(e) =>
                setStyle({
                  ...style,
                  templates: { ...style.templates, [key]: e.target.value },
                })
              }
            />
          </label>
        );
      })}
      <details>
        <summary>テンプレートで使える変数と追加設定</summary>
        <p className="hint">
          {variables.map((name) => `{${name}}`).join("  ")}
        </p>
        <p className="hint">
          条件付き表示の例 {"[[if publisher]]、{publisher}[[end]]"}
        </p>
        <div className="field-grid">
          <label>
            著者区切り
            <input
              maxLength={30}
              value={style.delimiter}
              onChange={(e) =>
                setStyle({ ...style, delimiter: e.target.value })
              }
            />
          </label>
          <label>
            著者表示人数（0で全員）
            <input
              type="number"
              min={0}
              max={200}
              value={style.maxAuthors}
              onChange={(e) =>
                setStyle({ ...style, maxAuthors: Number(e.target.value) })
              }
            />
          </label>
          <label>
            省略表記
            <input
              maxLength={50}
              value={style.etal}
              onChange={(e) => setStyle({ ...style, etal: e.target.value })}
            />
          </label>
          <label>
            日付形式
            <select
              value={style.dateFormat}
              onChange={(e) =>
                setStyle({
                  ...style,
                  dateFormat: e.target.value as CustomStyle["dateFormat"],
                })
              }
            >
              <option value="iso">YYYY-MM-DD</option>
              <option value="slash">YYYY/MM/DD</option>
              <option value="japanese">YYYY年MM月DD日</option>
            </select>
          </label>
        </div>
      </details>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {onDelete && (
        <div className="controls split">
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() => {
              if (window.confirm(`「${initial.name}」を削除しますか？`))
                void run(onDelete);
            }}
          >
            削除
          </button>
          <button className="primary" disabled={busy}>
            変更を保存
          </button>
        </div>
      )}
      {onCancel && (
        <div className="controls end">
          <button type="button" disabled={busy} onClick={onCancel}>
            キャンセル
          </button>
          <button className="primary" disabled={busy}>
            作成完了
          </button>
        </div>
      )}
    </form>
  );
}

export function NewStyleDialog({
  initial,
  onClose,
  onSave,
}: {
  initial: CustomStyle;
  onClose: () => void;
  onSave: (style: CustomStyle) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog ref={dialog} aria-labelledby="new-style-title" onClose={onClose}>
      <h2 id="new-style-title">書式を自分で定義する</h2>
      <StyleForm initial={initial} onCancel={onClose} onSave={onSave} />
    </dialog>
  );
}
