# 技術スタック選定書

作成日：2026-10-15
状態：初期実装済み。検証結果・残課題は[実装記録](./IMPLEMENTATION.md)を参照。
関連文書：[要件定義書](./REQUIREMENTS.md)、[仕様書](./SPECIFICATION.md)

## 1. 選定結果

TypeScriptとNext.jsで画面・情報取得APIをまとめ、文献はブラウザ内のIndexedDBへ保存する。組み込みスタイルはCitation.jsとCSLで整形し、ユーザー定義書式は専用の小さなテンプレート処理として実装する。

| 領域 | 採用技術 | 役割・選定理由 |
| --- | --- | --- |
| 言語 | TypeScript（strict） | 画面、API、書誌データ変換で型を共有する |
| アプリ基盤 | Next.js App Router、React | 編集画面と情報取得APIを同じプロジェクトで管理する |
| API | Next.js Route Handlers、Node.js runtime | 外部APIアクセス、秘密鍵管理、安全なURL取得を担当する |
| 実行環境 | 導入時にサポート中のNode.js LTS | 選定パッケージと互換性のあるバージョンを固定する |
| パッケージ管理 | npm、package-lock.json | 導入手順を簡潔にし、CIではnpm ciで再現する |
| UI・スタイル | Tailwind CSS、標準HTML要素 | フォーム・一覧・レスポンシブ表示を構築する |
| 状態管理 | Reactのstate/reducer、Dexieの購読 | 編集中の状態と保存済みデータを分ける |
| 入力検証 | Zod | 入力、API応答、JSONバックアップを実行時検証する |
| ブラウザ保存 | IndexedDB、Dexie、dexie-react-hooks | 文献・リスト・カスタム書式の永続化と更新反映を扱う |
| 組み込み書式 | Citation.js core＋plugin-csl、CSLスタイル・locale | citeproc-jsを利用した参考文献整形を行う |
| BibTeX | Citation.js plugin-bibtex＋アプリ側変換層 | 書誌情報からBibTeXを生成し、引用キーや項目対応を管理する |
| ユーザー定義書式 | TypeScript製の限定テンプレート処理 | 変数と条件付き表示を解釈する |
| HTML解析 | Cheerio | 取得済みHTMLからメタデータを抽出する |
| XML解析 | fast-xml-parser | NDLのXML応答を内部データへ変換する。導入時に安全設定・互換性を確認する |
| 単体・結合テスト | Vitest | 書誌変換、書式、入力検証、保存処理、取得制御を検証する |
| ブラウザテスト | Playwright | 登録・復元・コピー・一括出力を検証する |
| 静的検査 | tsc、ESLint、Prettier | 型、コード規約、整形を検査する |
| 配備方式 | Next.jsのNode.jsサーバーをDockerコンテナ化 | URL取得のネットワーク制御が可能な構成を基本とする |

Next.jsはRoute HandlersでAPIを構築でき、Node.jsサーバーとして自己ホストできる。DexieはIndexedDBのラッパーで、React向けの連携方法が用意されている。[Next.js Route Handlers](https://nextjs.org/docs/app/getting-started/route-handlers)、[自己ホスト](https://nextjs.org/docs/app/guides/self-hosting)、[Dexie Reactガイド](https://dexie.org/docs/Tutorial/React)

ZodはTypeScriptと実行時スキーマ検証を組み合わせられる。Tailwind CSSはPostCSS経由で導入する。[Zod](https://zod.dev/)、[Tailwind CSS](https://tailwindcss.com/docs/installation/using-postcss)

具体的なパッケージ版はプロジェクト初期化時に相互互換性・保守状況を確認し、lockfileと実行環境設定に固定する。本書は未確認の「最新版」番号を指定しない。

## 2. 比較と判断

| 選択肢 | 評価 | 判断 |
| --- | --- | --- |
| Next.js＋TypeScript | 画面とAPIを一体管理でき、書誌変換も同じ言語で共有できる。クライアントとサーバーの境界管理は必要 | 採用 |
| Vite＋React＋独立したNode.js API | ブラウザ主体の構成には適するが、API側の構成・開発起動・配備を別途整える必要がある | APIを独立運用する段階で再検討 |
| React＋Python/FastAPI | Pythonでの解析には向くが、初期版ではPDF解析がなく、言語とデータ定義を二重に管理する利点が小さい | 初期版では不採用 |
| サーバーDB＋認証基盤 | 同期・共有には適するが、現時点のブラウザ保存・ログインなしの前提には不要 | 同期要件が追加された場合に検討 |
| 全スタイルの手書き実装 | 個別の調整は可能だが、著者表記・日付・欠損処理などの維持負担が大きい | 組み込みスタイルにはCSLを採用 |

Next.jsを採用する主な理由は、編集機能と情報取得APIを一つのコードベースで保守できること。SEOやサーバー描画を必須要件とはしない。

## 3. 処理の分担

```mermaid
flowchart TD
    UI[ブラウザ: React編集画面] --> DB[Dexie / IndexedDB]
    UI --> Model[アプリ独自の書誌データ]
    Model --> CSL[CSL変換 / Citation.js]
    Model --> Custom[ユーザー定義テンプレート]
    Model --> Bib[BibTeX変換 / Citation.js]
    CSL --> Text[プレーンテキスト表示・コピー]
    Custom --> Text
    Bib --> BibView[BibTeX専用表示・コピー]
    UI --> API[Next.js情報取得API]
    API --> Providers[Crossref / DataCite / NDL / Google Books]
    API --> Fetch[安全なURL取得 / HTML解析]
```

- リスト保存、書式変更、プレビュー、BibTeX生成、コピーはブラウザ側で行う。
- IndexedDBとクリップボードへのアクセスはクライアント側に限定し、サーバー描画中に呼び出さない。
- 情報取得APIには検索値や識別子だけを送り、リスト全体を送信しない。
- 編集途中のデータはReactで保持し、「保存」操作でDexieのトランザクションにより確定する。
- CSL-JSONは整形用の中間形式とする。取得元、編集履歴、日付精度などを持つアプリ独自モデルを正本として保存する。
- Citation.jsを通じた暗黙のネットワーク取得は利用せず、外部アクセスをサーバー側アダプターへ集約する。
- UIから独立した整形モジュールを設け、500件の生成性能を測定する。必要ならWeb Workerへ移す。

## 4. 記載スタイルとBibTeX

### 4.1 組み込みスタイル

Citation.jsのCSL出力プラグインはciteproc-jsで整形し、追加スタイルを登録できる。必要な7種類のCSLと日本語・英語localeのみをアプリに同梱する。[Citation.js出力仕様](https://github.com/larsgw/citation.js/blob/main/docs/output_formats.md)、[プラグイン拡張](https://citation.js.org/api/0.7/tutorial-output_plugins.html)

| スタイル | 採用方針 |
| --- | --- |
| ハーバード方式 | 採用するガイドを確定して対応CSLを選ぶ。画面にガイド名を表示する |
| バンクーバー方式 | 採用ガイドとCSLの連番・著者省略・項目順を照合する |
| SIST 02 | 公式CSLリポジトリのsist02.cslを基点とし、採用版と日本語例を照合する |
| APAスタイル | 採用版を確定し、その版に対応するCSLを選ぶ |
| IEEE・MLA 第9版・Chicago 第18版 | CSL公式リポジトリの対応スタイルを同梱する。ChicagoはNotes and Bibliography方式の文献一覧を出力する |

SIST 02の定義ファイルは存在するが、存在だけで要求への完全準拠を判断しない。[sist02.csl](https://github.com/citation-style-language/styles/blob/master/sist02.csl)

- 通常出力はテキスト形式を指定する。HTML出力を正規表現で削って流用しない。
- 表示順を利用者が指定した場合は、CSLによる再ソートを抑止し、番号と出力順の一致を検証する。
- 一括出力はリスト全体を処理し、同著者・同年の区別など、他文献に依存する表記も確認する。
- 採用するCSLとlocaleの取得元・コミット・ライセンスを記録し、更新時には出力差分を確認する。
- CSLスタイルの配布条件に沿って帰属表示と作者情報を保持する。[CSLスタイルリポジトリ](https://github.com/citation-style-language/styles)

### 4.2 ユーザー定義

利用者にはCSL XMLを編集させず、仕様書の変数と条件付きブロックを扱う専用エディターを提供する。構文解析結果を検証してから展開し、evalや任意JavaScriptを実行しない。組み込みスタイルと同じ書誌データを入力にするが、処理系は分離する。

### 4.3 BibTeX

`@citation-js/core`と`@citation-js/plugin-bibtex`を採用する。BibTeX出力機能は公式APIで提供されている。[BibTeX出力API](https://citation.js.org/api/0.7/module-%40citation-js_plugin-bibtex.output.html)

引用キー、団体著者、閲覧日、サイト名、論文番号の対応はアプリ側変換層で明示する。ライブラリ標準出力が既存仕様と一致するかを導入時に検証し、不足は構造化データの変換で補う。BibLaTeXに置き換えて要件を満たしたことにはしない。

## 5. 情報取得サービス

| 対象 | 採用サービス | 役割 |
| --- | --- | --- |
| DOI | Crossref REST API | 最初の検索先とする |
| DOIの補完 | DataCite REST API | Crossrefで見つからないDOIの検索先とする |
| 日本語書籍・ISBN・書名 | 国立国会図書館サーチ SRU API | 国内書籍の主要取得先とする |
| 書籍の補完 | Google Books API | 書名・ISBNの候補を補完する |
| 一般URL | サーバーHTTP取得＋Cheerio | 書誌用meta、JSON-LD、一般meta、titleから抽出する |

CrossrefとDataCiteはそれぞれメタデータ取得APIを提供する。いずれもすべてのDOIを収録する前提にはしない。[Crossref REST API](https://www.crossref.org/documentation/retrieve-metadata/rest-api/)、[DataCite REST API](https://support.datacite.org/docs/api)

NDLはSRUなどの検索APIでXMLを提供し、API提供対象には制限がある。Google BooksはVolumes検索を提供する。[NDL API仕様](https://ndlsearch.ndl.go.jp/en/help/api/specifications)、[Google Books Volumes](https://developers.google.com/books/docs/v1/reference/volumes/list)

- サービスごとに取得・正規化アダプターを作り、返却データをZodで検証する。
- ISBNの一致、版、著者、出版年を候補比較に用いる。同名の別版を自動的に統合しない。
- 欠損項目は保持し、取得元が競合した場合は利用者の確認対象にする。
- 15秒の全体予算内で取得し、サービスごとの処理がそれぞれ15秒待たないようにする。
- 429や障害を無制限に再試行しない。レート制限・キャッシュ方針は各提供元の条件と運用予算に合わせる。
- 技術的な取得先は上記を選定するが、利用条件、APIキー、上限、日本語文献の取得品質の確認は公開前の必須作業として残す。料金・無料枠は本書で保証しない。

## 6. URL取得と配備

HTML解析にはCheerioを使用する。Cheerioはブラウザではなく、ページのJavaScriptを実行しないため、静的メタデータの解析に用途を限定する。[Cheerio](https://cheerio.js.org/docs/intro/)

取得処理はNode.js上で実装し、接続先IPを制御できるHTTPクライアント構成を使用する。ライブラリ単体で安全性を満たしたとは判断しない。

- HTTP/HTTPSのみを許可し、URL内の認証情報を拒否する。
- IPv4・IPv6、内部・予約アドレス、リダイレクト先を検証する。
- 検証済みIPと実際の接続先を一致させ、DNSの再解決で検証を迂回しない。HTTPSの証明書検証は維持する。
- 自動リダイレクトを止め、各遷移を再検証する。
- 応答サイズは展開後のサイズも制限し、タイムアウトと同時取得数上限を設ける。
- XMLはDOCTYPEを含む入力を拒否し、外部実体を解決せず、サイズ・解析負荷を制限する。fast-xml-parserには実体処理機能があるため、採用版の設定を確認して無効化する。[fast-xml-parser](https://github.com/NaturalIntelligence/fast-xml-parser)

配備方式はDocker上のNext.js Node.jsサーバーとする。HTTPS終端、レート制限、外向き通信制御を配置できるホスティングを選ぶ。ホスティング事業者とプランは予算未確定のため保留する。アプリのメモリ内カウンターだけでは複数インスタンス共通の制限にならないため、公開時には入口側の共通制限を設ける。

## 7. 保存とデータ移行

Dexieで文献、リスト、カスタム書式、設定を保存し、スキーマ変更時はマイグレーションを定義する。複数項目の更新はトランザクションで処理する。

IndexedDBはブラウザとオリジンに結び付くため、公開ドメイン変更でも保存内容は自動移行されない。ドメイン移行前にはJSONバックアップを案内する。[Dexie Reactガイド](https://dexie.org/docs/Tutorial/React)

JSON復元はZodでスキーマ版・項目・容量を検証し、新規リストとして追加する。BibTeXは出力用途とし、完全なバックアップに代用しない。

## 8. 検証方針と採用確定条件

テスト基盤は[Vitest](https://vitest.dev/guide/)と[Playwright](https://playwright.dev/docs/intro)を採用する。依存関係を導入した段階で、以下を優先して確認する。

| 検証 | 合格条件 |
| --- | --- |
| CSLの適合 | 4スタイル×3文献種別が採用ガイドの期待結果と一致する。日本語・欠損・複数著者を含む |
| 順序 | 手動順・スタイル順・選択項目出力で順序と連番が一致する |
| BibTeX | 引用キー維持、団体名、特殊文字、日本語、閲覧日を保持し、別のパーサーでも読み込める |
| ブラウザ実行 | CSL・BibTeXがブラウザで生成でき、サーバー専用依存がクライアントへ混入しない |
| 保存 | 再読み込み、バックアップ復元、スキーマ移行、容量不足時の挙動を確認する |
| 外部取得 | 各サービスの実接続を少数例で確認し、通常の自動テストは固定データで再現する |
| URL取得 | 内部IP、IPv6、DNS再解決、内部宛てリダイレクト、過大応答を拒否する |
| 性能 | 500件の一括生成が要件の1秒以内に収まるか測定する |

PlaywrightではChromium・Firefox・WebKitを中心に自動検証し、対象ブラウザの実機確認を別途行う。WebKitの自動テストだけでSafari実機対応済みとはしない。

CSLの準拠ガイド、ライブラリ変換の不足、公開環境での接続制御に問題が出た場合は、該当モジュールのみを差し替える。導入後の実API接続・性能試験の結果は[実装記録](./IMPLEMENTATION.md)に記録する。

## 9. 初期版で導入しないもの

- サーバーDB、ORM、認証基盤：ブラウザ保存の初期要件では使用しない。
- Reduxなどの追加状態管理基盤：ReactとDexieで開始する。
- LLMによる書誌補完：取得できない情報は手動編集とし、推測で補わない。
- Puppeteerなどによる実ブラウザ巡回：静的メタデータ取得を範囲とする。
- 全CSLスタイルのバンドル：必要なスタイルとlocaleに限定する。

## 10. 次の実装作業

1. 依存ライブラリとNode.jsの互換バージョンを固定し、最小プロジェクトを作成する。
2. 採用ガイドを確定し、CSL・BibTeX・日本語出力・順序制御を小規模に検証する。
3. 共通書誌モデル、Zodスキーマ、Dexie保存層を実装する。
4. 手動登録・スタイル選択・コピー・リスト保存を実装する。
5. 外部情報源と安全なURL取得を追加する。
6. カスタム書式・バックアップ・受け入れ試験を完成させる。

要件定義書のTBD-01（スタイルの準拠版）、TBD-03の利用条件・取得品質、TBD-05（公開先・予算）は引き続き未決事項とする。技術選定によって未検証のサービス利用や書式準拠まで確定した扱いにはしない。
