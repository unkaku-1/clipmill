import { current, type Draft } from "immer";
import type { AssetMeta, Clip, Group, ID, Project, TextItem } from "@/types/project";
import { flushSave, useEditor, findClip } from "@/store/editor";
import { transport } from "@/engine/transport";
import { createClip, createGroup, createTextItem } from "@/lib/defaults";
import { GROUP_COLORS } from "@/engine/catalog";
import { uid, clamp, clipSpeed } from "@/lib/util";
import { toast } from "@/components/ui/feedback";
import { computeLayout } from "@/engine/timeline";

const st = () => useEditor.getState();

export function addAssetsToGroup(assetIds: ID[], groupId?: ID | null, index?: number) {
  const { assets } = st();
  st().update((d) => {
    const wanted = groupId ?? st().activeGroupId;
    let group = d.groups.find((g) => g.id === wanted) ?? d.groups[d.groups.length - 1];
    if (!group) {
      const g = createGroup("第一组", d.groups.length);
      d.groups.push(g);
      group = d.groups[d.groups.length - 1];
    }
    // Insert at the requested slot (dropping onto a timeline row) or append.
    let at = index == null ? Number.POSITIVE_INFINITY : Math.max(0, index);
    for (const id of assetIds) {
      const a = assets[id];
      if (!a || a.kind === "audio") continue;
      const clip = createClip(a, d.style as Project["style"]);
      const pos = Number.isFinite(at) ? Math.min(group.clips.length, at) : group.clips.length;
      group.clips.splice(pos, 0, clip);
      if (Number.isFinite(at)) at = pos + 1;
    }
  });
}

/** Remove assets from the project library and from every group, then clean unreferenced blobs. */
export function removeLibraryAssets(ids: ID[]) {
  const set = new Set(ids);
  const { project } = st();
  if (!project) return;
  const inUse = project.groups.some((g) => g.clips.some((c) => set.has(c.assetId)));
  st().update((d) => {
    d.library = d.library.filter((id) => !set.has(id));
    for (const g of d.groups) g.clips = g.clips.filter((c) => !set.has(c.assetId));
    d.audio = d.audio.filter((a) => !set.has(a.assetId));
  });
  if (inUse) toast("已从素材库和时间线移除", "info");
  // Persist first: collectGarbage only sees saved projects, and an unsaved import
  // would otherwise look unreferenced and be deleted.
  void flushSave()
    .then(() => import("@/db"))
    .then((m) => m.collectGarbage())
    .catch(() => undefined);
}

export function addGroup(name?: string) {
  const count = st().project?.groups.length ?? 0;
  let id = "";
  st().update((d) => {
    const g = createGroup(name ?? `${count + 1}月`, count);
    g.color = GROUP_COLORS[count % GROUP_COLORS.length];
    d.groups.push(g);
    id = g.id;
  });
  st().setActiveGroup(id);
  return id;
}

export function deleteGroup(groupId: ID) {
  st().update((d) => {
    d.groups = d.groups.filter((g) => g.id !== groupId);
  });
  const p = st().project;
  if (st().activeGroupId === groupId) st().setActiveGroup(p?.groups[0]?.id ?? null);
}

export function moveGroup(groupId: ID, toIndex: number) {
  st().update((d) => {
    const i = d.groups.findIndex((g) => g.id === groupId);
    if (i < 0) return;
    const [g] = d.groups.splice(i, 1);
    d.groups.splice(clamp(toIndex, 0, d.groups.length), 0, g);
  });
}

export function removeClips(ids: ID[]) {
  const set = new Set(ids);
  st().update((d) => {
    for (const g of d.groups) g.clips = g.clips.filter((c) => !set.has(c.id));
  });
  st().select(null);
}

/** Move a clip to another group at a specific index. */
export function moveClip(clipId: ID, toGroupId: ID, toIndex: number) {
  st().update((d) => {
    let clip: Clip | null = null;
    for (const g of d.groups) {
      const i = g.clips.findIndex((c) => c.id === clipId);
      if (i >= 0) {
        clip = g.clips.splice(i, 1)[0];
        break;
      }
    }
    const target = d.groups.find((g) => g.id === toGroupId);
    if (!clip || !target) return;
    target.clips.splice(clamp(toIndex, 0, target.clips.length), 0, clip);
  }, { history: false });
}

export function splitClipAt(clipId: ID, t: number) {
  const p = st().project;
  if (!p) return;
  const found = findClip(p, clipId);
  if (!found) return;
  const { group, clip, index } = found;
  // Work out where t falls inside this clip using the computed layout.
  const layout = st().project ? computeDurationMap() : null;
  if (!layout) return;
  const seg = layout.get(clipId);
  if (!seg) return;
  const local = t - seg.start;
  if (local < 0.2 || clip.duration - local < 0.2) {
    toast("播放头要落在素材中间才能拆分", "info");
    return;
  }
  st().update((d) => {
    const g = d.groups.find((x) => x.id === group.id);
    if (!g) return;
    const c = g.clips[index];
    const right = structuredClone(current(c));
    const speed = clipSpeed(c);
    right.id = uid("c");
    right.duration = c.duration - local;
    right.trimIn = c.trimIn + local * speed;
    right.transition = { type: "cut", duration: 0 };
    c.duration = local;
    g.clips.splice(index + 1, 0, right);
  });
}

/** Split whichever clip sits under the playhead (or the selected one). */
export function cutAtPlayhead() {
  const p = st().project;
  if (!p) return;
  const layout = computeLayout(p, st().assets);
  const t = transport.time;
  const sel = st().selection;
  const selected = sel?.kind === "clip" ? layout.byKey.get(sel.id) ?? null : null;
  const under = layout.clips.find((s) => t > s.start + 0.05 && t < s.end - 0.05) ?? null;
  const target = under ?? (selected && t > selected.start + 0.05 && t < selected.end - 0.05 ? selected : null);
  if (!target) {
    toast("把播放头移到素材中间再剪切", "info");
    return;
  }
  splitClipAt(target.key, t);
}

/** Drop the part of a clip before/after the playhead (a one-sided cut). */
export function deleteClipSide(clipId: ID, side: "left" | "right") {
  const p = st().project;
  if (!p) return;
  const layout = computeLayout(p, st().assets);
  const seg = layout.byKey.get(clipId);
  if (!seg) return;
  const t = transport.time;
  const local = t - seg.start;
  if (local < 0.2 || seg.end - t < 0.2) {
    toast("播放头要落在素材中间才能剪切", "info");
    return;
  }
  st().update((d) => {
    for (const g of d.groups) {
      const c = g.clips.find((x) => x.id === clipId);
      if (!c) continue;
      if (side === "left") {
        // Keep the right-hand part: move the source in-point with the cut.
        c.trimIn = Math.max(0, c.trimIn + local * clipSpeed(c));
        c.duration = Math.max(0.2, c.duration - local);
      } else {
        c.duration = Math.max(0.2, local);
      }
      break;
    }
  });
  useEditor.getState().select({ kind: "clip", id: clipId });
}

/**
 * Put a video clip back to the full source: in-point 0 and the whole asset at
 * the clip's current speed. Images are ignored (they have no source length).
 */
export function restoreClipLength(clipId: ID) {
  const { project, assets } = st();
  if (!project) return;
  const found = findClip(project, clipId);
  if (!found) return;
  const asset = assets[found.clip.assetId];
  if (!asset || asset.kind !== "video") return;
  const source = Number(asset.duration);
  if (!Number.isFinite(source) || source <= 0) {
    toast("读取不到原片时长，无法恢复", "error");
    return;
  }
  st().update((d) => {
    for (const g of d.groups) {
      const c = g.clips.find((x) => x.id === clipId);
      if (!c) continue;
      c.trimIn = 0;
      c.duration = Math.max(0.3, source / clipSpeed(c));
      break;
    }
  });
}

function computeDurationMap() {
  const { project, assets } = st();
  if (!project) return null;
  const layout = computeLayout(project, assets);
  return new Map(layout.clips.map((s) => [s.key, s]));
}

export function addTextItem(text = "新标题") {
  const { project } = st();
  if (!project) return;
  const t = transport.time;
  let id = "";
  st().update((d) => {
    const item = createTextItem(Math.round(t * 60) / 60, d.style as Project["style"], text);
    d.texts.push(item);
    id = item.id;
  });
  st().select({ kind: "text", id });
}

export function addMonthTitle() {
  addTextItem("11月");
}

export function duplicateText(id: ID) {
  st().update((d) => {
    const i = d.texts.findIndex((t) => t.id === id);
    if (i < 0) return;
    const copy: TextItem = structuredClone(current(d.texts[i]));
    copy.id = uid("t");
    copy.start += 0.5;
    d.texts.splice(i + 1, 0, copy);
  });
}

export function moveClipBy(clipId: ID, delta: number) {
  st().update((d) => {
    for (const g of d.groups) {
      const i = g.clips.findIndex((c) => c.id === clipId);
      if (i < 0) continue;
      const j = clamp(i + delta, 0, g.clips.length - 1);
      if (i === j) return;
      const [c] = g.clips.splice(i, 1);
      g.clips.splice(j, 0, c);
      return;
    }
  });
}

export function removeSelected() {
  const sel = st().selection;
  if (!sel) return;
  const { project } = st();
  if (!project) return;
  switch (sel.kind) {
    case "clip":
      removeClips([sel.id]);
      break;
    case "text":
      st().update((d) => {
        d.texts = d.texts.filter((t) => t.id !== sel.id);
      });
      st().select(null);
      break;
    case "group": {
      const g = project.groups.find((x) => x.id === sel.id);
      if (g && confirm(`删除分组「${g.name}」及其中 ${g.clips.length} 个素材？`)) deleteGroup(sel.id);
      break;
    }
    case "cue-top":
    case "cue-bottom":
      st().update((d) => {
        const arr = sel.kind === "cue-top" ? d.subtitles.top : d.subtitles.bottom;
        const i = arr.findIndex((c) => c.id === sel.id);
        if (i >= 0) arr.splice(i, 1);
      });
      st().select(null);
      break;
    case "audio":
      st().update((d) => {
        d.audio = d.audio.filter((a) => a.id !== sel.id);
      });
      st().select(null);
      break;
    case "caption":
    case "logo":
    case "intro":
    case "outro":
    case "title":
    case "sub-top":
    case "sub-bottom":
      st().select(null);
      break;
  }
}

/** Insert the current library assets into a group in one go. */
export function fillGroup(group: Group, assets: AssetMeta[], project: Project) {
  st().update((d) => {
    const g = d.groups.find((x) => x.id === group.id);
    if (!g) return;
    for (const a of assets) g.clips.push(createClip(a, project.style));
  });
}

export function updateGroup(d: Draft<Project>, id: ID, fn: (g: Draft<Group>) => void) {
  const g = d.groups.find((x) => x.id === id);
  if (g) fn(g);
}
