import { test, expect, type APIRequestContext } from "@playwright/test";
import { readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { DEFAULT_PARAMETERS } from "../shared/protocol";
import { selectOption } from "./helpers";
const create = (request: APIRequestContext) =>
  request.post("/api/acceptance", {
    data: {
      scenarioId: "hosts",
      target: "browser",
      parameters: DEFAULT_PARAMETERS,
      status: "failed",
      priority: "P1",
      title: "Round reset fixture",
      note: "Playwright round reset fixture",
    },
  });
test("a new round clears records, images, runs and exports while keeping project settings", async ({
  page,
  request,
}) => {
  const created = await create(request);
  expect(created.ok()).toBe(true);
  const record = await created.json();
  const settings = await (await request.get("/api/settings")).json();
  const before = await (await request.get("/api/round")).json();
  expect(before.records).toBeGreaterThan(0);
  await page.goto("/");
  await page.getByRole("button", { name: "开始新一轮", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "开始新一轮", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(
    `验收记录 ${before.records} 条 · 回收站 ${before.trashed} 条`,
  );
  await expect(dialog).toContainText("先归档到 archives/（可手动恢复）");
  await expect(
    dialog.getByRole("checkbox", { name: "归档本轮数据" }),
  ).toBeChecked();
  for (const width of [460, 900]) {
    await page.setViewportSize({ width, height: 720 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(
      dialog.getByRole("button", { name: "归档并清空" }),
    ).toBeInViewport();
  }
  await page.setViewportSize({ width: 1600, height: 1000 });
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect((await (await request.get("/api/round")).json()).records).toBe(
    before.records,
  );
  await page.getByRole("button", { name: "开始新一轮", exact: true }).click();
  await page
    .getByRole("dialog", { name: "开始新一轮", exact: true })
    .getByRole("button", { name: "归档并清空" })
    .click();
  await expect(page.getByRole("status")).toContainText("已开始新一轮");
  const after = await (await request.get("/api/round")).json();
  expect(after.records).toBe(0);
  expect(after.trashed).toBe(0);
  expect(after.screenshots).toBe(0);
  expect(after.runs).toBe(0);
  expect(after.exports).toBe(0);
  expect(after.archives).toHaveLength(before.archives.length + 1);
  const archived = join(settings.dataDirectory, "archives", after.archives.at(-1)!);
  expect(after.archives.at(-1)).toMatch(/^round-/);
  await expect(page.getByLabel("归档路径", { exact: true })).toHaveValue(archived);
  const records = JSON.parse(
    await readFile(join(archived, "acceptance.json"), "utf8"),
  );
  expect(records.map((item: { id: string }) => item.id)).toContain(record.id);
  expect(await readdir(archived)).toContain("manifest.json");
  const kept = await (await request.get("/api/settings")).json();
  expect(kept.settings).toEqual(settings.settings);
  expect(kept.active).toEqual(settings.active);
  await page.getByRole("button", { name: "关闭", exact: true }).click();
  await expect(page.getByLabel("归档路径", { exact: true })).toHaveCount(0);
  // The same dialog is fully translated for the English workbench.
  await selectOption(page.getByLabel("Workbench language"), "en-US");
  await page.getByRole("button", { name: "Start a new round", exact: true }).click();
  const english = page.getByRole("dialog", {
    name: "Start a new round",
    exact: true,
  });
  await expect(english).toContainText(
    "Archive to archives/ first (restorable by hand)",
  );
  await expect(english).toContainText("0 records · 0 in trash");
  await english.getByRole("button", { name: "Cancel", exact: true }).click();
  await selectOption(page.getByLabel("Workbench language"), "zh-CN");
  // Keep the shared e2e data directory small between runs.
  await rm(join(settings.dataDirectory, "archives"), {
    recursive: true,
    force: true,
  });
});
test("reset refuses while work is active and reports the reason", async ({
  page,
  request,
}) => {
  const created = await create(request);
  expect(created.ok()).toBe(true);
  const record = await created.json();
  await page.route("**/api/round/reset", (route) =>
    route.fulfill({
      status: 409,
      json: {
        error:
          "请先停止实例和测试再开始新一轮 / Stop instances and tests before starting a new round",
      },
    }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "开始新一轮", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "开始新一轮", exact: true });
  await dialog.getByRole("button", { name: "归档并清空" }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Stop instances and tests before starting a new round",
  );
  await expect(
    dialog.getByRole("button", { name: "归档并清空" }),
  ).toBeEnabled();
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  const state = await (await request.get("/api/state")).json();
  expect(
    state.records.some((item: { id: string }) => item.id === record.id),
  ).toBe(true);
  expect(
    (await (await request.get("/api/round")).json()).records,
  ).toBeGreaterThan(0);
});
