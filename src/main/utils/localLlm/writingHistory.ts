/**
 * 写作历史快照：`.rulz/history/manuscript/<sceneId>.md/<stamp>.md`，按时间稀疏保留。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import type { WritingHistoryItem } from '../../../shared/localLlm/writing';

// 最多保留的快照数
const MAX_SNAPSHOTS = 200;
// 时间单位
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// 紧凑时间戳（UTC）
export function stampOf(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\..*$/, '');
}

// 时间戳对应的时间；无效时返回 null
export function stampTime(stamp: string): number | null {
  const m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)/.exec(stamp);
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
}

// 按时间排序（带冲突后缀）
export function compareStamps(a: string, b: string): number {
  const ta = stampTime(a) ?? -1;
  const tb = stampTime(b) ?? -1;
  if (ta !== tb) return ta - tb;
  const sa = Number(/-(\d+)$/.exec(a)?.[1] ?? 0);
  const sb = Number(/-(\d+)$/.exec(b)?.[1] ?? 0);
  return sa !== sb ? sa - sb : a < b ? -1 : a > b ? 1 : 0;
}

// 稀疏保留时间戳：1 小时内全留，1 天内每 10 分钟，7 天内每小时，之后每天；最多 200 条
export function thinSnapshots(stamps: string[], now: Date): string[] {
  const sorted = [...stamps].sort(compareStamps);
  const keep = new Set<string>();
  const slots = new Map<string, string>();
  for (const stamp of sorted) {
    const t = stampTime(stamp);
    if (t === null) {
      keep.add(stamp);
      continue;
    }
    const age = now.getTime() - t;
    if (age <= HOUR) {
      keep.add(stamp);
      continue;
    }
    const [tier, size] = age <= DAY ? ['10m', 10 * MIN] : age <= 7 * DAY ? ['1h', HOUR] : ['1d', DAY];
    slots.set(`${tier}:${Math.floor(t / size)}`, stamp);
  }
  for (const stamp of slots.values()) keep.add(stamp);
  let kept = sorted.filter((stamp) => keep.has(stamp));
  if (kept.length > MAX_SNAPSHOTS) kept = kept.slice(kept.length - MAX_SNAPSHOTS);
  return kept;
}

// 场景快照目录（项目内相对路径）
function historyRelDir(sceneId: string): string {
  return `.rulz/history/manuscript/${sceneId}.md`;
}

// 列出某场景的历史快照（新的在前）
export async function listSnapshots(
  projectDir: string,
  sceneId: string,
): Promise<WritingHistoryItem[]> {
  const relDir = historyRelDir(sceneId);
  const dir = path.join(projectDir, relDir);
  const names = await fs.readdir(dir).catch(() => [] as string[]);
  const items: WritingHistoryItem[] = [];
  for (const name of names) {
    if (!name.endsWith('.md')) continue;
    const stamp = name.slice(0, -3);
    if (stampTime(stamp) === null) continue;
    const stat = await fs.stat(path.join(dir, name)).catch(() => null);
    if (!stat) continue;
    items.push({
      stamp,
      snapshot: `${relDir}/${name}`,
      bytes: stat.size,
    });
  }
  return items.sort((a, b) => compareStamps(b.stamp, a.stamp));
}

// 读取快照文本
export async function readSnapshot(projectDir: string, snapshotRel: string): Promise<string> {
  return fs.readFile(path.join(projectDir, snapshotRel), 'utf8');
}

// 保存一份历史快照；与最新快照相同则跳过
export async function takeSnapshot(
  projectDir: string,
  sceneId: string,
  text: string,
  now = new Date(),
): Promise<string | null> {
  if (!text) return null;
  const relDir = historyRelDir(sceneId);
  const dir = path.join(projectDir, relDir);
  await fs.mkdir(dir, { recursive: true });
  const existing = (await fs.readdir(dir).catch(() => [] as string[])).filter((name) =>
    name.endsWith('.md'),
  );
  const newest = [...existing].sort((a, b) => compareStamps(a.slice(0, -3), b.slice(0, -3))).pop();
  if (newest) {
    const prev = await fs.readFile(path.join(dir, newest), 'utf8').catch(() => null);
    if (prev === text) return null;
  }
  const base = stampOf(now);
  let stamp = base;
  const taken = new Set(existing.map((name) => name.toLowerCase()));
  for (let n = 2; taken.has(`${stamp}.md`.toLowerCase()); n += 1) stamp = `${base}-${n}`;
  await fs.writeFile(path.join(dir, `${stamp}.md`), text, 'utf8');
  // 稀疏化：删除不再保留的快照
  const kept = new Set(thinSnapshots(existing.concat(`${stamp}.md`).map((name) => name.slice(0, -3)), now));
  for (const name of existing) {
    if (!kept.has(name.slice(0, -3))) {
      await fs.rm(path.join(dir, name), { force: true }).catch(() => undefined);
    }
  }
  return stamp;
}
