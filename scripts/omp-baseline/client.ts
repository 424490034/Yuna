/** 基线应用客户端：封装 CDP evaluate、yunaShell.invoke 与会话轮询。 */
import type { CdpClient } from './runtime';
import { poll, sleep } from './runtime';

/** 应用客户端。 */
export interface AppClient {
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
  readMessages: (threadId: string) => Promise<unknown[]>;
  sendAndWait: (args: SendAndWaitArgs) => Promise<string>;
}

/** 发送一轮并等待稳定回复。 */
export interface SendAndWaitArgs {
  threadId: string;
  prompt: string;
  mode?: string;
  timeoutMs?: number;
}

/** 判断未知值是否为普通对象。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 从结构化消息里展开可读文本。 */
function flattenText(value: unknown, output: string[] = []): string[] {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        flattenText(JSON.parse(trimmed) as unknown, output);
        return output;
      } catch {
        // 普通字符串保留原文。
      }
    }
    if (trimmed) {
      output.push(trimmed);
    }
    return output;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      flattenText(item, output);
    }
    return output;
  }
  if (!isRecord(value)) {
    return output;
  }
  for (const key of ['text', 'content', 'output', 'parts', 'result']) {
    if (key in value) {
      flattenText(value[key], output);
    }
  }
  return output;
}

/** 只提取 assistant 文本片段，避免工具结果干扰完成判定。 */
function textPartOnly(value: unknown, output: string[] = []): string[] {
  let current = value;
  if (typeof current === 'string') {
    const text = current;
    try {
      current = JSON.parse(text) as unknown;
    } catch {
      if (text.trim()) {
        output.push(text);
      }
      return output;
    }
  }
  if (Array.isArray(current)) {
    for (const item of current) {
      textPartOnly(item, output);
    }
    return output;
  }
  if (!isRecord(current)) {
    return output;
  }
  if (Array.isArray(current.parts)) {
    for (const part of current.parts) {
      if (isRecord(part) && part.type === 'text' && typeof part.text === 'string') {
        output.push(part.text);
      }
    }
  } else if (typeof current.text === 'string') {
    output.push(current.text);
  }
  return output;
}

/** 创建应用客户端。 */
export function createAppClient(args: { cdp: CdpClient; modelId: string }): AppClient {
  const evaluate = async (expression: string, timeoutMs = 60_000): Promise<unknown> => {
    const result = await args.cdp.call(
      'Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise: true },
      timeoutMs,
    );
    if (!isRecord(result) || !isRecord(result.result)) {
      return undefined;
    }
    if (result.exceptionDetails) {
      throw new Error(JSON.stringify(result.exceptionDetails).slice(0, 500));
    }
    return result.result.value;
  };
  const invoke = (channel: string, ...callArgs: unknown[]): Promise<unknown> =>
    evaluate(
      `window.yunaShell.invoke(${JSON.stringify(channel)}, ...${JSON.stringify(callArgs)})`,
      120_000,
    );
  const readMessages = async (threadId: string): Promise<unknown[]> => {
    const response = await invoke('threads:messages', threadId);
    return isRecord(response) && Array.isArray(response.messages) ? response.messages : [];
  };
  const readTextFrom = (messages: unknown[]): string[] =>
    messages
      .filter(isRecord)
      .filter((message) => message.role === 'assistant')
      .flatMap((message) => textPartOnly(message.content))
      .map((text) => text.trim())
      .filter(Boolean);
  const readLatencyIds = async (threadId: string): Promise<Set<string>> => {
    const response = await invoke('chat:latencyMetrics', { threadId, limit: 20 });
    if (!isRecord(response) || !Array.isArray(response.recent)) {
      return new Set();
    }
    return new Set(
      response.recent
        .filter(isRecord)
        .map((turn) => (typeof turn.turnId === 'string' ? turn.turnId : ''))
        .filter(Boolean),
    );
  };
  const sendAndWait = async (input: SendAndWaitArgs): Promise<string> => {
    const timeoutMs = input.timeoutMs ?? 240_000;
    const before = (await readMessages(input.threadId)).length;
    const beforeLatency = await readLatencyIds(input.threadId);
    const response = await invoke('chat:send', {
      threadId: input.threadId,
      text: input.prompt,
      mode: input.mode ?? 'agent',
      modelId: args.modelId,
      streamNonce: `omp-baseline-${Date.now()}`,
    });
    if (!isRecord(response) || response.ok !== true) {
      throw new Error(`chat:send 失败: ${JSON.stringify(response).slice(0, 300)}`);
    }
    let stable = '';
    let stableAt = Date.now();
    try {
      const state = await poll(
        async () => {
          const messages = await readMessages(input.threadId);
          const latest = readTextFrom(messages.slice(before)).at(-1) ?? '';
          if (latest !== stable) {
            stable = latest;
            stableAt = Date.now();
          }
          const latency = await readLatencyIds(input.threadId);
          const finished = [...latency].some((turnId) => !beforeLatency.has(turnId));
          const idleLongEnough = Boolean(stable) && Date.now() - stableAt >= 5000;
          return { latest, finished: finished || (idleLongEnough && messages.length > before) };
        },
        (value) => value.finished,
        timeoutMs,
        1000,
      );
      return state.latest;
    } catch (error) {
      // info 超时/异常时中止当前轮，避免残留 in-flight 阻塞后续场景
      await invoke('chat:abort', input.threadId).catch(() => undefined);
      await sleep(2000);
      throw error;
    }
  };
  return { invoke, readMessages, sendAndWait };
}
