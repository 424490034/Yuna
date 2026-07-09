/**
 * Skills 页面辅助工具函数
 */
import type { Skill } from '../../../types/skill';

/* 解析技能来源标签 */
export function resolveSkillSourceLabel(skill: Skill): string {
  const source = (skill.source || '').trim().toLowerCase();
  if (!source) {
    if (skill.isBundled) return '内置';
    return '未知来源';
  }
  if (source === 'openclaw-bundled') return '内置';
  if (source === 'openclaw-managed') return '托管';
  if (source === 'openclaw-workspace') return '工作区';
  if (source === 'openclaw-extra') return '扩展目录';
  if (source === 'agents-skills-personal') return '个人 .agents';
  if (source === 'agents-skills-project') return '项目 .agents';
  return source;
}

/* 判断是否为超时或限流类错误 */
export function isTimeoutOrRateLimitError(errorMsg: string): boolean {
  return [
    'fetchTimeoutError',
    'fetchRateLimitError',
    'timeoutError',
    'rateLimitError',
    'installTimeoutError',
    'installRateLimitError',
    'searchTimeoutError',
    'searchRateLimitError',
  ].includes(errorMsg);
}
