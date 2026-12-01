import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import type { RoundSummary } from "../shared/round";
import { PublicError } from "./public-error";

/** Round-scoped entries. Project settings, build caches and archives stay. */
export const ROUND_ENTRIES = [
  "acceptance.json",
  "artifacts.json",
  "artifacts",
  "runs.json",
  "logs",
  "reports",
  "exports",
  "instances",
] as const;

async function json<T>(path: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch {
    return fallback;
  }
}

async function entries(path: string) {
  try {
    return await readdir(path, { withFileTypes: true });
  } catch {
    return [];
  }
}

async function exists(path: string) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

export async function roundSummary(data: string): Promise<RoundSummary> {
  const records = await json<{ deletedAt?: string }[]>(
    join(data, "acceptance.json"),
    [],
  );
  const runs = await json<unknown[]>(join(data, "runs.json"), []);
  return {
    dataDirectory: data,
    records: records.filter((record) => !record.deletedAt).length,
    trashed: records.filter((record) => record.deletedAt).length,
    screenshots: (await entries(join(data, "artifacts"))).filter((entry) =>
      entry.name.endsWith(".png"),
    ).length,
    runs: runs.length,
    exports: (await entries(join(data, "exports"))).filter((entry) =>
      entry.name.endsWith(".zip"),
    ).length,
    archives: (await entries(join(data, "archives")))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort(),
  };
}

/**
 * Move or delete round data. Callers must stop instances and tests first and
 * reset in-memory stores afterwards; archives are never touched.
 */
export async function resetRound(
  data: string,
  archive: boolean,
): Promise<{ archivedTo?: string }> {
  const present: string[] = [];
  for (const name of ROUND_ENTRIES)
    if (await exists(join(data, name))) present.push(name);
  if (!present.length) return {};
  if (!archive) {
    try {
      for (const name of present)
        await rm(join(data, name), { recursive: true, force: true });
    } catch {
      throw new PublicError(
        "无法清空本轮数据，请检查记录目录权限 / Cannot clear this round; check directory permissions",
      );
    }
    return {};
  }
  const directory = join(data, "archives");
  const stamp = new Date().toISOString().replace(/[-:.]/g, "");
  let name = `round-${stamp}`;
  for (let index = 2; await exists(join(directory, name)); index++)
    name = `round-${stamp}-${index}`;
  const destination = join(directory, name);
  try {
    await mkdir(destination, { recursive: true, mode: 0o700 });
    await writeFile(
      join(destination, "manifest.json"),
      JSON.stringify(
        { createdAt: new Date().toISOString(), entries: present },
        null,
        2,
      ),
      { mode: 0o600 },
    );
    for (const entry of present)
      await rename(join(data, entry), join(destination, entry));
  } catch {
    throw new PublicError(
      "无法归档本轮数据，请检查记录目录权限和磁盘空间 / Cannot archive this round; check directory permissions and disk space",
    );
  }
  return { archivedTo: destination };
}
