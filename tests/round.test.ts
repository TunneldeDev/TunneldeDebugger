import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resetRound, roundSummary } from "../server/round";
import { AcceptanceStore } from "../server/acceptance";
import { JsonStore } from "../server/storage";
import { DEFAULT_PARAMETERS, type AcceptanceRecord } from "../shared/protocol";
const record = (id: string, deleted = false): AcceptanceRecord => ({
  id,
  scenarioId: "hosts",
  target: "browser",
  parameters: DEFAULT_PARAMETERS,
  source: {
    path: "/test",
    revision: "abc",
    dirtyFingerprint: "def",
    protocol: 1,
  },
  status: "failed",
  note: "Issue",
  screenshots: ["evidence-1.png"],
  updatedAt: new Date().toISOString(),
  ...(deleted ? { deletedAt: new Date().toISOString() } : {}),
});
async function fixture() {
  const data = await mkdtemp(join(tmpdir(), "td-round-"));
  await mkdir(join(data, "artifacts"), { recursive: true });
  await mkdir(join(data, "logs"), { recursive: true });
  await mkdir(join(data, "exports"), { recursive: true });
  await mkdir(join(data, "instances", "run"), { recursive: true });
  await writeFile(
    join(data, "acceptance.json"),
    JSON.stringify([record("kept"), record("trashed", true)]),
  );
  await writeFile(
    join(data, "artifacts.json"),
    JSON.stringify({ "evidence-1.png": { scenarioId: "hosts" } }),
  );
  await writeFile(
    join(data, "artifacts", "evidence-1.png"),
    Buffer.from([137, 80, 78, 71]),
  );
  await writeFile(join(data, "runs.json"), JSON.stringify([{ id: "run" }]));
  await writeFile(join(data, "logs", "run.jsonl"), "{}\n");
  await writeFile(join(data, "exports", "report.zip"), "zip");
  await writeFile(join(data, "instances", "run", "debugger.json"), "{}");
  await writeFile(
    join(data, "project.json"),
    JSON.stringify({ targetPath: "/tmp/target", servicePort: 4760 }),
  );
  await mkdir(join(data, "vite-native"), { recursive: true });
  await writeFile(join(data, "vite-native", "cache.bin"), "cache");
  return data;
}
const missing = (path: string) =>
  assert.rejects(stat(path), { code: "ENOENT" });
test("round summary counts saved, trashed, image, run and export data", async () => {
  const data = await fixture();
  try {
    const summary = await roundSummary(data);
    assert.equal(summary.dataDirectory, data);
    assert.equal(summary.records, 1);
    assert.equal(summary.trashed, 1);
    assert.equal(summary.screenshots, 1);
    assert.equal(summary.runs, 1);
    assert.equal(summary.exports, 1);
    assert.deepEqual(summary.archives, []);
  } finally {
    await rm(data, { recursive: true, force: true });
  }
});
test("archiving a round moves records, images, runs, exports and instances; project settings and caches stay", async () => {
  const data = await fixture();
  try {
    const result = await resetRound(data, true);
    assert.ok(result.archivedTo);
    const archived = result.archivedTo!;
    assert.equal(
      JSON.parse(await readFile(join(archived, "acceptance.json"), "utf8"))
        .length,
      2,
    );
    assert.deepEqual(
      JSON.parse(await readFile(join(archived, "manifest.json"), "utf8"))
        .entries,
      [
        "acceptance.json",
        "artifacts.json",
        "artifacts",
        "runs.json",
        "logs",
        "exports",
        "instances",
      ],
    );
    await missing(join(data, "acceptance.json"));
    await missing(join(data, "artifacts", "evidence-1.png"));
    await missing(join(data, "instances", "run"));
    assert.equal(
      JSON.parse(await readFile(join(data, "project.json"), "utf8")).servicePort,
      4760,
    );
    assert.deepEqual(await readdir(join(data, "vite-native")), ["cache.bin"]);
    assert.deepEqual(await roundSummary(data), {
      dataDirectory: data,
      records: 0,
      trashed: 0,
      screenshots: 0,
      runs: 0,
      exports: 0,
      archives: [archived.split("/").at(-1)!],
    });
    // An already cleared round has nothing left to move.
    assert.deepEqual(await resetRound(data, true), {});
  } finally {
    await rm(data, { recursive: true, force: true });
  }
});
test("deleting a round removes its data without touching earlier archives", async () => {
  const data = await fixture();
  try {
    const archived = await resetRound(data, true);
    await writeFile(
      join(data, "acceptance.json"),
      JSON.stringify([record("second")]),
    );
    await writeFile(join(data, "runs.json"), JSON.stringify([{ id: "next" }]));
    assert.deepEqual(await resetRound(data, false), {});
    await missing(join(data, "acceptance.json"));
    await missing(join(data, "runs.json"));
    await missing(join(data, "artifacts"));
    assert.ok(archived.archivedTo);
    assert.deepEqual(await readdir(join(data, "archives")), [
      archived.archivedTo!.split("/").at(-1)!,
    ]);
    assert.equal(
      JSON.parse(
        await readFile(join(archived.archivedTo!, "acceptance.json"), "utf8"),
      )[0].id,
      "kept",
    );
  } finally {
    await rm(data, { recursive: true, force: true });
  }
});
test("acceptance reset clears saved and trashed records and persists the empty round", async () => {
  const path = await mkdtemp(join(tmpdir(), "td-round-store-"));
  try {
    const disk = new JsonStore<AcceptanceRecord[]>(
      join(path, "records.json"),
      [],
    );
    const store = new AcceptanceStore(disk);
    await store.initialize();
    const saved = await store.save(record("one"));
    await store.save(record("two"));
    await store.remove(saved.id, saved.updatedAt);
    assert.equal(store.list(true).length, 2);
    await store.reset();
    assert.equal(store.list(true).length, 0);
    const restarted = new AcceptanceStore(disk);
    await restarted.initialize();
    assert.equal(restarted.list(true).length, 0);
    await restarted.save(record("fresh"));
    assert.deepEqual(
      restarted.list().map((item) => item.id),
      ["fresh"],
    );
  } finally {
    await rm(path, { recursive: true, force: true });
  }
});
