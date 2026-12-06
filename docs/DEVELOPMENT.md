# 開発・起動ガイド

## ローカル起動

Node.js 22.23.3、npmで検証しています。

```sh
npm ci
npm run dev
```

ブラウザで http://localhost:3000 を開きます。登録した文献は、アクセスしたブラウザ・オリジンのIndexedDBに保存されます。`localhost`と`127.0.0.1`は別の保存領域です。

外部の書誌情報取得にはインターネット接続が必要です。手動入力・保存済み文献の出力には外部書誌APIを使用しません。

## 環境変数

必要に応じて`.env.example`を`.env.local`にコピーします。

| 変数 | 用途 |
| --- | --- |
| GOOGLE_BOOKS_API_KEY | Google Books用プロジェクトのAPIキー。省略可。サーバーだけで使用 |
| NEXT_TELEMETRY_DISABLED | `1`でNext.jsのテレメトリーを無効化 |
| APP_ORIGIN | 省略可。逆プロキシ利用時の公開オリジン（例：`https://references.example.com`）。設定時はこのオリジンからのブラウザリクエストだけを許可 |

`APP_ORIGIN`未設定時は、リクエストのHostとプロトコルを使ってOriginを検証します。内部の待ち受けアドレス`0.0.0.0`とブラウザの接続先が異なっていても利用できます。逆プロキシがHostを書き換える場合やHTTPSを終端する場合は、`APP_ORIGIN`にブラウザで開くオリジン（パスなし、必要ならポートを含む）を設定し、サーバーを再起動してください。転送ヘッダーだけを根拠に別オリジンを許可することはありません。

APIキー未設定でも他の取得先は動作します。書誌候補が得られた場合は取得結果を表示し、Google Booksの429など取得先ごとの情報は「取得先の詳細」に表示します。

## 操作

1. 「書籍」「論文」「Webサイト」のタブを選び、検索・取得するか、フォームに直接入力する。
2. 個別プレビューで記載スタイル、出力言語、プレーンテキスト／BibTeXを選択する。
3. プレビューからコピー・ダウンロードするか、「リストに追加」を押す。
4. リスト内の文面をクリックすると直接編集できる。つまみをドラッグするか、フォーカスして上下矢印キーで順序を変更する。
5. 「一括コピー」または「全件ダウンロード」で表示順に出力する。プレーンテキストは `.txt`、BibTeXは `.bib` を選べる。

DOI取得ではCrossrefのタイトル候補から日本語を優先します。J-STAGEの日本語版が見つかり、ページのDOIが一致する場合は、日本語の題名・著者名・誌名などを取り込み、取得できない項目はCrossrefのデータで補います。

Webサイトの作成者（組織・個人）は、ページに明記された著者、構造化データの作成者・発行者、関連するWebSiteの著者・作成者・発行者、発行者メタタグの順で取得します。組織は組織名のまま参考文献・BibTeXに出力します。サイト名やドメイン名から作成者を推測することはありません。取得できない場合は作成者欄から手動で追加してください。保存済み文献には自動反映されないため、再取得または編集してください。

作成画面の「記載スタイル」にある「スタイルを自分で定義する」から新しい書式を作成できます。保存済みの書式は「ユーザー定義書式」ページで編集・削除できます。テンプレートでは `[[if publisher]]…[[end]]` で条件付き表示、`\{` で波括弧を文字として表示できます。

既存の複数リストは初回起動時に単一リストへ統合します。最後に開いたリストの記載スタイルと出力言語を引き継ぎます。

## 検証コマンド

```sh
npm run typecheck
npm test
npm run build
npx playwright install chromium firefox webkit
npm run test:e2e
```

外部サービスへ接続するスモークテストは通常の単体テストから分離しています。

```sh
LIVE_METADATA=1 npx vitest run tests/live.test.ts --reporter=verbose
```

実APIテストは情報源の停止・利用制限・ネットワーク環境で失敗することがあります。通常の回帰テストは固定データを使います。PlaywrightのWebKitはSafari実機そのものではありません。

## 本番ビルド・Docker

```sh
npm run build
npm start
```

```sh
docker build -t reference-maker .
docker run --rm -p 3000:3000 --env-file .env.local reference-maker
```

Dockerfileは非rootユーザーでstandalone出力を起動します。環境変数が不要なら`--env-file .env.local`を省略できます。Dockerイメージの実ビルドはこの開発環境では未検証です。

公開する場合はHTTPS終端と入口側のレート制限を用意してください。アプリ内の同時取得数8・毎分60件の制限はプロセス単位です。複数インスタンス間の共通制限にはなりません。逆プロキシはHostを維持し、リクエスト本文・接続時間の上限を設定してください。実装ではAPI本文16KB、URL応答2MB、取得全体15秒、リダイレクト4回を上限としています。

## Cloudflare Workers での書誌取得

Cloudflare Workers では標準の `fetch()` を使います。公開 Worker の互換性フラグ `global_fetch_strictly_public` を有効にし、公開インターネット向けの通信を使用します。利用者が指定した URL と各リダイレクト先を検証し、未登録のホストは DNS 応答に非公開 IP が含まれる場合に拒否します。Workers での実際の接続先の制限は Cloudflare の公開ルーティングが担い、Node.js では検証済み IP に接続を固定します。両環境でタイムアウト、リダイレクト回数、応答本文の 2 MB 上限を適用します。

## コード構成

| パス | 内容 |
| --- | --- |
| src/components/workspace.tsx | 作成画面とユーザー定義書式の管理ページ |
| src/lib/model.ts | 書誌・リスト・書式のZodスキーマ |
| src/lib/db.ts | IndexedDB、単一リストへの移行、保存と並べ替え |
| src/lib/citation.ts | CSL整形、BibTeX、スタイル順 |
| src/lib/template.ts | 制限付きテンプレートの解析・展開 |
| src/lib/server/metadata.ts | Crossref・DataCite・NDL・Google Books・HTMLメタデータの変換 |
| src/lib/server/safe-fetch.ts | DNS検証・接続先固定・リダイレクト検証・応答制限 |
| src/app/api/metadata/resolve/route.ts | 情報取得API |
| public/styles | 同梱CSL、locale、取得コミット記録 |
| tests | 単体・結合・ブラウザ・実APIのテスト |

## スタイルの更新

```sh
node scripts/vendor-styles.mjs
npm test
```

スクリプトはCSLのコミットを記録して、7スタイルと2localeだけを取得します。更新時は書式差分と準拠ガイドを確認してください。作者情報・ライセンス情報は元ファイル内に保持しています。[Citation Style Language](https://citationstyles.org/)のスタイルを使用し、同梱ファイルは記載されたCC BY-SA 3.0条件で配布します。
