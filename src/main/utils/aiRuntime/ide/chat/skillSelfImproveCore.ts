/**
 * skillSelfImproveCore — 技能自我改进统计（洋葱圈 Core + 轻量 IO）
 * 语义：uses_count 自增 / last_used 更新 / success_rate 指数移动平均（α=0.2）
 * 统计存于 SKILL.md frontmatter（与自动提炼渲染字段一致）
 */

import fs from 'node:fs/promises';
import path from 'node:path';

/** 技能使用统计（SKILL.md frontmatter 字段） */
export type SkillUsageStats = {
  uses_count: number;
  last_used: string | null;
  success_rate: number;
};

/** 成功率 EMA 平滑系数（原版语义：new = old * 0.8 + delta * 0.2） */
const EMA_ALPHA = 0.2;

/**
 * 记录一次使用：uses_count 自增 + last_used 置为当前时间
 */
export function bumpSkillUseCount(stats?: Partial<SkillUsageStats>): SkillUsageStats {
  const base: SkillUsageStats = {
    uses_count: stats?.uses_count ?? 0,
    last_used: stats?.last_used ?? null,
    success_rate: stats?.success_rate ?? 1,
  };
  return {
    uses_count: base.uses_count + 1,
    last_used: new Date().toISOString(),
    success_rate: base.success_rate,
  };
}

/**
 * 更新成功率（指数移动平均）
 * @param prev 既有成功率（缺省 1.0）
 * @param ok 本轮是否成功
 */
export function updateSkillSuccessRate(prev: number | undefined, ok: boolean): number {
  const oldRate = prev ?? 1;
  const next = oldRate * (1 - EMA_ALPHA) + (ok ? 1 : 0) * EMA_ALPHA;
  return Math.round(next * 100) / 100;
}

/**
 * 合并既有统计与产出统计：existing 优先（提炼合并更新时保留历史计数，修复清零问题）
 */
export function mergeSkillUsageStats(
  existing: Partial<SkillUsageStats> | undefined,
  incoming: Partial<SkillUsageStats>,
): SkillUsageStats {
  return {
    uses_count: existing?.uses_count ?? incoming.uses_count ?? 0,
    last_used: existing?.last_used ?? incoming.last_used ?? null,
    success_rate: existing?.success_rate ?? incoming.success_rate ?? 1,
  };
}

/**
 * 解析 SKILL.md frontmatter 中的统计字段（缺失/非法时返回默认）
 */
export function parseSkillUsageStats(raw: string): SkillUsageStats {
  const frontmatter = raw.split('---')[1] ?? '';
  const readNumber = (key: string, fallback: number): number => {
    const m = new RegExp(`${key}:\\s*([\\d.]+)`).exec(frontmatter);
    return m ? parseFloat(m[1]) : fallback;
  };
  const lastUsedMatch = /last_used:\s*(.+)/.exec(frontmatter);
  const lastUsedRaw = lastUsedMatch ? lastUsedMatch[1].trim() : '';
  return {
    uses_count: Math.floor(readNumber('uses_count', 0)),
    last_used: lastUsedRaw && lastUsedRaw !== 'null' ? lastUsedRaw : null,
    success_rate: readNumber('success_rate', 1),
  };
}

/** 读取后整体重写 frontmatter 统计字段（记录一次使用） */
export async function recordSkillUsage(skillsRoot: string, slug: string): Promise<void> {
  const skillPath = path.join(skillsRoot, slug, 'SKILL.md');
  try {
    const raw = await fs.readFile(skillPath, 'utf8');
    const stats = parseSkillUsageStats(raw);
    const bumped = bumpSkillUseCount(stats);
    const updated = raw
      .replace(/uses_count:\s*\d+/, `uses_count: ${bumped.uses_count}`)
      .replace(/last_used:\s*.*/, `last_used: ${bumped.last_used}`);
    await fs.writeFile(skillPath, updated, 'utf8');
  } catch {
    /* 文件不存在或读写失败静默（统计不阻塞主流程） */
  }
}

/**
 * 回写技能成功率（IO；读改写 frontmatter success_rate，EMA 平滑；失败静默）
 * 对齐 Async botRuntime：技能触发后按轮次结果调用（成功/失败各计一次）
 * @param skillsRoot 技能根目录
 * @param slug 技能 slug
 * @param ok 本轮是否成功
 */
export async function recordSkillSuccessRate(
  skillsRoot: string,
  slug: string,
  ok: boolean,
): Promise<void> {
  const skillPath = path.join(skillsRoot, slug, 'SKILL.md');
  try {
    const raw = await fs.readFile(skillPath, 'utf8');
    const stats = parseSkillUsageStats(raw);
    const nextRate = updateSkillSuccessRate(stats.success_rate, ok);
    const updated = raw.replace(
      /success_rate:\s*[\d.]+/,
      `success_rate: ${nextRate}`,
    );
    // info 无既有 success_rate 字段时在 frontmatter 内追加（防 replace 空转）
    await fs.writeFile(
      skillPath,
      updated === raw && !/success_rate:/.test(raw)
        ? raw.replace(/(---\r?\n)/, `$1success_rate: ${nextRate}\n`)
        : updated,
      'utf8',
    );
  } catch {
    /* 文件不存在或读写失败静默（统计不阻塞主流程） */
  }
}
