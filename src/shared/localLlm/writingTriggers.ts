/**
 * 设定条目关键词匹配（无向量）：按 always / POV / 在场 / sticky / 关键词，再从命中条目正文带出一层。
 */
import type { WritingBibleEntry, WritingScene } from './writing';

// 命中的设定条目
export interface TriggerCandidate {
  entry: WritingBibleEntry;
  reason: string;
  fixed: boolean;
  priority: number;
}

// 正则缓存
const regexCache = new Map<string, RegExp | null>();

// 整词、大小写不敏感、Unicode 感知的短语正则
function phraseRegex(phrase: string): RegExp | null {
  const cached = regexCache.get(phrase);
  if (cached !== undefined) return cached;
  const words = phrase.trim().split(/\s+/).filter(Boolean);
  let regex: RegExp | null = null;
  if (words.length > 0) {
    const body = words
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('\\s+');
    regex = new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, 'iu');
  }
  if (regexCache.size > 500) regexCache.clear();
  regexCache.set(phrase, regex);
  return regex;
}

// 文本是否提到某个短语
function mentions(text: string, phrase: string): boolean {
  const regex = phraseRegex(phrase);
  return regex !== null && regex.test(text);
}

// 条目的固定原因
function fixedReason(entry: WritingBibleEntry, scene: WritingScene | null): string {
  if (entry.always) return 'always';
  if (!scene) return '';
  if (scene.pov === entry.id) return 'pov';
  if ((scene.present ?? []).includes(entry.id)) return 'present';
  return '';
}

// 排序：固定在前，priority 降序，名字升序
function byOrder(a: TriggerCandidate, b: TriggerCandidate): number {
  if (a.fixed !== b.fixed) return a.fixed ? -1 : 1;
  if (a.priority !== b.priority) return b.priority - a.priority;
  return a.entry.name.localeCompare(b.entry.name, 'en') || a.entry.id.localeCompare(b.entry.id, 'en');
}

// 匹配与场景相关的设定条目
export function matchEntries(
  entries: WritingBibleEntry[],
  scanText: string,
  scene: WritingScene | null,
): TriggerCandidate[] {
  const found = new Map<string, TriggerCandidate>();

  for (const entry of entries) {
    if (found.has(entry.id)) continue;
    const reason = fixedReason(entry, scene);
    if (reason) {
      found.set(entry.id, { entry, reason, fixed: true, priority: entry.priority });
      continue;
    }
    if ((scene?.sticky ?? []).includes(entry.id)) {
      found.set(entry.id, { entry, reason: 'sticky', fixed: false, priority: entry.priority });
      continue;
    }
    const word = [entry.name, ...entry.aliases, ...entry.triggers].find((value) =>
      mentions(scanText, value),
    );
    if (word !== undefined) {
      found.set(entry.id, {
        entry,
        reason: `trigger: ${word.trim()}`,
        fixed: false,
        priority: entry.priority,
      });
    }
  }

  // 深度 1：命中条目的正文里出现名字 / 别名，带出更多条目（半优先级）
  const sources = [...found.values()].filter((candidate) => !candidate.fixed);
  for (const source of sources) {
    for (const entry of entries) {
      if (found.has(entry.id)) continue;
      if (![entry.name, ...entry.aliases].some((value) => mentions(source.entry.body, value))) {
        continue;
      }
      found.set(entry.id, {
        entry,
        reason: `via: ${source.entry.name}`,
        fixed: false,
        priority: Math.floor(entry.priority / 2),
      });
    }
  }

  return [...found.values()].sort(byOrder);
}
