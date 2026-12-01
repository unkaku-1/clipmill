import { openDB } from "idb";
import { db, type ClipMillDB } from "@/db";

const LEGACY_DB_NAME = "clipmill";

async function openLegacy() {
  return openDB<ClipMillDB>(LEGACY_DB_NAME, 1);
}

export async function legacyProjectCount(): Promise<number> {
  if (typeof indexedDB === "undefined") return 0;
  const databases = (indexedDB as IDBFactory & { databases?: () => Promise<{ name?: string }[]> }).databases;
  if (!databases) return 0;
  try {
    const current = await db();
    const imported = await current.get("kv", "legacyImportedAt");
    if (imported) return 0;
    const list = await indexedDB.databases();
    if (!list.some((entry) => entry.name === LEGACY_DB_NAME)) return 0;
    const legacy = await openLegacy();
    try {
      return (await legacy.getAll("summaries")).length;
    } finally {
      legacy.close();
    }
  } catch {
    return 0;
  }
}

export interface LegacyImportResult {
  projects: number;
  presets: number;
  assets: number;
}

/**
 * Copy the pre-login browser database into the current account's database.
 * The legacy database is left untouched, so the operation can be repeated or
 * abandoned without data loss.
 */
export async function importLegacyData(): Promise<LegacyImportResult> {
  const current = await db();
  const legacy = await openLegacy();
  try {
    const [projects, summaries, assets, presets, blobKeys] = await Promise.all([
      legacy.getAll("projects"),
      legacy.getAll("summaries"),
      legacy.getAll("assets"),
      legacy.getAll("presets"),
      legacy.getAllKeys("blobs"),
    ]);
    const blobs = await Promise.all(blobKeys.map((key) => legacy.get("blobs", key)));

    const tx = current.transaction(["projects", "summaries", "assets", "blobs", "presets", "kv"], "readwrite");
    for (const project of projects) void tx.objectStore("projects").put(project);
    for (const summary of summaries) void tx.objectStore("summaries").put(summary);
    for (const asset of assets) void tx.objectStore("assets").put(asset);
    for (const preset of presets) void tx.objectStore("presets").put(preset);
    for (let i = 0; i < blobKeys.length; i++) {
      const blob = blobs[i];
      if (blob) void tx.objectStore("blobs").put(blob, blobKeys[i]);
    }
    void tx.objectStore("kv").put(Date.now(), "legacyImportedAt");
    await tx.done;
    return { projects: projects.length, presets: presets.length, assets: assets.length };
  } finally {
    legacy.close();
  }
}