import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

async function addBook(page: Page, title: string) {
  await page.getByRole("tab", { name: "書籍" }).click();
  await page.getByRole("button", { name: "入力をクリア" }).click();
  await page.getByRole("textbox", { name: "書名", exact: true }).fill(title);
  await page.getByRole("button", { name: "リストに追加" }).click();
  await expect(
    page.getByRole("button", { name: `${title}の参考文献を編集` }),
  ).toBeVisible();
}

test("keeps drafts by type and displays a stacked mobile layout", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await addBook(page, "手入力した書籍");
  await expect(
    page.getByRole("textbox", { name: "書名", exact: true }),
  ).toHaveValue("手入力した書籍");
  await page.getByRole("tab", { name: "論文" }).click();
  await page.getByLabel("論文タイトル").fill("入力途中の論文");
  await page.getByRole("tab", { name: "書籍" }).click();
  await expect(
    page.getByRole("textbox", { name: "書名", exact: true }),
  ).toHaveValue("手入力した書籍");
  await page.getByRole("button", { name: "入力をクリア" }).click();
  await expect(
    page.getByRole("textbox", { name: "書名", exact: true }),
  ).toHaveValue("");
  await page.getByRole("tab", { name: "論文" }).click();
  await expect(page.getByLabel("論文タイトル")).toHaveValue("入力途中の論文");

  const form = await page
    .getByRole("region", { name: "文献を入力" })
    .boundingBox();
  const preview = await page
    .getByRole("region", { name: "個別プレビュー" })
    .boundingBox();
  const list = await page
    .getByRole("region", { name: "参考文献リスト" })
    .boundingBox();
  expect(form!.y + form!.height).toBeLessThan(preview!.y);
  expect(preview!.y + preview!.height).toBeLessThan(list!.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await page.screenshot({
    path: testInfo.outputPath("mobile.png"),
    fullPage: true,
  });
});

test("edits in place, restores formatting overrides and renumbers after reordering", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  await addBook(page, "最初の書籍");
  await addBook(page, "次の書籍");
  const style = page.getByRole("combobox", {
    name: "記載スタイル",
    exact: true,
  });
  const language = page.getByRole("combobox", {
    name: "出力言語",
    exact: true,
  });
  await style.selectOption("ieee");
  await language.selectOption("ja-JP");
  const firstEntry = page.getByRole("button", {
    name: "最初の書籍の参考文献を編集",
  });
  await expect(firstEntry).toContainText("[1]");
  const form = await page
    .getByRole("region", { name: "文献を入力" })
    .boundingBox();
  const list = await page
    .getByRole("region", { name: "参考文献リスト" })
    .boundingBox();
  expect(form!.x + form!.width).toBeLessThan(list!.x);
  for (const file of ["reorder", "delete"]) {
    const icon = page.locator(`img[src="/icons/${file}.svg"]`).first();
    await expect
      .poll(() =>
        icon.evaluate((node: HTMLImageElement) => [
          node.naturalWidth,
          node.naturalHeight,
          node.width,
          node.height,
        ]),
      )
      .toEqual([16, 16, 16, 16]);
  }
  await page.screenshot({
    path: testInfo.outputPath("desktop.png"),
    fullPage: true,
  });
  await firstEntry.click();
  let editor = page.getByRole("textbox", {
    name: "最初の書籍の参考文献を編集",
  });
  await editor.fill("手直しした参考文献");
  await editor.press("Tab");
  await expect(firstEntry).toContainText("手直しした参考文献");
  await language.selectOption("en-US");
  await expect(firstEntry).not.toContainText("手直しした参考文献");
  await language.selectOption("ja-JP");
  await expect(firstEntry).toContainText("手直しした参考文献");

  await firstEntry.click();
  editor = page.getByRole("textbox", { name: "最初の書籍の参考文献を編集" });
  await editor.fill("取り消す変更");
  await editor.press("Escape");
  await expect(firstEntry).toContainText("手直しした参考文献");
  await page
    .getByRole("button", { name: /次の書籍を並べ替え/ })
    .press("ArrowUp");
  await expect(firstEntry).toContainText("[2]");
  await page.reload();
  await expect(firstEntry).toContainText("[2]");
  await expect(firstEntry).toContainText("手直しした参考文献");
  await page.getByRole("button", { name: "最初の書籍を削除" }).click();
  await expect(firstEntry).toHaveCount(0);
  await page.getByRole("button", { name: "元に戻す" }).click();
  await expect(firstEntry).toContainText("[2]");
});

test("shares the BibTeX format for individual preview and downloads", async ({
  page,
}) => {
  await page.goto("/");
  await addBook(page, "ダウンロード用の書籍");
  await page.getByRole("button", { name: "BibTeX", exact: true }).click();
  await expect(page.locator("pre[aria-label='個別プレビュー']")).toContainText(
    "@book",
  );
  const individual = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "ダウンロード（.bib）", exact: true })
    .click();
  const file = await individual;
  expect(file.suggestedFilename()).toMatch(/^reference-.*\.bib$/);
  expect(await readFile((await file.path())!, "utf8")).toContain(
    "ダウンロード用の書籍",
  );
  const batch = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "全件ダウンロード（.bib）", exact: true })
    .click();
  expect((await batch).suggestedFilename()).toMatch(/^references-.*\.bib$/);
});

test("creates and selects a custom style and manages it on its own page", async ({
  page,
}) => {
  await page.goto("/");
  await addBook(page, "書式の動作確認");
  const select = page.getByRole("combobox", {
    name: "記載スタイル",
    exact: true,
  });
  await select.selectOption("__new__");
  const modal = page.getByRole("dialog");
  await modal.getByLabel("書式名").fill("研究室指定");
  await modal
    .getByRole("textbox", { name: "書籍", exact: true })
    .fill("研究室：{title}");
  await modal.getByRole("button", { name: "作成完了" }).click();
  await expect(modal).not.toBeVisible();
  await expect(select.locator("option:checked")).toHaveText("研究室指定");
  await expect(page.locator("pre[aria-label='個別プレビュー']")).toContainText(
    "研究室：書式の動作確認",
  );

  await page.getByRole("link", { name: "ユーザー定義書式" }).click();
  await expect(page).toHaveURL(/\/styles$/);
  await page.getByRole("button", { name: "研究室指定" }).click();
  await page.getByLabel("書式名").fill("研究室用");
  await page.getByRole("button", { name: "変更を保存" }).click();
  await expect(page.getByRole("button", { name: "研究室用" })).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "削除", exact: true }).click();
  await page.getByRole("link", { name: "作成画面へ戻る" }).click();
  await expect(select).toHaveValue("harvard");
  await expect(
    page.getByRole("textbox", { name: "書名", exact: true }),
  ).toHaveValue("書式の動作確認");
});

test("resolves metadata candidates and displays HTML-looking titles as plain text", async ({
  page,
}) => {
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
  await page.getByLabel("ISBN または書名").fill("候補の書籍");
  await page.getByRole("button", { name: "検索", exact: true }).click();
  await page.getByRole("button", { name: "<script>候補 B</script>" }).click();
  await expect(
    page.getByRole("textbox", { name: "書名", exact: true }),
  ).toHaveValue("<script>候補 B</script>");
  await expect(page.locator("pre[aria-label='個別プレビュー']")).toContainText(
    "候補 B",
  );
});

test("copies the exact active output using the native clipboard", async ({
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
  await addBook(page, "コピー用の書籍");
  const preview = page.locator("pre[aria-label='個別プレビュー']");
  await expect(preview).toContainText("コピー用の書籍");
  for (const format of ["プレーンテキスト", "BibTeX"]) {
    await page.getByRole("button", { name: format, exact: true }).click();
    const content = await preview.textContent();
    await page.getByRole("button", { name: "コピー", exact: true }).click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(content);
  }
});

test("reports a successful book lookup separately from a provider warning", async ({
  page,
}) => {
  await page.route("**/api/metadata/resolve", (route) =>
    route.fulfill({
      json: {
        candidates: [
          {
            id: "book",
            title: "書誌情報のある本",
            type: "book",
            authors: [{ displayName: "サプー" }],
          },
        ],
        warnings: ["Google Booksから取得できませんでした。"],
        searchUnavailable: false,
      },
    }),
  );
  await page.goto("/");
  await page
    .getByRole("textbox", { name: "ISBN または書名" })
    .fill("9784297142858");
  await page.getByRole("button", { name: "検索", exact: true }).click();
  await expect(page.getByText("書誌情報を取得しました。")).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "著者", exact: true }),
  ).toHaveValue("サプー");
  const warning = page.getByText("Google Booksから取得できませんでした。");
  await expect(warning).toBeHidden();
  await page.getByText("取得先の詳細", { exact: true }).click();
  await expect(warning).toBeVisible();
});
