// info AskUserQuestion Composer 请求构建工具
// info 用于从消息部件中查找待处理的 AskUserQuestion 工具审批请求

import type { UIMessagePart } from 'ai';
import { isToolUIPart } from 'ai';

// info AskUserQuestion 工具输入类型
interface AskUserQuestionOption {
  // info 选项标签
  label: string;
  // info 选项描述
  description?: string;
}

// info AskUserQuestion 工具输入
export interface AskUserQuestionToolInput {
  // info 问题列表
  questions: Array<{
    // info 问题文本
    question: string;
    // info 是否多选
    multiSelect?: boolean;
    // info 选项列表
    options: AskUserQuestionOption[];
  }>;
  // info 用户回答
  answers?: Record<string, string>;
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

// info AskUserQuestion Composer 请求
export interface AskUserQuestionComposerRequest {
  // info 消息 ID
  messageId: string;
  // info 工具调用 ID
  toolCallId: string;
  // info 审批 ID
  approvalId: string;
  // info 工具输入
  input: AskUserQuestionToolInput;
  // info 审批匹配
  match: MessageToolApprovalMatch;
}

// info 检查是否为 AskUserQuestion 工具名称
const ASK_USER_QUESTION_TOOL_NAME = 'askUserQuestion';

// info 工具部件类型（扩展）
interface AskUserQuestionToolPart {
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

// info 获取工具名称
function getToolName(part: AskUserQuestionToolPart): string {
  if (part.toolName?.trim()) return part.toolName;
  if (part.type.startsWith('tool-')) return part.type.replace(/^tool-/, '');
  return '';
}

// info 检查是否为 AskUserQuestion 工具名
function isAskUserQuestionToolName(name: string): boolean {
  return name.toLowerCase() === ASK_USER_QUESTION_TOOL_NAME.toLowerCase();
}

// info 解析 AskUserQuestion 工具输入
function parseAskUserQuestionToolInput(input: unknown): AskUserQuestionToolInput | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;

  const record = input as Record<string, unknown>;
  if (!Array.isArray(record.questions) || record.questions.length === 0) return null;

  return {
    questions: record.questions as AskUserQuestionToolInput['questions'],
    answers: record.answers as Record<string, string> | undefined,
  };
}

// info 查找最新的待处理 AskUserQuestion 请求
export function findLatestPendingAskUserQuestionRequest(
  partsByMessageId: Record<string, UIMessagePart<never, never>[]>,
): AskUserQuestionComposerRequest | null {
  let latest: AskUserQuestionComposerRequest | null = null;

  for (const [messageId, parts] of Object.entries(partsByMessageId)) {
    for (const part of parts) {
      if (!isToolUIPart(part)) continue;

      const toolPart = part as unknown as AskUserQuestionToolPart;
      const approvalId = toolPart.approval?.id;
      if (!isAskUserQuestionToolName(getToolName(toolPart)) || toolPart.state !== APPROVAL_REQUESTED || !approvalId) {
        continue;
      }

      const input = parseAskUserQuestionToolInput(toolPart.input);
      if (!input?.questions.length) continue;

      latest = {
        messageId,
        toolCallId: toolPart.toolCallId,
        approvalId,
        input,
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