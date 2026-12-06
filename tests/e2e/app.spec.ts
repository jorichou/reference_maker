import { test, expect } from "@playwright/test";
test("create, save, restore, style, BibTeX, custom format, backup", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "参考文献を、整える。" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "マイライブラリ", exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("home.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "手動で文献を作成" }).click();
  await page
    .getByLabel("タイトル *", { exact: true })
    .fill("参考文献づくりの実践");
  await page.getByLabel("出版年・公開日", { exact: true }).fill("2024");
  await page.getByLabel("出版社", { exact: true }).fill("学術書房");
  await page.getByRole("button", { name: "著者を追加" }).click();
  await page.getByLabel("著者1の名前").fill("山田 太郎");
  await expect(
    page.getByRole("button", { name: "リストに保存", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "リストに保存", exact: true }).click();
  await expect(page.getByText("文献をリストに保存しました")).toBeVisible();
  await page
    .getByRole("button", { name: "ライブラリ", exact: false })
    .first()
    .click();
  await expect(
    page.getByRole("heading", { name: "参考文献づくりの実践" }),
  ).toBeVisible();
  await page
    .getByRole("combobox", { name: "記載スタイル", exact: true })
    .selectOption("apa");
  await expect(page.getByLabel("一括プレビュー")).toHaveValue(/2024/);
  await page.getByRole("button", { name: "BibTeX出力", exact: true }).click();
  await expect(page.getByLabel("BibTeX出力結果")).toHaveValue(/@book/);
  await expect(page.getByLabel("BibTeX出力結果")).toHaveValue(
    /参考文献づくりの実践/,
  );
  await page.getByRole("button", { name: "BibTeXを閉じる" }).click();
  await page.reload();
  await page
    .getByRole("button", { name: "ライブラリ", exact: false })
    .first()
    .click();
  await expect(
    page.getByRole("combobox", { name: "記載スタイル", exact: true }),
  ).toHaveValue("apa");
  await expect(
    page.getByRole("heading", { name: "参考文献づくりの実践" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "記載スタイル", exact: true }).click();
  await page.getByRole("button", { name: "書式を作成", exact: true }).click();
  await page.getByLabel("書式名", { exact: true }).fill("研究室の書式");
  await page
    .getByLabel("書籍のテンプレート", { exact: false })
    .fill("{title} / {year}");
  await page.getByRole("button", { name: "書式を保存", exact: true }).click();
  await expect(page.getByText("カスタム書式を保存しました")).toBeVisible();
  await page.getByRole("button", { name: "使用する", exact: true }).click();
  await page
    .getByRole("button", { name: "ライブラリ", exact: false })
    .first()
    .click();
  await expect(page.getByLabel("一括プレビュー")).toHaveValue(
    "参考文献づくりの実践 / 2024",
  );
  await page.getByRole("button", { name: "データ管理", exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "JSONバックアップを出力" }).click();
  expect((await download).suggestedFilename()).toMatch(/references-.*\.json/);
});
test("metadata candidates and mobile layout", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "情報を取得", exact: true }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "入力" }),
  ).toContainText("入力");
  await page.getByRole("button", { name: "手動で文献を作成" }).click();
  await page.getByLabel("タイトル *", { exact: true }).fill("モバイルでの文献");
  await page.getByRole("button", { name: "リストに保存", exact: true }).click();
  await expect(page.getByText("文献をリストに保存しました")).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("mobile.png"),
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("clipboard content matches text and BibTeX previews", async ({
  page,
  context,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "Native clipboard permission check runs on Chromium",
  );
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await page.getByRole("button", { name: "手動で文献を作成" }).click();
  await page
    .getByLabel("タイトル *", { exact: true })
    .fill("コピーを検証する文献");
  await expect(page.getByLabel("個別プレビュー")).toHaveValue(/コピーを検証/);
  const plain = await page.getByLabel("個別プレビュー").inputValue();
  await page.getByRole("button", { name: "コピー", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(plain);
  await page.getByRole("button", { name: "BibTeX出力", exact: true }).click();
  const bib = await page.getByLabel("BibTeX出力結果").inputValue();
  await page
    .getByRole("button", { name: "BibTeXをコピー", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(bib);
});

test("metadata candidate selection and escaped titles", async ({ page }) => {
  await page.route("**/api/metadata/resolve", (route) =>
    route.fulfill({
      json: {
        candidates: [
          {
            id: "first",
            title: "候補の書籍 A",
            type: "book",
            publisher: "出版社 A",
          },
          {
            id: "second",
            title: "<script>候補 B</script>",
            type: "book",
            publisher: "出版社 B",
          },
        ],
        warnings: [],
      },
    }),
  );
  await page.goto("/");
  await page.getByLabel("URL・DOI・書名・ISBN").fill("検索する書名");
  await page.getByRole("button", { name: "情報を取得", exact: true }).click();
  await page.getByRole("button", { name: /候補の書籍 A/ }).click();
  await expect(page.getByLabel("タイトル *", { exact: true })).toHaveValue(
    "候補の書籍 A",
  );
  await page.getByRole("button", { name: "リストに保存", exact: true }).click();
  await expect(page.getByText("文献をリストに保存しました")).toBeVisible();
});

test("switches bibliography output language and restores it after reload", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "手動で文献を作成" }).click();
  await page.getByRole("button", { name: "Webサイト", exact: true }).click();
  await page.getByLabel("タイトル *", { exact: true }).fill("言語切り替えの例");
  await page.getByLabel("URL", { exact: true }).fill("https://example.org/");
  await page.getByLabel("閲覧日", { exact: true }).fill("2026-01-15");
  const style = page.getByRole("combobox", {
    name: "記載スタイル",
    exact: true,
  });
  const language = page.getByRole("combobox", {
    name: "出力言語",
    exact: true,
  });
  const individual = page.getByLabel("個別プレビュー");
  await style.selectOption("ieee");
  await expect(individual).toHaveValue(/Accessed: Jan\. 15, 2026/);
  await language.selectOption("ja-JP");
  await expect(individual).toHaveValue(/参照.*2026年1月15日/);
  await page.getByRole("button", { name: "リストに保存", exact: true }).click();
  await expect(page.getByText("文献をリストに保存しました")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: /^ライブラリ/ }).click();
  await expect(style).toHaveValue("ieee");
  await expect(language).toHaveValue("ja-JP");
  await expect(page.getByLabel("一括プレビュー")).toHaveValue(
    /参照.*2026年1月15日/,
  );
});
