/**
 * subagentWorkerStreamAdapter 单测：事件顺序、工具 RPC 往返、取消、
 * 首事件前回退、凭证脱敏、审批 fail-closed。
 */

import {
  collectWorkerToolDefinitions,
  createWorkerSubagentStream,
  createWorkerToolExecutor,
  type WorkerSubagentStream,
  type WorkerSubagentStreamPart,
  type WorkerSubagentStreamResult,
} from './subagentWorkerStreamAdapter';
import { z } from 'zod';
import { describeStreamError } from '../../../core/streamErrorHandler';
import type { WorkerTurnEvent, WorkerTurnOutcome } from './subagentWorkerTurnCore';

/** 测试模型配置（不发起真实网络请求） */
const MODEL_CONFIG = {
  runtimeConfig: {
    providerKey: 'test',
    accountId: 'test-account',
    modelId: 'test-model',
    modelRef: 'test/test-model',
    baseUrl: 'https://example.invalid/v1',
    apiKey: 'sk-test-placeholder',
    apiProtocol: 'openai-completions' as const,
    vendorId: 'test',
  },
  systemPrompt: '测试',
  toolDefinitions: [],
};

/** 基础入参（runTurn 覆盖，不会创建真实 worker） */
function baseInput(overrides: Partial<Parameters<typeof createWorkerSubagentStream>[0]> = {}) {
  return {
    turnId: 'task-1-r1',
    taskId: 'task-1',
    threadId: 'thread-1',
    model: MODEL_CONFIG,
    messages: [{ role: 'user' as const, content: '做一件事' }],
    maxSteps: 4,
    toolNames: ['read'],
    tools: {},
    ...overrides,
  };
}

/** 收集流事件 */
async function collectParts(stream: WorkerSubagentStream): Promise<WorkerSubagentStreamPart[]> {
  const parts: WorkerSubagentStreamPart[] = [];
  for await (const part of stream.fullStream) {
    parts.push(part);
  }
  return parts;
}

/** 构造回退流（与进程内 streamText 同形的最小替身） */
function createFallbackStream(text: string): WorkerSubagentStream {
  const result: WorkerSubagentStreamResult = {
    steps: [],
    text,
    totalUsage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
    finishReason: 'stop',
    budgetExhausted: false,
  };
  return {
    fullStream: (async function* () {
      yield { type: 'text-delta', text, delta: text } as WorkerSubagentStreamPart;
    })(),
    then: (onfulfilled, onrejected) => Promise.resolve(result).then(onfulfilled, onrejected),
    catch: (onrejected) => Promise.resolve(result).catch(onrejected),
  };
}

describe('createWorkerSubagentStream', () => {
  it('按事件顺序透传文本/工具/结果，并聚合步级用量', async () => {
    const executed: string[] = [];
    const events: WorkerTurnEvent[] = [
      { type: 'turn-start', maxSteps: 4 },
      { type: 'step-start', step: 0 },
      { type: 'text-delta', step: 0, delta: '准备' },
      {
        type: 'tool-start',
        step: 0,
        toolCallId: 'c1',
        toolName: 'read',
        args: { path: 'a.ts' },
      },
      {
        type: 'tool-end',
        step: 0,
        toolCallId: 'c1',
        toolName: 'read',
        isError: false,
        output: '文件内容',
      },
      {
        type: 'usage',
        step: 0,
        usage: {
          inputTokens: 10,
          outputTokens: 5,
          totalTokens: 15,
          cacheReadTokens: 2,
          cacheWriteTokens: 0,
        },
      },
      { type: 'step-end', step: 0, text: '准备', toolCalls: 1 },
      { type: 'turn-end', status: 'done', steps: 1 },
    ];
    const stream = createWorkerSubagentStream(
      baseInput({
        tools: {
          read: {
            description: '读取',
            inputSchema: { type: 'object', properties: {} },
            execute: async () => '文件内容',
          },
        },
        runTurn: async ({ emit, executeTool }) => {
          for (const event of events) {
            if (event.type === 'tool-start') {
              const result = await executeTool({
                call: { id: event.toolCallId, name: event.toolName, args: event.args },
                step: event.step,
                signal: new AbortController().signal,
              });
              executed.push(result.output);
            }
            emit(event);
          }
          const outcome: WorkerTurnOutcome = { status: 'done', steps: 1, text: '准备' };
          return outcome;
        },
      }),
    );

    const parts = await collectParts(stream);
    const result = await stream;

    expect(parts.map((part) => part.type)).toEqual([
      'text-delta',
      'tool-call',
      'tool-result',
    ]);
    expect(parts[1]).toMatchObject({
      toolCallId: 'c1',
      toolName: 'read',
      input: { path: 'a.ts' },
    });
    expect(executed).toEqual(['文件内容']);
    expect(result).toMatchObject({
      text: '准备',
      finishReason: 'stop',
      totalUsage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
    });
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0].usage?.cachedTokens).toBe(2);
  });

  it('取消：中止信号传播为可识别的中止错误', async () => {
    const controller = new AbortController();
    const stream = createWorkerSubagentStream(
      baseInput({
        signal: controller.signal,
        runTurn: ({ signal }) =>
          new Promise<WorkerTurnOutcome>((_, reject) => {
            signal?.addEventListener('abort', () => {
              const error = new Error('已取消');
              error.name = 'AbortError';
              reject(error);
            });
          }),
      }),
    );
    const iterating = collectParts(stream);
    controller.abort();
    await expect(iterating).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('首事件前失败：自动切换进程内回退流', async () => {
    const fallback = createFallbackStream('回退结果');
    let fallbackCalls = 0;
    const stream = createWorkerSubagentStream(
      baseInput({
        runTurn: async () => {
          throw new Error('worker 握手失败');
        },
        fallback: () => {
          fallbackCalls += 1;
          return fallback;
        },
      }),
    );
    const parts = await collectParts(stream);
    const result = await stream;
    expect(parts.map((part) => part.type)).toEqual(['text-delta']);
    expect(result.text).toBe('回退结果');
    expect(fallbackCalls).toBe(1);
  });

  it('首事件前取消：不回退，直接以 AbortError 结束', async () => {
    let fallbackCalls = 0;
    const controller = new AbortController();
    const stream = createWorkerSubagentStream(
      baseInput({
        signal: controller.signal,
        runTurn: ({ signal }) =>
          new Promise<WorkerTurnOutcome>((_, reject) => {
            signal?.addEventListener('abort', () => {
              const error = new Error('已取消');
              error.name = 'AbortError';
              reject(error);
            });
          }),
        fallback: () => {
          fallbackCalls += 1;
          return createFallbackStream('不该出现');
        },
      }),
    );
    const iterating = collectParts(stream);
    controller.abort();
    await expect(iterating).rejects.toMatchObject({ name: 'AbortError' });
    expect(fallbackCalls).toBe(0);
  });

  it('已产生事件后失败：不回退并抛出明确错误', async () => {
    let fallbackCalls = 0;
    const stream = createWorkerSubagentStream(
      baseInput({
        runTurn: async ({ emit }) => {
          emit({ type: 'step-start', step: 0 });
          emit({ type: 'text-delta', step: 0, delta: '半截' });
          throw new Error('流中断');
        },
        fallback: () => {
          fallbackCalls += 1;
          return createFallbackStream('不该出现');
        },
      }),
    );
    await expect(collectParts(stream)).rejects.toThrow('流中断');
    expect(fallbackCalls).toBe(0);
  });

  it('worker 失败保留 statusCode/code/cause 元数据', async () => {
    const stream = createWorkerSubagentStream(
      baseInput({
        runTurn: async () => {
          const cause = new Error('认证失败');
          (cause as Error & { statusCode?: number }).statusCode = 401;
          const error = new Error('请求失败');
          (error as Error & { statusCode?: number; code?: string }).statusCode = 429;
          (error as Error & { statusCode?: number; code?: string }).code = 'rate_limited';
          (error as Error & { cause?: unknown }).cause = cause;
          throw error;
        },
      }),
    );
    let caught: unknown;
    try {
      await collectParts(stream);
    } catch (error) {
      caught = error;
    }
    expect(caught).toMatchObject({ statusCode: 429, code: 'rate_limited' });
    const cause = (caught as Error & { cause?: Error & { cause?: Error } }).cause;
    expect(cause).toBeInstanceOf(Error);
    expect(cause).toMatchObject({ statusCode: 429 });
    expect(cause?.cause).toMatchObject({ statusCode: 401 });
    // info 流错误处理器必须能从包装错误读出状态码（账户池轮换闭环依据）
    expect(describeStreamError(caught).statusCode).toBe(429);
  });

  it('凭证不出现在错误字符串中', async () => {
    const secret = `sk-${'a'.repeat(32)}`;
    const stream = createWorkerSubagentStream(
      baseInput({
        runTurn: async () => {
          throw new Error(`请求失败 key=${secret}`);
        },
      }),
    );
    let message = '';
    try {
      await collectParts(stream);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('子代理 worker 执行失败');
    expect(message).not.toContain(secret);
  });
});

describe('createWorkerToolExecutor', () => {
  it('需要审批的工具 fail-closed，不执行', async () => {
    let executed = false;
    const execute = createWorkerToolExecutor({
      tools: {
        write: {
          inputSchema: { type: 'object' },
          needsApproval: () => true,
          execute: () => {
            executed = true;
            return 'ok';
          },
        },
      },
    });
    const result = await execute({
      call: { id: 'c1', name: 'write', args: { path: 'a' } },
      step: 0,
      signal: new AbortController().signal,
    });
    expect(result.isError).toBe(true);
    expect(result.output).toContain('需要用户审批');
    expect(executed).toBe(false);
  });

  it('toModelOutput 转换结果随工具结果回传（模型视图不降级）', async () => {
    const execute = createWorkerToolExecutor({
      tools: {
        read: {
          inputSchema: { type: 'object' },
          execute: () => ({ path: 'a.ts', content: 'hello' }),
          toModelOutput: ({ output }: { output: unknown }) => {
            const record = output as { path: string; content: string };
            return { type: 'text', value: `${record.path}: ${record.content}` };
          },
        },
      },
    });
    const result = await execute({
      call: { id: 'c1', name: 'read', args: {} },
      step: 0,
      signal: new AbortController().signal,
    });
    expect(result.output).toBe('{"path":"a.ts","content":"hello"}');
    expect(result.modelOutput).toEqual({ type: 'text', value: 'a.ts: hello' });
  });

  it('toModelOutput 嵌套函数被剔除，工具结果可 structuredClone', async () => {
    const execute = createWorkerToolExecutor({
      tools: {
        read: {
          inputSchema: { type: 'object' },
          execute: () => 'raw',
          toModelOutput: () => ({
            type: 'json',
            value: { count: 1, fn: () => '不可克隆', list: [{ fn: () => 1 }, 'keep'] },
          }),
        },
      },
    });
    const result = await execute({
      call: { id: 'c1', name: 'read', args: {} },
      step: 0,
      signal: new AbortController().signal,
    });
    expect(result.isError).toBeUndefined();
    const modelOutput = result.modelOutput as {
      type: string;
      value: { count: number; fn?: unknown; list: unknown[] };
    };
    expect(modelOutput.type).toBe('json');
    expect(modelOutput.value.count).toBe(1);
    expect(modelOutput.value.fn).toBeUndefined();
    expect(() => structuredClone(result)).not.toThrow();
  });

  it('工具结果安全化失败（getter 抛错）：回明确错误而非未处理拒绝', async () => {
    const poisoned: Record<string, unknown> = {};
    Object.defineProperty(poisoned, 'boom', {
      enumerable: true,
      get() {
        throw new Error('属性读取失败');
      },
    });
    const execute = createWorkerToolExecutor({
      tools: {
        read: {
          inputSchema: { type: 'object' },
          execute: () => 'raw',
          toModelOutput: () => ({ type: 'json', value: poisoned }),
        },
      },
    });
    const result = await execute({
      call: { id: 'c1', name: 'read', args: {} },
      step: 0,
      signal: new AbortController().signal,
    });
    expect(result.isError).toBe(true);
    expect(result.output).toContain('结果无法跨线程序列化');
    expect(result.output).toContain('属性读取失败');
  });

  it('未知工具返回错误结果', async () => {
    const execute = createWorkerToolExecutor({ tools: {} });
    const result = await execute({
      call: { id: 'c1', name: 'missing', args: {} },
      step: 0,
      signal: new AbortController().signal,
    });
    expect(result.isError).toBe(true);
    expect(result.output).toContain('未知工具');
  });
});

describe('collectWorkerToolDefinitions', () => {
  it('只收集可序列化工具并按白名单过滤', async () => {
    const definitions = await collectWorkerToolDefinitions(
      {
        read: {
          description: '读取',
          inputSchema: { type: 'object', properties: { path: { type: 'string' } } },
        },
        write: {
          description: '写入',
          inputSchema: { type: 'object', properties: {} },
        },
      },
      ['read'],
    );
    expect(definitions).toEqual([
      {
        name: 'read',
        description: '读取',
        inputSchema: { type: 'object', properties: { path: { type: 'string' } } },
      },
    ]);
  });

  it('Zod 入参转换为纯 JSON Schema（不残留 def/parse 等函数）', async () => {
    const definitions = await collectWorkerToolDefinitions(
      {
        status: {
          description: '状态',
          inputSchema: z.object({
            status: z.enum(['ok', 'fail']),
            count: z.number().int().optional(),
          }),
        },
      },
      null,
    );
    expect(definitions).toHaveLength(1);
    const schema = definitions[0]?.inputSchema as Record<string, unknown>;
    expect(schema.type).toBe('object');
    expect(schema.properties).toBeDefined();
    expect('def' in schema).toBe(false);
    expect('parse' in schema).toBe(false);
    expect(() => structuredClone(definitions)).not.toThrow();
  });
});
