// 面板事件流到共享消息模型的映射：把时间线事件折叠为用户/助手消息与工具步骤分组
import type {
  ChatUiAssistantMessage,
  ChatUiMessage,
  ChatUiToolChange,
  ChatUiToolGroupPart,
  ChatUiToolStatus,
  ChatUiThinkingPart,
  ChatUiTextPart,
} from '../../../src/shared/chat-ui/types';
import type { StepStatus, TimelineEvent } from './timeline';
import { describeStep } from './describe';
import { resolveXdev } from '../../../src/shared/chat-ui/xdev';

/** 映射工具步骤状态到共享状态枚举 */
function mapToolStatus(status: StepStatus): ChatUiToolStatus {
  if (status === 'running') {
    return 'running';
  }
  if (status === 'error') {
    return 'error';
  }
  return 'done';
}

/** 生成一条工具步骤在共享模型中的展示标题 */
function stepTitle(event: Extract<TimelineEvent, { kind: 'step' }>): string {
  const description = describeStep(event.name, event.args, event.intent);
  return event.status === 'running' ? description.live : description.done;
}

/** 从工具渲染细节中读取文件变更列表 */
function readChanges(detail: unknown): ChatUiToolChange[] | undefined {
  if (!detail || typeof detail !== 'object') {
    return undefined;
  }
  const raw = (detail as { changes?: unknown }).changes;
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const changes: ChatUiToolChange[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const record = item as Record<string, unknown>;
    const path = typeof record.path === 'string' ? record.path : '';
    if (!path) {
      continue;
    }
    changes.push({
      path,
      additions: typeof record.additions === 'number' ? record.additions : 0,
      deletions: typeof record.deletions === 'number' ? record.deletions : 0,
      ...(typeof record.diff === 'string' ? { diff: record.diff } : {}),
      ...(typeof record.newStr === 'string' ? { newStr: record.newStr } : {}),
      ...(record.isNew === true ? { isNew: true } : {}),
    });
  }
  return changes.length > 0 ? changes : undefined;
}

/** 从工具渲染细节中读取执行元信息 */
function readExecMeta(detail: unknown): {
  exitCode?: number;
  durationMs?: number;
  timedOut?: boolean;
  notice?: string;
} {
  if (!detail || typeof detail !== 'object') {
    return {};
  }
  const record = detail as Record<string, unknown>;
  return {
    ...(typeof record.exitCode === 'number' ? { exitCode: record.exitCode } : {}),
    ...(typeof record.durationMs === 'number' ? { durationMs: record.durationMs } : {}),
    ...(record.timedOut === true ? { timedOut: true } : {}),
    ...(typeof record.notice === 'string' ? { notice: record.notice } : {}),
  };
}

/**
 * 把时间线事件流折叠为共享消息列表
 * @param events 事件流
 * @returns 用户、助手与分隔消息列表
 */
export function buildChatMessages(events: readonly TimelineEvent[]): ChatUiMessage[] {
  const messages: ChatUiMessage[] = [];
  // 当前正在累积的助手消息
  let assistant: ChatUiAssistantMessage | null = null;
  // 当前正在累积的工具步骤分组
  let toolGroup: ChatUiToolGroupPart | null = null;

  // 收束当前助手消息：存在时入列并复位分组状态
  const flushAssistant = (): void => {
    if (assistant !== null) {
      messages.push(assistant);
      assistant = null;
      toolGroup = null;
    }
  };

  for (const event of events) {
    if (event.kind === 'user') {
      flushAssistant();
      messages.push({ kind: 'user', id: event.id, content: event.text });
      continue;
    }
    if (event.kind === 'divider') {
      flushAssistant();
      messages.push({ kind: 'divider', id: event.id, label: event.label });
      continue;
    }
    if (event.kind === 'marker') {
      flushAssistant();
      messages.push({ kind: 'divider', id: event.id, label: event.label });
      continue;
    }

    // 助手侧事件：惰性创建助手消息
    if (assistant === null) {
      assistant = { kind: 'assistant', id: `asst-${event.id}`, parts: [] };
    }

    if (event.kind === 'thinking') {
      toolGroup = null;
      const last = assistant.parts[assistant.parts.length - 1];
      if (last !== undefined && last.kind === 'thinking') {
        (last as ChatUiThinkingPart).content += event.text;
      } else {
        assistant.parts.push({ kind: 'thinking', id: event.id, content: event.text });
      }
      continue;
    }

    if (event.kind === 'reply') {
      toolGroup = null;
      const last = assistant.parts[assistant.parts.length - 1];
      if (last !== undefined && last.kind === 'text' && event.streaming) {
        (last as ChatUiTextPart).content += event.text;
      } else {
        assistant.parts.push({ kind: 'text', id: event.id, content: event.text });
      }
      continue;
    }

    if (event.kind === 'step') {
      if (toolGroup === null) {
        toolGroup = { kind: 'tool-group', id: `tg-${event.id}`, steps: [] };
        assistant.parts.push(toolGroup);
      }
      const changes = readChanges(event.detail);
      const exec = readExecMeta(event.detail);
      const xdev = resolveXdev(event.detail, event.name, event.args);
      const step = {
        id: event.id,
        title: stepTitle(event),
        status: mapToolStatus(event.status),
        ...(event.name !== undefined ? { name: event.name } : {}),
        ...(event.args !== undefined ? { args: event.args } : {}),
        ...(event.result !== undefined ? { result: event.result } : {}),
        ...(event.success !== undefined ? { success: event.success } : {}),
        ...(event.error !== undefined ? { statusLabel: event.error, error: event.error } : {}),
        ...(changes !== undefined ? { changes } : {}),
        ...(event.inputStream !== undefined ? { inputStream: event.inputStream } : {}),
        ...(xdev !== null ? { xdev } : {}),
        ...exec,
      };
      toolGroup.steps.push(step);
      continue;
    }

    if (event.kind === 'stopped') {
      toolGroup = null;
      assistant.stopped = event.reason;
      if (event.message !== undefined) {
        assistant.statusLabel = event.message;
      }
    }
  }

  flushAssistant();
  return messages;
}

/**
 * 从一条消息中提取可复制的纯文本
 * @param message 共享消息
 * @returns 文本内容；分隔消息返回空串
 */
export function messageText(message: ChatUiMessage): string {
  if (message.kind === 'user') {
    return message.content;
  }
  if (message.kind === 'divider') {
    return '';
  }
  const chunks: string[] = [];
  for (const part of message.parts) {
    if (part.kind === 'text' || part.kind === 'thinking') {
      chunks.push(part.content);
    }
  }
  return chunks.join('\n\n').trim();
}
