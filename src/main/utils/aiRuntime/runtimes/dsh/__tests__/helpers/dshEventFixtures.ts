// dsh 运行时测试公共夹具：0.3 会话事件与实时助手流帧的构造辅助
import type { AssistantStreamFrame } from '@deepseek-ai/dsh-agent';
import type { ContentBlock, StreamChunk, TokenUsage } from '@deepseek-ai/dsh-llm';
import type { SessionEvent, SessionEventMap } from '@deepseek-ai/dsh-session';

// 构造 SessionEvent 信封（测试内不校验联合的 surface 元数据）
export function dshEvent(type: string, data: unknown, seq = 1): SessionEvent {
  return { type, seq, time: 1_700_000_000_000, data } as unknown as SessionEvent;
}

// 构造实时助手流 start 帧
export function dshStreamStart(attemptId: string, turn: number, step: number, revision = 1): AssistantStreamFrame {
  return { type: 'start', attemptId, revision, turn, step } as unknown as AssistantStreamFrame;
}

// 构造实时助手流 chunk 帧
export function dshStreamChunk(
  attemptId: string,
  index: number,
  chunk: StreamChunk,
  revision = 1,
): AssistantStreamFrame {
  return {
    type: 'chunk',
    attemptId,
    revision,
    index,
    time: 1_700_000_000_000 + index,
    chunk,
  } as unknown as AssistantStreamFrame;
}

// 构造实时助手流 end 帧
export function dshStreamEnd(
  attemptId: string,
  outcome:
    | { kind: 'committed'; eventType: 'assistant/message' | 'assistant/attempt'; seq: number }
    | { kind: 'abandoned' },
  revision = 1,
): AssistantStreamFrame {
  return { type: 'end', attemptId, revision, index: 1, outcome } as unknown as AssistantStreamFrame;
}

// 构造 assistant/message 事件数据
export function dshAssistantMessageData(input: {
  turn: number;
  step: number;
  content: readonly ContentBlock[];
  usage?: TokenUsage;
  model?: string;
  provider?: string;
  id?: string;
}): SessionEventMap['assistant/message'] {
  return {
    turn: input.turn,
    step: input.step,
    message: {
      id: input.id ?? 'assistant-msg-1',
      role: 'assistant',
      content: input.content,
      source: { kind: 'model', provider: input.provider ?? 'test-provider', model: input.model ?? 'test-model' },
    },
    stream: [],
    ...(input.usage ? { usage: input.usage } : {}),
  } as unknown as SessionEventMap['assistant/message'];
}

// 构造 tool/call 事件数据
export function dshToolCallData(input: {
  callId: string;
  name?: string;
  arguments?: string;
  turn?: number;
  step?: number;
}): SessionEventMap['tool/call'] {
  return {
    turn: input.turn ?? 1,
    step: input.step ?? 1,
    callId: input.callId,
    name: input.name ?? 'bash',
    arguments: input.arguments ?? '{}',
  } as unknown as SessionEventMap['tool/call'];
}

// 构造 tool/result 事件数据（0.3 起消息直接携带调用身份与错误标记）
export function dshToolResultData(input: {
  toolCallId: string;
  content: readonly ContentBlock[];
  isError?: boolean;
  error?: { name: string; code: string; reason?: string };
  turn?: number;
  step?: number;
}): SessionEventMap['tool/result'] {
  return {
    turn: input.turn ?? 1,
    step: input.step ?? 1,
    message: {
      id: `tool-msg-${input.toolCallId}`,
      role: 'tool',
      content: input.content,
      source: { kind: 'tool', callId: input.toolCallId },
      toolCallId: input.toolCallId,
      ...(input.isError ? { isError: true } : {}),
    },
    ...(input.error ? { error: input.error } : {}),
  } as unknown as SessionEventMap['tool/result'];
}
