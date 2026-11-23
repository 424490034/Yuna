/**
 * turnPrimitives 测试：maxSteps 多步循环入参透传 + toolResults 收集 + token 跨步累计
 */

// info 捕获 streamText 入参（验证 stopWhen/tools 注入）
const streamTextCalls: Array<Record<string, unknown>> = [];

jest.mock('ai', () => ({
  streamText: (input: Record<string, unknown>) => {
    streamTextCalls.push(input);
    // info 模拟多步流：步1 tool-call + tool-result + finish；步2 文本 + finish
    // info usage 形态为 AI SDK 嵌套结构（inputTokens 为对象含 noCache/cacheRead 明细）
    const parts = [
      { type: 'tool-call', toolName: 'read_file', input: { relPath: 'package.json' } },
      { type: 'tool-result', toolName: 'read_file', output: '{"name":"chiwan-web3"}' },
      {
        type: 'finish',
        totalUsage: {
          inputTokens: { total: 100, noCache: 47, cacheRead: 53 },
          outputTokens: { total: 20 },
        },
      },
      { type: 'text-delta', text: '项目名是 chiwan-web3 [[GOAL_COMPLETE]]' },
      {
        type: 'finish',
        totalUsage: {
          inputTokens: { total: 120, noCache: 60, cacheRead: 60 },
          outputTokens: { total: 30 },
        },
      },
    ];
    return {
      fullStream: (async function* () {
        for (const p of parts) {
          yield p;
        }
      })(),
    };
  },
  // info 生产链经 thinkingReplayGuard 包装模型；mock 透传恒等以保留被测行为
  wrapLanguageModel: (opts: { model: unknown }) => opts.model,
  stepCountIs: (n: number) => `stepCountIs(${n})`,
}));

// info 模型工厂与网络无关：本套件只验证多步聚合，注入空模型避免真实 provider 解析
jest.mock('../../../core/modelFactory', () => ({
  createLanguageModel: jest.fn(() => ({})),
}));

import { requestLlmTurn } from '../index';

describe('requestLlmTurn 多步循环', () => {
  it('maxSteps 透传 stopWhen，工具结果经 tool-result 部件收集', async () => {
    const result = await requestLlmTurn({
      config: { provider: 'custom' } as never,
      system: 's',
      prompt: 'p',
      tools: { read_file: {} },
      maxSteps: 8,
    });
    const call = streamTextCalls[streamTextCalls.length - 1];
    expect(call.stopWhen).toBe('stepCountIs(8)');
    expect(call.tools).toEqual({ read_file: {} });
    // info 多步工具结果收集（SDK 自动执行的产出）
    expect(result.toolResults).toEqual([
      { name: 'read_file', ok: true, result: '{"name":"chiwan-web3"}' },
    ]);
    expect(result.toolCalls).toEqual([
      { name: 'read_file', input: { relPath: 'package.json' } },
    ]);
    expect(result.text).toContain('[[GOAL_COMPLETE]]');
  });

  it('token 跨步累计且 input 按 noCache 计费口径扣减缓存命中；缺省单步不注入 stopWhen', async () => {
    const result = await requestLlmTurn({
      config: { provider: 'custom' } as never,
      system: 's',
      prompt: 'p',
    });
    const call = streamTextCalls[streamTextCalls.length - 1];
    expect(call.stopWhen).toBeUndefined();
    // info 两个 finish 的 noCache 明细累计：47+60（缓存命中 53+60 不计入全价口径）
    expect(result.tokensIn).toBe(107);
    expect(result.tokensOut).toBe(50);
  });
});
