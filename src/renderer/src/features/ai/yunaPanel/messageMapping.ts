// info 旧内核消息/事件到 yuna 面板的统一映射（三入口共用，禁止各写一份）
import type { AgentChatPanelProps } from '../../../../packages/ide/src/features/yuna/panelEntry';
import {
  extractErrorPartText,
  isMappableToolPart,
  mapTokenUsage,
  toPanelMessage,
} from './messageContent';
import type { PanelUsage } from './messageContent';
import type { YunaPanelChatMessage, YunaPanelPendingApproval } from './types';

// info 面板消息列表类型
type PanelMessages = AgentChatPanelProps['persistedMessages'];
// info 面板审批卡数据源类型
type ApprovalRequest = NonNullable<AgentChatPanelProps['toolApprovalRequest']>;
// info 审批摘要最大长度
const APPROVAL_DETAIL_MAX = 1200;

// info 判断空 assistant（只统计可映射的工具 part 与错误 part）
function isEmptyAssistant(message: YunaPanelChatMessage): boolean {
  // info 当前消息工具 part
  const toolParts = message.toolParts ?? [];
  // info 是否存在可渲染的工具过程
  const hasProcessContent = toolParts.some(isMappableToolPart);
  // info 是否存在可渲染的错误内容
  const hasErrorContent = toolParts.some((part) => extractErrorPartText(part) !== null);
  return (
    message.role === 'assistant' &&
    message.content.trim() === '' &&
    !message.thinking?.trim() &&
    !hasProcessContent &&
    !hasErrorContent
  );
}

// info 查找最后一条用户消息下标（无用户消息为 -1）
function findLastUserIndex(messages: ReadonlyArray<YunaPanelChatMessage>): number {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.role === 'user') {
      return i;
    }
  }
  return -1;
}

// info 投影旧内核消息：过滤尾部空 assistant，避免空白气泡
export function projectLegacyMessages(
  messages: ReadonlyArray<YunaPanelChatMessage>,
): YunaPanelChatMessage[] {
  // info 浅拷贝后从尾部裁剪
  const projected = messages.map((message) => ({ ...message }));
  while (projected.length > 0) {
    // info 当前尾部消息
    const last = projected[projected.length - 1];
    if (!last || !isEmptyAssistant(last)) {
      break;
    }
    projected.pop();
  }
  return projected;
}

// info 面板消息投影结果
export interface PanelMessageProjection {
  // info 供面板渲染的持久化消息
  persistedMessages: PanelMessages;
  // info 失败 assistant 下标（无失败为 -1）
  failedAssistantIndex: number;
}

// info 旧内核消息 + 错误态 → 面板持久化消息
export function toPanelChatMessages(params: {
  messages: ReadonlyArray<YunaPanelChatMessage>;
  errorMessage?: string | null;
}): PanelMessageProjection {
  // info 过滤尾部空 assistant 后的旧内核消息
  const projected = projectLegacyMessages(params.messages);
  const persistedMessages = projected.map(toPanelMessage);
  // info 错误文案（空白视为无错误）
  const errorText = params.errorMessage?.trim() ?? '';
  let failedAssistantIndex = -1;
  if (errorText) {
    // info 本轮用户锚点下标（无用户消息为 -1）
    const lastUserIndex = findLastUserIndex(projected);
    // info 尾部消息下标
    const lastIndex = persistedMessages.length - 1;
    // info 尾部 assistant（仅本轮锚点之后的回复才归属本次错误）
    const last = lastIndex >= 0 ? persistedMessages[lastIndex] : undefined;
    const belongsToCurrentTurn =
      last !== undefined &&
      last.role === 'assistant' &&
      (lastUserIndex === -1 || lastIndex > lastUserIndex);
    if (last && belongsToCurrentTurn) {
      // info data-error part 已写入 content 时不再重复追加同一错误文案
      const alreadyVisible = last.content.includes(errorText);
      persistedMessages[lastIndex] = {
        ...last,
        content: alreadyVisible ? last.content : last.content ? `${last.content}\n\n${errorText}` : errorText,
        status: 'failed',
        error: { detail: errorText, retryable: true },
      };
      failedAssistantIndex = lastIndex;
    } else {
      persistedMessages.push({
        role: 'assistant',
        content: errorText,
        status: 'failed',
        error: { detail: errorText, retryable: true },
      });
      failedAssistantIndex = persistedMessages.length - 1;
    }
  }
  return { persistedMessages, failedAssistantIndex };
}

// info 取最后一条带用量的 assistant 消息用量
export function deriveLastTurnUsage(
  messages: ReadonlyArray<YunaPanelChatMessage>,
): PanelUsage | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    // info 当前倒序消息
    const message = messages[i];
    if (!message || message.role !== 'assistant' || !message.tokenUsage) {
      continue;
    }
    // info 映射后的面板用量
    const mapped = mapTokenUsage(message.tokenUsage);
    if (mapped) {
      return mapped;
    }
  }
  return null;
}

// info 取第一个非空字符串参数
function firstStringValue(values: ReadonlyArray<unknown>): string | undefined {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) {
      return value;
    }
  }
  return undefined;
}

// info 待审批项转面板审批卡数据源
function toApprovalRequest(pending: YunaPanelPendingApproval): ApprovalRequest {
  // info 工具参数
  const args = pending.toolArgs ?? {};
  // info 命令正文（shell 类工具）
  const command = firstStringValue([args.command, args.cmd]);
  // info 目标路径（写入类工具）
  const path = firstStringValue([args.path, args.file_path, args.filePath, args.file]);
  // info 无命令/路径时的可读参数摘要
  const rawDetail = command || path ? '' : JSON.stringify(args);
  const detail =
    rawDetail !== '{}'
      ? `${pending.serverName ? `${pending.serverName}: ` : ''}${rawDetail}`.slice(0, APPROVAL_DETAIL_MAX)
      : undefined;
  return {
    approvalId: pending.approvalId,
    toolName: pending.toolName,
    ...(command ? { command } : {}),
    ...(path ? { path } : {}),
    ...(detail ? { detail } : {}),
  };
}

// info 审批绑定结果
export interface ToolApprovalBinding {
  // info 面板审批卡数据源
  request: ApprovalRequest | null;
  // info 面板批准/拒绝回调
  respond: (allow: boolean) => void;
  // info 面板始终允许回调（旧内核支持时提供）
  allowAlways?: () => void;
}

// info 组装待审批项与旧内核审批回调的绑定
export function buildToolApprovalBinding(params: {
  pending?: ReadonlyArray<YunaPanelPendingApproval>;
  approve?: (approvalId: string) => void;
  deny?: (approvalId: string) => void;
  alwaysAllow?: (approvalId: string) => void;
}): ToolApprovalBinding {
  // info 面板一次只展示首个待审批项
  const pending = params.pending?.[0];
  return {
    request: pending ? toApprovalRequest(pending) : null,
    respond: (allow: boolean) => {
      if (!pending) {
        return;
      }
      if (allow) {
        params.approve?.(pending.approvalId);
      } else {
        params.deny?.(pending.approvalId);
      }
    },
    ...(pending && params.alwaysAllow
      ? { allowAlways: () => params.alwaysAllow?.(pending.approvalId) }
      : {}),
  };
}

// info 解析重试发送文案：纯附件消息用附件占位文案，避免静默 no-op
export function resolveRetryText(anchor: YunaPanelChatMessage): string | null {
  // info 用户原始正文
  const content = anchor.content.trim();
  if (content) {
    return content;
  }
  // info 附件文件名集合
  const names = (anchor.files ?? [])
    .map((file) => file.name.trim())
    .filter((name) => name.length > 0);
  return names.length > 0 ? `请重新处理附件：${names.join('、')}` : null;
}

// info 查找失败 assistant 之前最近的用户消息（重试锚点）
export function findRetryUserMessage(
  messages: ReadonlyArray<YunaPanelChatMessage>,
  assistantIndex: number,
): YunaPanelChatMessage | null {
  // info 从失败位置向前回溯
  for (let i = Math.min(assistantIndex, messages.length) - 1; i >= 0; i -= 1) {
    // info 当前回溯消息（纯附件用户消息也可作为重试锚点）
    const message = messages[i];
    if (
      message?.role === 'user' &&
      (message.content.trim().length > 0 || (message.files?.length ?? 0) > 0)
    ) {
      return message;
    }
  }
  return null;
}

// info 查找失败 assistant 之前最近的用户正文
export function findRetryUserContent(
  messages: ReadonlyArray<YunaPanelChatMessage>,
  assistantIndex: number,
): string | null {
  return findRetryUserMessage(messages, assistantIndex)?.content ?? null;
}
