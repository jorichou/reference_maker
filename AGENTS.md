# このリポジトリについて
- 参考文献を指定した書式に沿ってreferenceを作成する。

# コマンドについて
- gitコマンドは承認なしで実行してよい
- ファイルを変更した際は必ずgit commitを行う。
    - その際、commitメッセージも日本語で記載する。
    - 形式は以下の通り
        - feat: 新機能
        - fix: バグ修正
        - docs: ドキュメントの修正
        - style: フォーマットの修正
        - refactor: リファクタリング
        - perf: パフォーマンスの改善
        - test: テストの追加・修正
        - chore: その他の修正

# ドキュメントについて
- ドキュメントはdocs/に配置する。

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
