/**
 * recallStatsCore — 记忆召回使用统计纯核心（自进化反馈回路）。
 *
 * 参考 skillSelfImproveCore 的自进化设计：记忆条目被召回选中即记录使用次数与最近使用时间，
 * 使用统计反哺召回打分（被使用的记忆「续命」加权），使启发式排序随使用越来越准；
 * 叠加置信门控——topK 名次出现分数断层且条目均有使用背书时跳过 LLM 精选，
 * LLM 请求从「每会话必发」收敛为「仅新记忆域/新条目/分数胶着时校准」。
 *
 * 存储形态：记忆域内点前缀侧车文件（.recall-stats.json；memdir 扫描只收 .md，不会被当条目）。
 */

/** 单文件使用统计 */
export interface RecallUseStat {
  /** 召回选中次数 */
  uses: number;
  /** 最近一次选中的 ISO 时间戳（打分「续命」时间源） */
  lastUsedAt: string;
}

/** 侧车文件形状（.recall-stats.json） */
export interface RecallStatsFile {
  version: 1;
  byFile: Record<string, RecallUseStat>;
}

/** 空侧车（无统计文件/解析失败时的回退） */
export const EMPTY_RECALL_STATS: RecallStatsFile = { version: 1, byFile: {} };

/** 侧车文件名（点前缀：memdir 主题扫描只收 .md，不会误收） */
export const RECALL_STATS_FILENAME = '.recall-stats.json';

/** 解析侧车文件内容（非法/缺字段逐项容错；非对象返回空侧车） */
export function parseRecallStats(raw: string): RecallStatsFile {
  try {
    const parsed = JSON.parse(raw) as { version?: unknown; byFile?: unknown };
    if (!parsed || typeof parsed !== 'object' || !parsed.byFile || typeof parsed.byFile !== 'object') {
      return { ...EMPTY_RECALL_STATS };
    }
    const byFile: Record<string, RecallUseStat> = {};
    for (const [name, stat] of Object.entries(parsed.byFile as Record<string, unknown>)) {
      if (!stat || typeof stat !== 'object') {
        continue;
      }
      const uses = (stat as { uses?: unknown }).uses;
      const lastUsedAt = (stat as { lastUsedAt?: unknown }).lastUsedAt;
      if (typeof uses === 'number' && Number.isFinite(uses) && uses > 0) {
        byFile[name] = {
          uses: Math.floor(uses),
          lastUsedAt: typeof lastUsedAt === 'string' ? lastUsedAt : '',
        };
      }
    }
    return { version: 1, byFile };
  } catch {
    return { ...EMPTY_RECALL_STATS };
  }
}

/**
 * 合并一次召回使用：selected 内的条目 uses+1 / lastUsedAt 刷新为 now（原地新增不受影响条目保留）。
 * @param existing 现有侧车（无则视为空）
 * @param selected 本次被选中的文件名（去重后计数）
 * @param now ISO 时间戳
 */
export function mergeRecallUsage(
  existing: RecallStatsFile | undefined,
  selected: readonly string[],
  now: string,
): RecallStatsFile {
  const byFile: Record<string, RecallUseStat> = { ...(existing?.byFile ?? {}) };
  for (const name of new Set(selected)) {
    if (!name) {
      continue;
    }
    const prev = byFile[name];
    byFile[name] = {
      uses: (prev?.uses ?? 0) + 1,
      lastUsedAt: now,
    };
  }
  return { version: 1, byFile };
}

/** 置信断层阈值：topK 末位与下一名的分数差 ≥ 该值视为名次断层（断层即无争议） */
export const CONFIDENT_SCORE_GAP = 2;

/** 置信使用次数下限：topK 条目全部拥有该次数以上的使用背书才允许跳过 LLM */
export const CONFIDENT_MIN_USES = 1;

/** 置信门控判定入参 */
export interface ConfidentGateInput {
  /** 全量候选分数（降序已排；filename → score） */
  scores: Array<{ filename: string; score: number }>;
  /** topK（注入条数上限） */
  topK: number;
  /** 使用统计（filename → uses） */
  usesByFile: Map<string, number>;
}

/**
 * 置信门控判定（纯函数）：满足全部条件时启发式结果直接定稿、跳过 LLM 精选——
 * 1. 候选数 > topK（不足 topK 时全选无争议场景另行短路，此处不判定）
 * 2. topK 全部条目拥有使用背书（uses ≥ CONFIDENT_MIN_USES）
 * 3. topK 末位与下一名分数断层 ≥ CONFIDENT_SCORE_GAP（名次无胶着）
 */
export function isConfidentHeuristicSelection(input: ConfidentGateInput): boolean {
  const { scores, topK, usesByFile } = input;
  const positive = scores.filter((s) => s.score > 0);
  if (positive.length <= topK) {
    return false;
  }
  const top = positive.slice(0, topK);
  for (const entry of top) {
    if ((usesByFile.get(entry.filename) ?? 0) < CONFIDENT_MIN_USES) {
      return false;
    }
  }
  const gap = top[top.length - 1]!.score - positive[topK]!.score;
  return gap >= CONFIDENT_SCORE_GAP;
}
