/**
 * skillDirCaseScan — 技能目录扫描大小写冲突的薄封装。
 * 统一按平台决定大小写敏感性，供系统技能扫描与托管库对账复用，
 * 保证「同逻辑名不同大小写」在大小写不敏感平台合并、在敏感平台保留。
 */
import {
  formatDirCaseConflictGroup,
  isCaseInsensitivePlatform,
  resolveDirCaseCollisions,
  type DirCaseCollisionResult,
} from '../ide/plugins/pluginDirCaseConflictCore';

/**
 * 解析技能目录扫描结果中的大小写冲突。
 * @param names 目录名集合（顺序决定保留优先级）
 * @param platform 目标平台（默认当前进程平台，便于测试注入）
 * @returns 保留列表与冲突诊断
 */
export function planSkillDirCaseScan(
  names: readonly string[],
  platform: NodeJS.Platform = process.platform,
): DirCaseCollisionResult {
  return resolveDirCaseCollisions(names, { caseSensitive: !isCaseInsensitivePlatform(platform) });
}

/**
 * 生成扫描冲突的可读诊断行（每行一个冲突）。
 * @param result 冲突解析结果
 * @returns 可读诊断行数组
 */
export function summarizeSkillDirCaseConflicts(result: DirCaseCollisionResult): string[] {
  return result.conflicts.map((group) => formatDirCaseConflictGroup(group));
}
