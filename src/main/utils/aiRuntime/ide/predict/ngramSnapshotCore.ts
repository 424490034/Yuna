/**
 * 本地 N-gram 快照核心：JSON 原子写入、结构校验、损坏回退与模型恢复。
 */

import fs from 'node:fs';

import { writeFileAtomicallySync } from '../../core/atomicFile';
import { enforceModelBounds } from './ngramBoundsCore';
import { bumpNested, flattenNested } from './ngramCounterCore';
import {
  NGRAM_SNAPSHOT_VERSION,
  type NgramBounds,
  type NgramLoadStatus,
  type NgramModel,
  type NgramSnapshot,
} from './ngramPredictTypes';

/** 快照加载结果 */
export interface NgramSnapshotLoadResult {
  /** 加载状态 */
  status: NgramLoadStatus;
  /** 合法快照（缺失、损坏或不支持时为 null） */
  snapshot: NgramSnapshot | null;
}

/**
 * 判断值是否为有限数字。
 * @param value 原始值
 * @returns 是否为有限数字
 */
function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * 校验并解析扁平条目数组。
 * @param raw 原始值
 * @returns 合法条目数组（非法时为 null）
 */
function parseEntries(raw: unknown): [string, string, number][] | null {
  if (!Array.isArray(raw)) {
    return null;
  }
  /** 解析结果 */
  const entries: [string, string, number][] = [];
  for (const item of raw) {
    if (!Array.isArray(item) || item.length !== 3) {
      return null;
    }
    const [context, word, count] = item as unknown[];
    if (typeof context !== 'string' || typeof word !== 'string' || !isFiniteNumber(count) || count <= 0) {
      return null;
    }
    entries.push([context, word, count]);
  }
  return entries;
}

/**
 * 校验原始快照结构。
 * @param raw 原始值
 * @returns 合法快照（非法时为 null）
 */
export function parseSnapshot(raw: unknown): NgramSnapshot | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  /** 原始对象 */
  const value = raw as Record<string, unknown>;
  if (!isFiniteNumber(value.version) || !isFiniteNumber(value.totalWords)) {
    return null;
  }
  if (typeof value.unigrams !== 'object' || value.unigrams === null || Array.isArray(value.unigrams)) {
    return null;
  }
  /** 一元词频 */
  const unigrams: Record<string, number> = {};
  for (const [word, count] of Object.entries(value.unigrams as Record<string, unknown>)) {
    if (!isFiniteNumber(count) || count <= 0) {
      return null;
    }
    unigrams[word] = count;
  }
  /** 二元条目 */
  const bigrams = parseEntries(value.bigrams);
  /** 三元条目 */
  const trigrams = parseEntries(value.trigrams);
  if (!bigrams || !trigrams || !Array.isArray(value.history)) {
    return null;
  }
  /** 历史词 */
  const history: string[] = [];
  for (const item of value.history) {
    if (typeof item !== 'string') {
      return null;
    }
    history.push(item);
  }
  return { version: value.version, totalWords: value.totalWords, unigrams, bigrams, trigrams, history };
}

/**
 * 从磁盘加载快照，异常与损坏一律回退为空结果。
 * @param storePath 快照路径
 * @returns 加载结果
 */
export function loadSnapshot(storePath: string): NgramSnapshotLoadResult {
  if (!fs.existsSync(storePath) || !fs.statSync(storePath).isFile()) {
    return { status: 'missing', snapshot: null };
  }
  try {
    /** 去 BOM 的原始文本 */
    const text = fs.readFileSync(storePath, 'utf8').replace(/^\uFEFF/, '');
    /** 解析后的快照 */
    const snapshot = parseSnapshot(JSON.parse(text));
    if (!snapshot) {
      return { status: 'corrupt', snapshot: null };
    }
    if (snapshot.version !== NGRAM_SNAPSHOT_VERSION) {
      return { status: 'unsupported', snapshot: null };
    }
    return { status: 'loaded', snapshot };
  } catch {
    // info 解析异常按损坏处理
    return { status: 'corrupt', snapshot: null };
  }
}

/**
 * 将快照应用到模型并裁剪边界。
 * @param model 模型
 * @param snapshot 快照
 * @param bounds 生效边界
 */
export function applySnapshotToModel(model: NgramModel, snapshot: NgramSnapshot, bounds: NgramBounds): void {
  model.unigrams.clear();
  model.bigrams.clear();
  model.trigrams.clear();
  model.totalWords = Math.max(0, Math.floor(snapshot.totalWords));
  for (const [word, count] of Object.entries(snapshot.unigrams)) {
    model.unigrams.set(word, count);
  }
  for (const [context, word, count] of snapshot.bigrams) {
    bumpNested({ nested: model.bigrams, context, word, delta: count });
  }
  for (const [context, word, count] of snapshot.trigrams) {
    bumpNested({ nested: model.trigrams, context, word, delta: count });
  }
  model.history = snapshot.history.slice(-bounds.maxHistoryWords);
  enforceModelBounds(model, bounds);
}

/**
 * 原子写入模型快照。
 * @param storePath 快照路径
 * @param model 模型
 */
export function writeSnapshot(storePath: string, model: NgramModel): void {
  /** 持久化快照 */
  const snapshot: NgramSnapshot = {
    version: NGRAM_SNAPSHOT_VERSION,
    totalWords: model.totalWords,
    unigrams: Object.fromEntries(model.unigrams),
    bigrams: flattenNested(model.bigrams),
    trigrams: flattenNested(model.trigrams),
    history: [...model.history],
  };
  writeFileAtomicallySync(storePath, `${JSON.stringify(snapshot)}\n`);
}
