// info 审批载荷可读化纯核心：MCP 工具与设备写审批的友好摘要
// info 替代原始 JSON dump：审批卡展示「提供商/工具名 + 参数摘要」与「设备名 + 写入目标」
// info 无 IO / 无事件，供 ideChatService 审批门与单测共用

import { truncateSummaryText } from './capabilityActionLabels';

// info 摘要参数对数上限（防多参工具把审批卡撑爆）
const SUMMARY_PAIR_LIMIT = 6;

// info 摘要单值截断上限
const SUMMARY_VALUE_LIMIT = 60;

// info 摘要目标地址截断上限
const SUMMARY_URL_LIMIT = 160;

// info MCP 工具可读化摘要入参
export interface McpApprovalSummaryInput {
  /** 提供商名（server.name） */
  serverName: string;
  /** 工具原始名（mcpTool.name） */
  toolName: string;
  /** 本次调用入参（可为空/非对象） */
  args: unknown;
}

// info 生成单值摘要（字符串直取，其余稳定序列化；非法值回退占位）
function summarizeArgValue(value: unknown): string {
  if (typeof value === 'string') {
    return truncateSummaryText(value, SUMMARY_VALUE_LIMIT);
  }
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
    return String(value);
  }
  try {
    return truncateSummaryText(JSON.stringify(value) ?? '', SUMMARY_VALUE_LIMIT);
  } catch {
    return '(不可序列化)';
  }
}

// info 生成参数对摘要（k=v 逗号连接；空对象回退「无参数」）
function summarizeArgPairs(args: unknown): string {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return '无参数';
  }
  const pairs = Object.entries(args as Record<string, unknown>)
    .slice(0, SUMMARY_PAIR_LIMIT)
    .map(([key, value]) => `${key}=${summarizeArgValue(value)}`);
  return pairs.length > 0 ? pairs.join(', ') : '无参数';
}

/**
 * 生成 MCP 工具审批的可读摘要（提供商/工具名 + 参数摘要，替代原始 JSON dump）。
 */
export function describeMcpApprovalDetail(input: McpApprovalSummaryInput): string {
  const server = (input.serverName ?? '').trim() || '未知提供商';
  const tool = (input.toolName ?? '').trim() || '未知工具';
  return `调用 MCP 工具 ${server}/${tool}（参数：${summarizeArgPairs(input.args)}）`;
}

/**
 * 生成 URL 写审批的可读摘要（设备名 + 写入目标，替代裸 policyKey）。
 * 设备键（xd://<device>）提取设备名；通用设备键与未知 scheme 按原样展示。
 */
export function describeUrlApprovalDetail(policyKey: string, url: string): string {
  const key = (policyKey ?? '').trim();
  const target = truncateSummaryText((url ?? '').trim() || key, SUMMARY_URL_LIMIT);
  if (key.startsWith('xd://')) {
    const device = key.slice('xd://'.length).trim();
    if (!device || device === '<device>') {
      return `设备写入（目标设备未指定）：${target}`;
    }
    return `设备 ${device} 写入：${target}`;
  }
  return `${key || '内部资源'} 写入：${target}`;
}
