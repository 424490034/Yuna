// info 检查：系统技能导入健康（发现可用但未导入的技能，提供一键导入修复）

import type { DoctorFixContext, DoctorFixOutcome, DoctorProbeOutcome } from '../types';
import { evaluateSkillHealth, type SystemSkillCandidateSnapshot } from './runtimeSkillsCore';

/**
 * 运行技能健康检查（动态加载技能服务，避免诊断纯核测试图加载重依赖）
 *
 * @returns 诊断结论
 */
async function runSkillHealthCheck(): Promise<DoctorProbeOutcome<'runtime-skills-health'>> {
  try {
    const { SkillService } = await import('../../../aiRuntime/skills/SkillService');
    const candidates = await SkillService.discoverSystem();
    const snapshots: SystemSkillCandidateSnapshot[] = candidates.map((item) => ({
      directoryPath: item.directoryPath,
      filename: item.filename,
      name: item.name,
      status: item.status,
    }));
    return evaluateSkillHealth(snapshots);
  } catch (error) {
    // info 技能发现失败按不可用处理：不误报可修复，保留开发信息
    return {
      status: 'pass',
      devMessage: `系统技能发现失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/**
 * 导入单个系统技能（真实安装到托管技能库）
 *
 * @param ctx 修复上下文（target 为技能目录）
 * @returns 修复结论
 */
async function importSystemSkill(ctx: DoctorFixContext): Promise<DoctorFixOutcome> {
  const target = ctx.target?.trim();
  if (!target) {
    return { status: 'failed', message: '缺少待导入技能目录' };
  }
  try {
    const { SkillService } = await import('../../../aiRuntime/skills/SkillService');
    await SkillService.importSystem({ directoryPath: target });
    return { status: 'fixed' };
  } catch (error) {
    return {
      status: 'failed',
      message: `技能导入失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

export const skillHealthCheck = {
  id: 'runtime-skills-health' as const,
  run: runSkillHealthCheck,
  fixes: { 'import-system-skill': importSystemSkill },
};
