/**
 * discovery/helpers — 子代理定义发现阶段的工具声明归一。
 *
 * 语义：工具字段缺失/null 表示未声明（继承默认工具面）；
 * 显式空数组表示空允许清单（无工具可用）；字符串按逗号拆分。
 * 声明存在但解析不出任何工具名时告警，且不放宽权限（按空允许清单处理）。
 */

import { aiLogger } from '../../../../logger';

/** 工具声明归一结果 */
export interface NormalizedAgentTools {
  /** 归一后的工具名（去空白/小写/去重）；undefined 表示未声明 */
  tools?: string[];
  /** 是否命中「声明存在但未列出可用工具」告警 */
  warned: boolean;
}

/** 将单条工具项归一为小写去空白键 */
function readToolName(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

/**
 * 归一变体工具声明：
 * - 缺失/null → undefined（继承默认工具面）
 * - 字符串 → 逗号拆分；数组 → 逐项；其余类型视为已声明但非法（空清单 + 告警）
 * - 结果去重保序；显式空数组不告警
 * @param rawTools 原始工具字段
 * @param agentName 代理名（告警定位）
 * @returns 归一结果
 */
export function normalizeAgentToolsDeclaration(
  rawTools: unknown,
  agentName: string,
): NormalizedAgentTools {
  if (rawTools === undefined || rawTools === null) {
    return { warned: false };
  }
  const declaredEmptyArray = Array.isArray(rawTools) && rawTools.length === 0;
  const rawList =
    typeof rawTools === 'string'
      ? rawTools.split(',')
      : Array.isArray(rawTools)
        ? rawTools
        : [];
  const seen = new Set<string>();
  for (const item of rawList) {
    const key = readToolName(item);
    if (key) {
      seen.add(key);
    }
  }
  const tools = [...seen];
  // info 声明存在但不是显式空数组却解析不出工具：告警并按空允许清单收紧，绝不放宽
  let warned = false;
  if (tools.length === 0 && !declaredEmptyArray) {
    warned = true;
    aiLogger.warn(
      `[Subagents] 代理 ${agentName} 的 tools 声明未列出任何工具，按空允许清单处理`,
    );
  }
  return { tools, warned };
}
