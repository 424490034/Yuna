// info 技能健康判定纯核心：系统技能候选 → 诊断结论（可注入快照单测）

import type { DoctorProbeOutcome } from '../types';

/** 系统技能候选快照 */
export interface SystemSkillCandidateSnapshot {
  /** 技能目录绝对路径（修复 target） */
  readonly directoryPath: string;
  /** 技能文件夹名 */
  readonly filename: string;
  /** 技能展示名 */
  readonly name: string;
  /** 候选状态 */
  readonly status: 'available' | 'registered' | 'conflict';
}

/** 单次修复可列出的最大技能数（避免结论动作爆炸） */
export const MAX_SKILL_FIX_ACTIONS = 20;

/**
 * 判定系统技能健康：存在未导入的可用技能时提示可一键导入
 *
 * @param candidates 系统技能候选
 * @returns 诊断结论
 */
export function evaluateSkillHealth(
  candidates: readonly SystemSkillCandidateSnapshot[],
): DoctorProbeOutcome<'runtime-skills-health'> {
  const available = candidates.filter((item) => item.status === 'available');
  if (available.length === 0) {
    return {
      status: 'pass',
      devMessage: '未发现待导入的系统技能',
    };
  }
  return {
    status: 'warn',
    attribution: 'user-fixable',
    detail: { variant: 'unimported-system-skills', params: { count: available.length } },
    actions: available.slice(0, MAX_SKILL_FIX_ACTIONS).map((item) => ({
      kind: 'fix' as const,
      fixId: 'import-system-skill',
      target: item.directoryPath,
    })),
    devMessage: `发现 ${available.length} 个未导入的系统技能`,
    evidence: available.map((item) => ({
      key: 'skill',
      value: item.name || item.filename,
      dataClass: 'public' as const,
    })),
  };
}
