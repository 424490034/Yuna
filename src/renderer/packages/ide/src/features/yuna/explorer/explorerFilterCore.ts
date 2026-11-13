/**
 * explorerFilterCore — 资源管理器文件名过滤纯核心（无 React/DOM 依赖）：
 * 过滤模式（仅保留自身或后代命中的目录链）与高亮模式（全树保留 + 命中区间）双模式，
 * 目录后代命中计数（角标）、压缩行（compact folders）组合名命中兼容、结果上限截断。
 * 匹配语义与主流编辑器资源管理器过滤一致：大小写不敏感子串，区间落在原始名称坐标。
 */

import type { ExplorerRow } from './flattenRows';

/** 命中高亮区间（半开区间 [start, end)，坐标为行显示名原始字符位） */
export type ExplorerFilterRange = { start: number; end: number };

/** 过滤模式（filter=隐藏不匹配行；highlight=全树保留仅高亮） */
export type ExplorerFilterMode = 'filter' | 'highlight';

/** 过滤结果上限（超出截断并提示，防超大工作区卡顿） */
export const FILTER_RESULT_LIMIT = 512;

/** 过滤纯函数产出 */
export type ExplorerFilterResult = {
  /** 过滤后的可见行（空查询时为原数组引用） */
  rows: ExplorerRow[];
  /** 行 key → 命中区间（压缩行为组合显示名坐标；仅含命中行） */
  highlightByKey: Map<string, ExplorerFilterRange[]>;
  /** 目录行 key → 后代命中文件行数（文件行无计数） */
  countByKey: Map<string, number>;
  /** 是否发生结果截断 */
  truncated: boolean;
};

/** 过滤选项 */
export type ExplorerFilterOptions = {
  /** 过滤模式（缺省 filter） */
  mode?: ExplorerFilterMode;
  /** 匹配类型（缺省 contiguous=大小写不敏感子串；fuzzy=按序子序列） */
  matchType?: 'contiguous' | 'fuzzy';
};

/**
 * 模糊匹配区间：查询字符按序出现在名称中即命中，连续命中合并为一段。
 * @param name 名称
 * @param query 查询
 */
export function fuzzyMatchRanges(name: string, query: string): ExplorerFilterRange[] {
  if (!name || !query) {
    return [];
  }
  /** 小写坐标扫描 */
  const lower = name.toLowerCase();
  const needle = query.toLowerCase().replace(/\s+/g, '');
  if (!needle) {
    return [];
  }
  const ranges: ExplorerFilterRange[] = [];
  /** 当前连续命中段起点 */
  let runStart = -1;
  /** 名称扫描游标 */
  let cursor = 0;
  for (const ch of needle) {
    const found = lower.indexOf(ch, cursor);
    if (found < 0) {
      return [];
    }
    if (runStart < 0) {
      runStart = found;
    } else if (found !== cursor) {
      ranges.push({ start: runStart, end: cursor });
      runStart = found;
    }
    cursor = found + 1;
  }
  if (runStart >= 0) {
    ranges.push({ start: runStart, end: cursor });
  }
  return ranges;
}

/**
 * 行命中区间（按匹配类型分派；压缩行为组合显示名坐标）。
 * @param row 可见行
 * @param query 过滤查询（trim 后）
 * @param matchType 匹配类型
 */
export function rowMatchRanges(
  row: ExplorerRow,
  query: string,
  matchType: 'contiguous' | 'fuzzy' = 'contiguous',
): ExplorerFilterRange[] {
  if (row.isTruncationMarker) {
    return [];
  }
  const label = rowDisplayLabel(row);
  return matchType === 'fuzzy' ? fuzzyMatchRanges(label, query) : matchRangesInSegment(label, query);
}

/** 单段名称命中区间（大小写不敏感子串，全部不重叠命中） */
export function matchRangesInSegment(name: string, query: string): ExplorerFilterRange[] {
  if (!name || !query) {
    return [];
  }
  /** 小写坐标查找（查询长于名称必不命中） */
  const lower = name.toLowerCase();
  const needle = query.toLowerCase();
  if (needle.length > lower.length) {
    return [];
  }
  /** 顺序扫描全部不重叠命中 */
  const ranges: ExplorerFilterRange[] = [];
  let from = 0;
  while (from <= lower.length - needle.length) {
    const idx = lower.indexOf(needle, from);
    if (idx < 0) {
      break;
    }
    ranges.push({ start: idx, end: idx + needle.length });
    from = idx + needle.length;
  }
  return ranges;
}

/** 行显示名（压缩行为组合名 a/b/c，与渲染层 trailPrefix + tailName 拼接一致） */
export function rowDisplayLabel(row: ExplorerRow): string {
  if (row.trail.length > 1) {
    return `${row.trail.slice(0, -1).map((n) => n.name).join('/')}/${row.trail[row.trail.length - 1].name}`;
  }
  return row.node.name;
}

/**
 * 行是否命中（截断标记行永不命中；压缩行任一段命中即整行命中）。
 * 语义镜像供测试与外部核对：filterTreeRows 内部走 ranges 判定，不经此函数。
 */
export function isRowMatched(row: ExplorerRow, query: string): boolean {
  if (row.isTruncationMarker) {
    return false;
  }
  /** 小写比较（规整空查询视为不命中） */
  const q = query.trim().toLowerCase();
  if (!q) {
    return false;
  }
  return row.trail.some((n) => n.name.toLowerCase().includes(q));
}

/** 祖先 rel 判定（parentRel='' 为根，匹配同根一切非空 rel） */
function isAncestorRel(parentRel: string, childRel: string): boolean {
  if (!parentRel) {
    return childRel !== '';
  }
  return childRel.startsWith(`${parentRel}/`);
}

/**
 * 过滤可见行：query 为空原样返回；过滤模式保留「自身命中或后代命中」的行，
 * 高亮模式全树保留；目录角标统计后代命中文件行数；命中行超上限截断（过滤模式）。
 * @param rows 可见行（flattenRows 产出，父先子后有序）
 * @param query 过滤查询（空/空白视为未过滤）
 * @param opts 模式选项
 */
export function filterTreeRows(rows: ExplorerRow[], query: string, opts?: ExplorerFilterOptions): ExplorerFilterResult {
  /** 规整查询（trim 后用于命中判定） */
  const q = query.trim();
  if (!q) {
    return { rows, highlightByKey: new Map(), countByKey: new Map(), truncated: false };
  }
  /** 高亮模式跳过行剔除与截断 */
  const highlightOnly = opts?.mode === 'highlight';
  /** 匹配类型（缺省子串） */
  const matchType = opts?.matchType ?? 'contiguous';
  /** 行 key → 命中区间（组合显示名坐标） */
  const highlightByKey = new Map<string, ExplorerFilterRange[]>();
  /** 目录行 key → 后代命中文件行数 */
  const countByKey = new Map<string, number>();
  /** 行索引 → 最近可渲染祖先行索引（-1 = 无；截断标记行挂其目录行） */
  const parentIdx = new Array<number>(rows.length).fill(-1);
  /** DFS 祖先栈（行索引） */
  const stack: number[] = [];
  /** 行 key → 行索引（截断标记行父定位用） */
  const keyIndex = new Map<string, number>();

  // 正向遍历：建父索引（flatten 顺序为 DFS，栈顶即最近祖先；非祖先出栈）
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.isTruncationMarker) {
      // 标记行父 = 其目录行（key 去除 :truncated 后缀）
      parentIdx[i] = keyIndex.get(row.key.replace(/:truncated$/, '')) ?? -1;
      continue;
    }
    while (stack.length > 0) {
      const top = rows[stack[stack.length - 1]];
      if (top.node.rootKey === row.node.rootKey && isAncestorRel(top.node.rel, row.node.rel)) {
        break;
      }
      stack.pop();
    }
    parentIdx[i] = stack.length > 0 ? stack[stack.length - 1] : -1;
    stack.push(i);
    keyIndex.set(row.key, i);
  }

  /** 行自身是否命中 */
  const selfHit = new Array<boolean>(rows.length).fill(false);
  /** 目录行子树内命中文件行数（文件行恒 0；回填顺序自后向前累积） */
  const matchCount = new Array<number>(rows.length).fill(0);
  /** 行是否保留（过滤模式） */
  const kept = new Array<boolean>(rows.length).fill(false);

  // 后向遍历：子行先结算，父行归并子行贡献
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    if (row.isTruncationMarker) {
      // 标记行 kept 在后向遍历后统一回填（此刻其目录行可能尚未结算）
      continue;
    }
    const ranges = rowMatchRanges(row, q, matchType);
    selfHit[i] = ranges.length > 0;
    if (selfHit[i]) {
      highlightByKey.set(row.key, ranges);
    }
    if (row.node.kind === 'dir') {
      // 目录：归并直接子行的命中贡献（文件行自身命中计 1；目录行传递子树计数）
      kept[i] = selfHit[i] || matchCount[i] > 0;
      if (matchCount[i] > 0) {
        countByKey.set(row.key, matchCount[i]);
      }
    } else {
      kept[i] = selfHit[i];
    }
    /** 向父行传递的命中贡献（文件行=自身命中；目录行=子树命中文件数） */
    const contribution = row.node.kind === 'file' ? (selfHit[i] ? 1 : 0) : matchCount[i];
    if (contribution > 0 && parentIdx[i] >= 0) {
      matchCount[parentIdx[i]] += contribution;
    }
  }

  // 截断标记行统一回填：kept 决定于其目录行（后向遍历已结算完毕）
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].isTruncationMarker) {
      kept[i] = parentIdx[i] >= 0 ? kept[parentIdx[i]] : false;
    }
  }

  // 过滤模式按 kept 集合裁剪（保留原顺序）
  const filtered = highlightOnly ? rows : rows.filter((_, i) => kept[i]);
  /** 截断判定与上限裁剪（仅过滤模式） */
  let truncated = false;
  let outRows = filtered;
  if (!highlightOnly && filtered.length > FILTER_RESULT_LIMIT) {
    outRows = filtered.slice(0, FILTER_RESULT_LIMIT);
    truncated = true;
  }
  return { rows: outRows, highlightByKey, countByKey, truncated };
}

/**
 * 统计目录 key 的后代命中行数（独立查询入口，供外部按需计数；
 * filterTreeRows 内部走归并计数不经此函数，保留为公开工具供测试与未来消费方）。
 * @param rows 可见行
 * @param dirKey 目录行 key（rootKey:rel）
 * @param isMatch 命中判定回调
 */
export function countMatchesInChildren(
  rows: ExplorerRow[],
  dirKey: string,
  isMatch: (row: ExplorerRow) => boolean,
): number {
  /** 目标目录行索引（不存在返回 0） */
  const dirIdx = rows.findIndex((r) => r.key === dirKey && !r.isTruncationMarker);
  if (dirIdx < 0 || rows[dirIdx].node.kind !== 'dir') {
    return 0;
  }
  /** 目录 rel（根为 '' 时匹配同根一切非空 rel） */
  const rel = rows[dirIdx].node.rel;
  /** 后代命中计数 */
  let count = 0;
  for (let i = dirIdx + 1; i < rows.length; i++) {
    const child = rows[i];
    if (child.isTruncationMarker) {
      continue;
    }
    // flatten 保证子树行连续：跨根或 rel 前缀不匹配即离开子树，终止扫描
    if (child.node.rootKey !== rows[dirIdx].node.rootKey || !isAncestorRel(rel, child.node.rel)) {
      break;
    }
    if (isMatch(child)) {
      count++;
    }
  }
  return count;
}
