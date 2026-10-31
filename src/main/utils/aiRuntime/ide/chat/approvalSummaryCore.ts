// info 审批载荷可读化纯核心：MCP 工具、设备写审批与文件/目录目标审批的友好摘要
// info 替代原始 JSON dump：审批卡展示「提供商/工具名 + 参数摘要」与「设备名 + 写入目标」
// info 无 IO、无事件，供 ideChatService 审批门与单测共用

import { truncateSummaryText } from './capabilityActionLabels';
// info 审批目标键派生：文件/目录分流判定与目录一层清单（目录授权将放行什么）
import {
  approvalFolderListing,
  approvalTargetNamesFile,
  isReadableWebUrl,
  normalizeApprovalTargetUrl,
} from '../../core/tools/approvalTargets';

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

// info 目标审批详情的目录清单列举上限（审批卡只展示一层，巨目录截断计数）
const FOLDER_DETAIL_ENTRY_LIMIT = 20;

/**
 * 文件/目录目标审批详情（文件/目录分流展示）：
 * - 文件目标返回 undefined——审批卡路径展示已足够，无需附加清单；
 * - 目录目标返回一层清单摘要（目录授权就覆盖这么深，超出条目以计数省略）；
 * - 目录不可列举（竞态删除等）时返回目录形态标注，不阻塞审批流。
 * @param target 目标路径（本地文件系统路径；URL 类目标按文件口径归入 undefined 分支）
 */
export async function describeApprovalFolderTargetDetail(target: string): Promise<string | undefined> {
  // info URL 类目标（内部已注册 / 可读公网）与目录无涉，按文件口径不附清单
  if (normalizeApprovalTargetUrl(target) !== undefined || isReadableWebUrl(target)) {
    return undefined;
  }
  if (approvalTargetNamesFile(target)) {
    return undefined;
  }
  const listing = await approvalFolderListing(target, FOLDER_DETAIL_ENTRY_LIMIT);
  if (listing === undefined) {
    return `目录目标（内容不可列举）：${target}`;
  }
  const entries = listing.entries.length > 0 ? listing.entries.join(', ') : '(空目录)';
  const rest = listing.rest > 0 ? `（另有 ${listing.rest} 项未列出）` : '';
  return `目录目标（一层授权，共 ${listing.total} 项：${listing.folders} 个子目录、${listing.files} 个文件）：${entries}${rest}`;
}
