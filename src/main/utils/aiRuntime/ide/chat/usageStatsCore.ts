/**
 * usageStatsCore — 用量统计纯核心（洋葱圈 Core 层）
 * 职责：本地日期键推导、行级变更统计（agent 写文件 add/del）、按日桶累加。
 * IO（electron-store 读写）由 Service 层完成。
 */

/** 单日 agent 行变更桶（与渲染层 UsageStatsAgentDay 契约一致） */
export type AgentLineDayBucket = {
  /** 新增行数 */
  add: number;
  /** 删除行数 */
  del: number;
};

/** 按日桶集合（键为本地日期 YYYY-MM-DD） */
export type AgentLineByDay = Record<string, AgentLineDayBucket>;

/** 本地日期键（与渲染层 parseDayKeyLocal 正则 ^\d{4}-\d{2}-\d{2}$ 一致） */
export function localDateKey(atMs: number): string {
  const d = new Date(atMs);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** 行级变更统计结果 */
export type LineDelta = { add: number; del: number };

/** 按行计数（空串视为 0 行，代表文件不存在/新建） */
function countLines(text: string): Map<string, number> {
  const count = new Map<string, number>();
  if (text === '') {
    return count;
  }
  for (const line of text.split(/\r?\n/)) {
    count.set(line, (count.get(line) ?? 0) + 1);
  }
  return count;
}

/**
 * 内容前后行级变更统计（按行多重集合差：before 独有计 del，after 独有计 add）
 * 非 git 精确 LCS，但对 agent 写文件的典型重写/追加/删除场景统计无偏。
 */
export function computeLineDelta(before: string, after: string): LineDelta {
  const beforeCount = countLines(before);
  const afterCount = countLines(after);
  let del = 0;
  for (const [line, n] of beforeCount) {
    const m = afterCount.get(line) ?? 0;
    if (n > m) {
      del += n - m;
    }
  }
  let add = 0;
  for (const [line, n] of afterCount) {
    const m = beforeCount.get(line) ?? 0;
    if (n > m) {
      add += n - m;
    }
  }
  return { add, del };
}

/**
 * 从 unified diff 文本统计行变更（+ 开头计 add，- 开头计 del；+++ / --- 头与 diff 头忽略）
 */
export function countUnifiedDiffLines(chunk: string): LineDelta {
  let add = 0;
  let del = 0;
  for (const raw of chunk.split(/\r?\n/)) {
    if (raw.startsWith('+++') || raw.startsWith('---')) {
      continue;
    }
    if (raw.startsWith('+')) {
      add += 1;
    } else if (raw.startsWith('-')) {
      del += 1;
    }
  }
  return { add, del };
}

/** 按日桶累加（纯函数：返回新对象，不改入参） */
export function applyAgentLineDelta(
  byDay: AgentLineByDay,
  atMs: number,
  delta: LineDelta,
): AgentLineByDay {
  if (delta.add <= 0 && delta.del <= 0) {
    return byDay;
  }
  const key = localDateKey(atMs);
  const prev = byDay[key] ?? { add: 0, del: 0 };
  return {
    ...byDay,
    [key]: { add: prev.add + delta.add, del: prev.del + delta.del },
  };
}
