/**
 * turnPrimitives 原语契约测试（mock 'ai' SDK：流式请求聚合 + 工具调用分发）
 */

import { requestLlmTurn, executeToolCalls } from '../turnPrimitives';

// info mock 'ai' SDK：streamText 返回可编程的异步可迭代事件流
jest.mock('ai', () => {
  /** 可编程事件流（测试注入队列） */
  let scriptedEvents: Array<Record<string, unknown>> = [];
  /** 记录最近一次 streamText 入参（断言用） */
  let lastParams: Record<string, unknown> | null = null;
  return {
    /** 记录入参并返回 scripted 事件流 */
    streamText: (params: Record<string, unknown>) => {
      lastParams = params;
      return {
        // info text 聚合 promise（与真实 SDK 契约一致）
        text: Promise.resolve(
          scriptedEvents
            .filter((e) => e.type === 'text-delta')
            .map((e) => e.content as string)
            .join(''),
        ),
        textStream: (async function* () {
          for (const evt of scriptedEvents) {
            if (evt.type === 'text-delta') {
              yield evt.content as string;
            }
          }
        })(),
        // info 事件流：单轮聚合产出（GoalRunner 单请求形态）
        fullStream: (async function* () {
          for (const evt of scriptedEvents) {
            yield evt;
          }
        })(),
      };
    },
    /** 测试辅助：注入事件脚本 */
    __scriptEvents: (events: Array<Record<string, unknown>>) => {
      scriptedEvents = events;
    },
    /** 测试辅助：读取最近一次 streamText 入参 */
    __lastParams: () => lastParams,
    /** 测试辅助：重置脚本 */
    __reset: () => {
      scriptedEvents = [];
      lastParams = null;
    },
    tool: (def: unknown) => def,
    // info 生产链经 thinkingReplayGuard 包装模型；mock 透传恒等以保留被测行为
    wrapLanguageModel: (opts: { model: unknown }) => opts.model,
  };
});

/** mock 模块句柄（测试辅助函数访问用） */
// info 模型工厂与网络无关：本套件只验证流式聚合，注入空模型避免真实 provider 解析
jest.mock('../../core/modelFactory', () => ({
  createLanguageModel: jest.fn(() => ({})),
}));

const aiMock = jest.requireMock('ai') as {
  __scriptEvents: (events: Array<Record<string, unknown>>) => void;
  __lastParams: () => Record<string, unknown> | null;
  __reset: () => void;
};

describe('requestLlmTurn', () => {
  beforeEach(() => {
    aiMock.__reset();
  });

  it('聚合 text 与 token 计量', async () => {
    aiMock.__scriptEvents([
      { type: 'text-delta', text: '计划：' },
      { type: 'text-delta', text: '读取文件' },
      { type: 'finish', totalUsage: { inputTokens: 100, outputTokens: 50 } },
    ]);
    const result = await requestLlmTurn({
      config: { modelId: 'test-model' } as never,
      system: '系统提示',
      prompt: '目标原文',
    });
    expect(result.text).toBe('计划：读取文件');
    expect(result.toolCalls).toEqual([]);
    expect(result.tokensIn).toBe(100);
    expect(result.tokensOut).toBe(50);
  });

  it('onChunk 逐段回调', async () => {
    aiMock.__scriptEvents([
      { type: 'text-delta', text: 'a' },
      { type: 'text-delta', text: 'b' },
      { type: 'finish', usage: {} },
    ]);
    const chunks: string[] = [];
    await requestLlmTurn({
      config: { modelId: 'test-model' } as never,
      system: 's',
      prompt: 'p',
      onChunk: (c) => chunks.push(c),
    });
    expect(chunks).toEqual(['a', 'b']);
  });

  it('abort signal 透传给 streamText', async () => {
    aiMock.__scriptEvents([{ type: 'finish', usage: {} }]);
    const controller = new AbortController();
    await requestLlmTurn({
      config: { modelId: 'm' } as never,
      system: 's',
      prompt: 'p',
      signal: controller.signal,
    });
    const params = aiMock.__lastParams();
    expect(params?.abortSignal).toBe(controller.signal);
  });
});

describe('executeToolCalls', () => {
  it('顺序执行并收集结果', async () => {
    const order: string[] = [];
    const results = await executeToolCalls({
      toolSet: {
        read_file: {
          execute: async () => {
            order.push('read');
            return '文件内容';
          },
        },
        shell: {
          execute: async () => {
            order.push('shell');
            return '命令输出';
          },
        },
      },
      calls: [
        { name: 'read_file', input: { path: 'a.ts' } },
        { name: 'shell', input: { cmd: 'ls' } },
      ],
    });
    expect(order).toEqual(['read', 'shell']);
    expect(results).toEqual([
      { name: 'read_file', ok: true, result: '文件内容' },
      { name: 'shell', ok: true, result: '命令输出' },
    ]);
  });

  it('gate reject 短路不执行', async () => {
    let executed = false;
    const results = await executeToolCalls({
      toolSet: {
        write_file: {
          execute: async () => {
            executed = true;
            return 'done';
          },
        },
      },
      calls: [{ name: 'write_file', input: {} }],
      gate: () => ({ action: 'reject', reason: '后台目标不开放写工具' }),
    });
    expect(executed).toBe(false);
    expect(results[0].ok).toBe(false);
    expect(results[0].result).toContain('后台目标不开放写工具');
  });

  it('单调用异常不中断批次', async () => {
    const results = await executeToolCalls({
      toolSet: {
        bad: {
          execute: async () => {
            throw new Error('boom');
          },
        },
        good: { execute: async () => 'ok' },
      },
      calls: [
        { name: 'bad', input: {} },
        { name: 'good', input: {} },
      ],
    });
    expect(results[0].ok).toBe(false);
    expect(results[0].result).toContain('boom');
    expect(results[1].ok).toBe(true);
    expect(results[1].result).toBe('ok');
  });

  it('未知工具返回失败结果', async () => {
    const results = await executeToolCalls({
      toolSet: {},
      calls: [{ name: 'ghost', input: {} }],
    });
    expect(results[0].ok).toBe(false);
    expect(results[0].result).toContain('未知工具');
  });
});
