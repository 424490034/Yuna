/**
 * grepRgSelectCore — ripgrep 命中 → 分组选样结果的纯核心（无 IO）。
 *
 * 契约：
 * - 文件窗口默认 20（超出按 `skip` 分页）；
 * - 多文件 scope 每文件命中上限 10，单文件 scope 50（防单文件挤占多样性）；
 * - 上下文行不计入每文件配额与命中计数，随所属命中一起保留；
 * - 多文件场景提供 round-robin 交错顺序（按文件轮转），保证跨文件命中多样性。
 * 命中按出现顺序归组，保证输出确定性。
 */

import type { RgSearchMatch } from '../../../../nodeServer/server/ideAsync/searchRgCore';

/** 首屏文件窗口（命中文件数上限） */
export const GREP_RG_FILE_WINDOW = 20;

/** 多文件 scope 每文件命中上限 */
export const GREP_RG_PER_FILE_MULTI = 10;

/** 单文件 scope 每文件命中上限 */
export const GREP_RG_PER_FILE_SINGLE = 50;

/** 单文件命中分组（count 为观测总数，matches 为截断后保留命中） */
export interface GrepFileGroup {
  /** 文件绝对路径 */
  path: string;
  /** 该文件观测到的命中总数（截断前） */
  count: number;
  /** 保留的命中（受每文件上限约束，保持行序） */
  matches: RgSearchMatch[];
}

/** 选样结果 */
export interface GrepSelection {
  /** 窗口内文件分组（按出现顺序） */
  files: GrepFileGroup[];
  /** 命中文件总数（不受窗口限制） */
  totalFiles: number;
  /** 是否发生截断（文件窗口或每文件上限） */
  truncated: boolean;
  /** 下一页 skip 值（= 当前窗口末尾） */
  nextSkip: number;
  /** round-robin 交错后的扁平命中序列（跨文件多样性） */
  interleavedMatches: RgSearchMatch[];
  /** 请求的 skip 已越过全部命中文件（越界翻页，非真无命中） */
  skipOverflow: boolean;
}

/** 选样入参 */
export interface GrepSelectInput {
  /** ripgrep 命中（含上下文行） */
  matches: readonly RgSearchMatch[];
  /** 是否多文件 scope（决定每文件上限口径） */
  isMultiScope: boolean;
  /** 跳过的文件数（分页） */
  skip?: number;
}

/**
 * 归组选样：按文件出现顺序分组、应用每文件上限、按文件窗口分页，并给出 round-robin 交错序列。
 * @param input 命中与 scope/分页参数
 */
export function selectGrepMatches(input: GrepSelectInput): GrepSelection {
  const skip = Math.max(0, Math.floor(input.skip ?? 0));
  const perFileCap = input.isMultiScope ? GREP_RG_PER_FILE_MULTI : GREP_RG_PER_FILE_SINGLE;
  const order: string[] = [];
  const groups = new Map<string, GrepFileGroup>();
  // info 已达每文件上限的文件：后续命中与上下文行一并丢弃
  const cappedFiles = new Set<string>();
  let perFileLimitReached = false;

  for (const match of input.matches) {
    const key = match.filePath;
    let group = groups.get(key);
    if (!group) {
      group = { path: key, count: 0, matches: [] };
      groups.set(key, group);
      order.push(key);
    }
    // info 上下文行不参与命中计数与配额，随命中保留
    if (match.isContext === true) {
      if (!cappedFiles.has(key)) {
        group.matches.push(match);
      }
      continue;
    }
    group.count += 1;
    if (group.count > perFileCap) {
      perFileLimitReached = true;
      cappedFiles.add(key);
      continue;
    }
    group.matches.push(match);
  }

  const totalFiles = order.length;
  const windowStart = skip;
  const windowEnd = skip + GREP_RG_FILE_WINDOW;
  const windowKeys = order.slice(windowStart, windowEnd);
  const files = windowKeys
    .map((key) => groups.get(key))
    .filter((group): group is GrepFileGroup => group !== undefined);

  // info round-robin 交错：逐轮从各文件取一条命中（上下文行不参与），保证跨文件多样性
  const interleavedMatches: RgSearchMatch[] = [];
  const groupsMatchOnly = files.map((group) => group.matches.filter((m) => m.isContext !== true));
  let added = groupsMatchOnly.some((matches) => matches.length > 0);
  for (let round = 0; added; round += 1) {
    added = false;
    for (const matches of groupsMatchOnly) {
      const next = matches[round];
      if (next) {
        interleavedMatches.push(next);
        added = true;
      }
    }
  }

  return {
    files,
    totalFiles,
    truncated: totalFiles > windowEnd || perFileLimitReached,
    nextSkip: skip + windowKeys.length,
    interleavedMatches,
    // info 越界翻页：请求 skip ≥ 命中文件总数 → 窗口为空且非真无命中
    skipOverflow: skip > 0 && skip >= totalFiles,
  };
}

