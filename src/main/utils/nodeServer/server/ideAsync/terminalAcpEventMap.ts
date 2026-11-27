// info 终端域 ACP 事件纯映射：更新流 + 终态 → chat 流事件（不持有窗口/审批副作用）

import type {
  AcpEventPayload,
  AcpPermissionOption,
  AcpToolCallContent,
} from '../../../../../shared/types/codeCliAcp';

import { readBashResultFieldsFromEvent } from './rpcProtocolCompatCore';

/** 映射所需回合状态（事件桥状态结构兼容本接口） */
export interface TerminalAcpEventMapState {
  // info 会话线程 id
  threadId: string;
  // info 累积正文（done 事件正文数据源）
  text: string;
  // info 用户中止标记（终态错误降级为 done）
  aborted: boolean;
  // info toolCallId 与工具名的对应关系（tool_result 名称来源）
  toolNames: Map<string, string>;
  // info 已推结果的 toolCallId（状态多次更新只推一次）
  settledTools: Set<string>;
}

/**
 * ACP 事件 → chat 流事件（纯映射）。
 * 只映射有 chat 等价语义的更新（正文/思考/工具）；plan/命令/配置类无对应渲染契约，保持丢弃。
 */
export function mapTerminalAcpEvent(
  state: TerminalAcpEventMapState,
  payload: AcpEventPayload,
): Record<string, unknown>[] {
  const update = payload.update;
  if (update) {
    switch (update.kind) {
      case 'message_delta':
        state.text += update.text;
        return [{ type: 'delta', threadId: state.threadId, text: update.text }];
      case 'thinking_delta':
        return [{ type: 'thinking_delta', threadId: state.threadId, text: update.text }];
      case 'tool_call': {
        const name = update.title || update.toolKind;
        state.toolNames.set(update.toolCallId, name);
        return [
          {
            type: 'tool_call',
            threadId: state.threadId,
            toolCallId: update.toolCallId,
            name,
            args: safeJson(update.rawInput),
          },
        ];
      }
      case 'tool_call_update': {
        if (state.settledTools.has(update.toolCallId)) {
          return [];
        }
        const status = update.status;
        if (status !== 'completed' && status !== 'failed') {
          return [];
        }
        state.settledTools.add(update.toolCallId);
        // info bash 增量字段透传：工具集返回 movedCwd/errexit 时随结果下发（旧来源缺省不写）
        const bashFields = readBashResultFieldsFromEvent(update.rawOutput);
        return [
          {
            type: 'tool_result',
            threadId: state.threadId,
            toolCallId: update.toolCallId,
            name: state.toolNames.get(update.toolCallId) ?? 'terminal-acp-tool',
            result: summarizeToolContent(update.content, update.rawOutput),
            success: status === 'completed',
            ...bashFields,
          },
        ];
      }
      default:
        return [];
    }
  }
  const life = payload.lifecycle;
  if (!life) {
    return [];
  }
  if (life.kind === 'turn_finished') {
    if (!state.aborted && life.error) {
      return [
        {
          type: 'error',
          threadId: state.threadId,
          message: `编码 CLI 回合失败：${life.error}`,
          errorCode: 'terminal-acp-turn-failed',
        },
      ];
    }
    return [{ type: 'done', threadId: state.threadId, text: state.text }];
  }
  if (life.kind === 'state_change' && life.state === 'error') {
    if (state.aborted) {
      return [{ type: 'done', threadId: state.threadId, text: state.text }];
    }
    return [
      {
        type: 'error',
        threadId: state.threadId,
        message: `编码 CLI 连接失败：${life.message ?? '未知错误'}`,
        errorCode: 'terminal-acp-session-error',
      },
    ];
  }
  return [];
}

/** 审批决定 → ACP 选项（优先一次性，其次始终） */
export function pickTerminalAcpPermissionOption(
  options: AcpPermissionOption[],
  approved: boolean,
): AcpPermissionOption | null {
  const preferred: AcpPermissionOption['kind'][] = approved
    ? ['allow_once', 'allow_always']
    : ['reject_once', 'reject_always'];
  for (const kind of preferred) {
    const hit = options.find((option) => option.kind === kind);
    if (hit) {
      return hit;
    }
  }
  return approved
    ? (options.find((option) => option.kind.startsWith('allow')) ?? null)
    : (options.find((option) => option.kind.startsWith('reject')) ?? null);
}

/** 工具结果摘要（content 文本/diff 标注；缺省回退原始输出 JSON） */
function summarizeToolContent(content: AcpToolCallContent[] | undefined, rawOutput: unknown): string {
  const texts: string[] = [];
  for (const block of content ?? []) {
    texts.push(block.type === 'content' ? block.text : `[diff] ${block.path}`);
  }
  if (texts.length > 0) {
    return texts.join('\n').slice(0, 3000);
  }
  if (rawOutput === undefined) {
    return '';
  }
  try {
    const text = JSON.stringify(rawOutput);
    return typeof text === 'string' ? text.slice(0, 3000) : '';
  } catch {
    return '';
  }
}

/** 工具入参 JSON（不可序列化回退空对象） */
function safeJson(value: unknown): string {
  if (value === undefined) {
    return '{}';
  }
  try {
    return JSON.stringify(value) ?? '{}';
  } catch {
    return '{}';
  }
}
