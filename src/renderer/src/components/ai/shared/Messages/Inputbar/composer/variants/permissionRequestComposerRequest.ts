// info PermissionRequest Composer 请求构建工具
// info 用于从消息部件中查找待处理的工具权限审批请求

import type { UIMessagePart } from 'ai';
import { isToolUIPart } from 'ai';

// info 工具信息
export interface ToolInfo {
  // info 工具名称
  name: string;
  // info 工具类型
  type: string;
  // info 工具描述
  description?: string;
}

// info 工具响应类型
export interface ToolResponseLike {
  // info 工具信息
  tool: ToolInfo;
  // info 工具参数
  arguments?: unknown;
}

// info 消息工具审批匹配
export interface MessageToolApprovalMatch {
  // info 消息部件
  part: unknown;
  // info 工具状态
  state: string;
  // info 工具调用 ID
  toolCallId: string;
  // info 消息 ID
  messageId: string;
  // info 审批 ID
  approvalId: string;
  // info 工具输入
  input: unknown;
}

// info PermissionRequest Composer 请求
export interface PermissionRequestComposerRequest {
  // info 消息 ID
  messageId: string;
  // info 工具调用 ID
  toolCallId: string;
  // info 审批 ID
  approvalId: string;
  // info 标题
  title: string;
  // info 工具响应
  toolResponse: ToolResponseLike;
  // info 审批匹配
  match: MessageToolApprovalMatch;
}

// info 工具部件类型（扩展）
interface PermissionToolPart {
  // info 类型
  type: string;
  // info 工具名称
  toolName?: string;
  // info 工具调用 ID
  toolCallId: string;
  // info 状态
  state?: string;
  // info 输入
  input?: unknown;
  // info 审批信息
  approval?: { id?: string };
}

// info 审批请求状态
const APPROVAL_REQUESTED = 'approval-requested';

// info AskUserQuestion 工具名（应跳过）
const ASK_USER_QUESTION_TOOL_NAME = 'askUserQuestion';

// info 获取工具名称
function getToolName(part: PermissionToolPart): string {
  if (part.toolName?.trim()) return part.toolName;
  if (part.type.startsWith('tool-')) return part.type.replace(/^tool-/, '');
  return '';
}

// info 获取工具显示名称
function getToolDisplayName(toolResponse: ToolResponseLike): string {
  return toolResponse.tool.name;
}

// info 从对象中提取字符串字段
function getStringField(value: unknown, fields: string[]): string | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;

  const record = value as Record<string, unknown>;
  for (const field of fields) {
    const candidate = record[field];
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
  }

  return undefined;
}

// info 获取权限请求标题
function getPermissionTitle(part: PermissionToolPart, fallback: string): string {
  return getStringField(part.input, ['question', 'message', 'prompt', 'title', 'description']) ?? fallback;
}

// info 从部件构建工具响应
function buildToolResponseFromPart(part: unknown): ToolResponseLike | null {
  if (!part || typeof part !== 'object') return null;

  const p = part as Record<string, unknown>;
  const toolName = typeof p.toolName === 'string' ? p.toolName : '';
  const toolType = typeof p.type === 'string' ? p.type.replace(/^tool-/, '') : 'builtin';

  if (!toolName) return null;

  return {
    tool: {
      name: toolName,
      type: toolType,
      description: undefined,
    },
    arguments: p.input,
  };
}

// info 查找最新的待处理权限请求
export function findLatestPendingPermissionRequest(
  partsByMessageId: Record<string, UIMessagePart<never, never>[]>,
): PermissionRequestComposerRequest | null {
  let latest: PermissionRequestComposerRequest | null = null;

  for (const [messageId, parts] of Object.entries(partsByMessageId)) {
    for (const part of parts) {
      if (!isToolUIPart(part)) continue;

      const toolPart = part as unknown as PermissionToolPart;
      const toolName = getToolName(toolPart);
      const approvalId = toolPart.approval?.id;
      if (toolName.toLowerCase() === ASK_USER_QUESTION_TOOL_NAME || toolPart.state !== APPROVAL_REQUESTED || !approvalId) {
        continue;
      }

      const toolResponse = buildToolResponseFromPart(part);
      if (!toolResponse) continue;

      latest = {
        messageId,
        toolCallId: toolPart.toolCallId,
        approvalId,
        title: getPermissionTitle(toolPart, getToolDisplayName(toolResponse)),
        toolResponse,
        match: {
          part,
          state: toolPart.state,
          toolCallId: toolPart.toolCallId,
          messageId,
          approvalId,
          input: toolPart.input,
        },
      };
    }
  }

  return latest;
}