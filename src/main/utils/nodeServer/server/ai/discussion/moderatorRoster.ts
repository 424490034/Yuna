/**
 * moderatorRoster — 主持人模式角色名录
 *
 * 从内置专家目录（builtinTeamCatalog）构建主持人分析用名录文本：
 * 正常逐角色输出 name/assignmentKey/summary；总长超预算时按 roleType 聚合压缩；
 * 聚合后仍超预算则硬截断保底。主持人模式全量角色可见，用户不可配置。
 */
import { scanBuiltinTeamCatalogSync, type BuiltinTeamExpertSummary } from '../../../../aiRuntime/ide/team/builtinTeamCatalog';

/** 名录构造输入 */
export interface ModeratorRosterInput {
  /** 专家条目列表 */
  experts: BuiltinTeamExpertSummary[];
  /** 总长预算（字符数，默认 4000） */
  maxChars?: number;
}

/** 逐角色行（正常模式）：`- name（roleType, key）：summary` */
function expertLine(e: BuiltinTeamExpertSummary): string {
  const summary = (e.summary ?? '').replace(/\s+/g, ' ').trim();
  return `- ${e.name}（${e.roleType}, ${e.assignmentKey}）：${summary}`;
}

/** roleType 聚合行：`- roleType（N 名）：name1、name2…（明细按 assignmentKey 检索）` */
function aggregateLine(roleType: string, group: BuiltinTeamExpertSummary[]): string {
  return `- ${roleType}（${group.length} 名）：${group.map((e) => e.name).join('、')}（明细按 assignmentKey 检索）`;
}

/**
 * 构建主持人分析用角色名录文本
 * 正常模式逐角色一行；总长超 maxChars 时按 roleType 聚合；
 * 聚合后仍超预算则硬截断（保底 60 字符余量容纳省略标记）
 */
export function buildModeratorRosterText(input: ModeratorRosterInput): string {
  const { experts, maxChars = 4000 } = input;
  if (experts.length === 0) {
    return '- 无可用角色（内置专家目录缺失）';
  }

  // 正常模式：逐角色一行
  const full = experts.map(expertLine).join('\n');
  if (full.length <= maxChars) {
    return full;
  }

  // 聚合模式：按 roleType 分组，组内保序
  const groups = new Map<string, BuiltinTeamExpertSummary[]>();
  for (const e of experts) {
    const list = groups.get(e.roleType) ?? [];
    list.push(e);
    groups.set(e.roleType, list);
  }
  const aggregated = [...groups.entries()].map(([roleType, list]) => aggregateLine(roleType, list)).join('\n');
  if (aggregated.length <= maxChars + 60) {
    return aggregated;
  }

  // 硬截断保底（尾部加省略标记）
  return `${aggregated.slice(0, maxChars)}…（名录过长已截断）`;
}

/** 从内置专家目录加载主持人角色名录（运行时消费；扫描失败回退空名录占位） */
export function loadModeratorRoster(maxChars?: number): string {
  const catalog = scanBuiltinTeamCatalogSync();
  return buildModeratorRosterText({ experts: catalog.experts, maxChars });
}
