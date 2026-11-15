/**
 * subagentWorkerTurnCore 单测：事件顺序、工具执行顺序、步预算强制收尾、取消。
 */

import {
  runWorkerTurn,
  type WorkerTurnEvent,
  type WorkerTurnHostBridge,
  type WorkerTurnModelStepResult,
  type WorkerTurnRequest,
  type WorkerTurnToolCall,
} from './subagentWorkerTurnCore';

/** 按脚本返回模型结果的宿主桥 */
function createScriptedBridge(script: WorkerTurnModelStepResult[]): {
  bridge: WorkerTurnHostBridge;
  toolCalls: string[];
  modelSteps: Array<{ step: number; forceTextOnly: boolean; activeToolNames: readonly string[] | null }>;
} {
  const toolCalls: string[] = [];
  const modelSteps: Array<{
    step: number;
    forceTextOnly: boolean;
    activeToolNames: readonly string[] | null;
  }> = [];
  let index = 0;
  return {
    toolCalls,
    modelSteps,
    bridge: {
      async modelStep(input) {
        modelSteps.push({
          step: input.step,
          forceTextOnly: input.forceTextOnly,
          activeToolNames: input.activeToolNames,
        });
        const next = script[index];
        index += 1;
        return next ?? { text: '完成', toolCalls: [] };
      },
      async executeTool(input) {
        toolCalls.push(input.call.name);
        return { output: `${input.call.name} ok` };
      },
    },
  };
}

/** 基础模型配置（测试桩，不发起真实请求） */
const TEST_MODEL_CONFIG = {
  runtimeConfig: {
    providerKey: 'test',
    accountId: 'test-account',
    modelId: 'test-model',
    modelRef: 'test/test-model',
    baseUrl: 'https://example.invalid/v1',
    apiKey: 'test-key',
    apiProtocol: 'openai-completions' as const,
    vendorId: 'test',
  },
  systemPrompt: '测试',
  toolDefinitions: [],
};

/** 基础请求 */
function baseRequest(): WorkerTurnRequest {
  return {
    messages: [{ role: 'user', content: '实现登录' }],
    maxSteps: 6,
    toolNames: ['read', 'edit'],
    model: TEST_MODEL_CONFIG,
  };
}

describe('runWorkerTurn', () => {
  it('无工具调用：单步结束，事件顺序完整', async () => {
    const { bridge } = createScriptedBridge([{ text: '直接回答', toolCalls: [] }]);
    const events: WorkerTurnEvent[] = [];
    const outcome = await runWorkerTurn({
      request: baseRequest(),
      bridge,
      emit: (event) => events.push(event),
      signal: new AbortController().signal,
    });
    expect(outcome).toEqual({ status: 'done', steps: 1, text: '直接回答' });
    expect(events.map((event) => event.type)).toEqual([
      'turn-start',
      'step-start',
      'step-end',
      'turn-end',
    ]);
  });

  it('工具调用按顺序执行，下一步消息携带工具结果', async () => {
    const calls: WorkerTurnToolCall[] = [
      { id: 'c1', name: 'read', args: { path: 'a' } },
      { id: 'c2', name: 'edit', args: { path: 'a' } },
    ];
    const { bridge, toolCalls, modelSteps } = createScriptedBridge([
      { text: '先读后改', toolCalls: calls },
      { text: '完成', toolCalls: [] },
    ]);
    const events: WorkerTurnEvent[] = [];
    const seenMessages: number[] = [];
    const wrapped: WorkerTurnHostBridge = {
      modelStep(input) {
        seenMessages.push(input.messages.length);
        return bridge.modelStep(input);
      },
      executeTool: (input) => bridge.executeTool(input),
    };
    const outcome = await runWorkerTurn({
      request: baseRequest(),
      bridge: wrapped,
      emit: (event) => events.push(event),
      signal: new AbortController().signal,
    });
    expect(outcome.status).toBe('done');
    expect(toolCalls).toEqual(['read', 'edit']);
    expect(events.map((event) => event.type)).toEqual([
      'turn-start',
      'step-start',
      'step-end',
      'tool-start',
      'tool-end',
      'tool-start',
      'tool-end',
      'step-start',
      'step-end',
      'turn-end',
    ]);
    // info 第二步消息数：user + assistant + 2 条 tool 结果
    expect(seenMessages[1]).toBe(4);
    expect(modelSteps[1].activeToolNames).toEqual(['read', 'edit']);
  });

  it('工具结果携带 toModelOutput 时按模型视图回灌下一步消息', async () => {
    const captured: unknown[][] = [];
    let index = 0;
    const bridge: WorkerTurnHostBridge = {
      async modelStep(input) {
        captured.push([...input.messages]);
        index += 1;
        return index === 1
          ? { text: '', toolCalls: [{ id: 'c1', name: 'read', args: { path: 'a' } }] }
          : { text: '完成', toolCalls: [] };
      },
      async executeTool() {
        return {
          output: '{"path":"a","content":"x"}',
          modelOutput: { type: 'text', value: 'a: x' },
        };
      },
    };
    const outcome = await runWorkerTurn({
      request: baseRequest(),
      bridge,
      emit: () => undefined,
      signal: new AbortController().signal,
    });
    expect(outcome.status).toBe('done');
    const toolMessage = captured[1].find(
      (message): message is { role: string; content: Array<{ output?: unknown }> } =>
        typeof message === 'object' &&
        message !== null &&
        (message as { role?: string }).role === 'tool',
    );
    expect(toolMessage?.content[0].output).toEqual({ type: 'text', value: 'a: x' });
  });

  it('步预算：最后一步强制纯文本（activeToolNames 为空且 forceTextOnly）', async () => {
    const { bridge, modelSteps } = createScriptedBridge([
      { text: 's1', toolCalls: [{ id: 't1', name: 'read', args: {} }] },
      { text: 's2', toolCalls: [{ id: 't2', name: 'read', args: {} }] },
    ]);
    const outcome = await runWorkerTurn({
      request: { ...baseRequest(), maxSteps: 2 },
      bridge,
      emit: () => undefined,
      signal: new AbortController().signal,
    });
    expect(outcome.status).toBe('budget-exhausted');
    expect(modelSteps[1]).toMatchObject({ forceTextOnly: true, activeToolNames: [] });
  });

  it('取消：abort 后返回 stopped，不再发起模型调用', async () => {
    const controller = new AbortController();
    const { bridge, modelSteps } = createScriptedBridge([
      { text: 's1', toolCalls: [{ id: 't1', name: 'read', args: {} }] },
      { text: 's2', toolCalls: [] },
    ]);
    const wrapped: WorkerTurnHostBridge = {
      modelStep(input) {
        return bridge.modelStep(input);
      },
      async executeTool(input) {
        controller.abort();
        return { output: `done ${input.call.name}` };
      },
    };
    const outcome = await runWorkerTurn({
      request: baseRequest(),
      bridge: wrapped,
      emit: () => undefined,
      signal: controller.signal,
    });
    expect(outcome.status).toBe('stopped');
    expect(modelSteps).toHaveLength(1);
  });

  it('模型增量与用量事件发生在 step-end 之前', async () => {
    const events: WorkerTurnEvent[] = [];
    const bridge: WorkerTurnHostBridge = {
      async modelStep(input) {
        input.onDelta({ type: 'text', text: '正文' });
        input.onDelta({ type: 'reasoning', text: '思考' });
        return {
          text: '正文',
          toolCalls: [],
          usage: { inputTokens: 3, outputTokens: 2, totalTokens: 5 },
        };
      },
      async executeTool() {
        return { output: '' };
      },
    };
    const outcome = await runWorkerTurn({
      request: baseRequest(),
      bridge,
      emit: (event) => events.push(event),
      signal: new AbortController().signal,
    });
    expect(outcome.status).toBe('done');
    expect(events.map((event) => event.type)).toEqual([
      'turn-start',
      'step-start',
      'text-delta',
      'reasoning-delta',
      'usage',
      'step-end',
      'turn-end',
    ]);
  });

  it('请求预算硬停：达到硬停线后不再发起模型调用', async () => {
    const { bridge, modelSteps } = createScriptedBridge([{ text: '不应调用', toolCalls: [] }]);
    const outcome = await runWorkerTurn({
      request: {
        ...baseRequest(),
        maxSteps: 5,
        requestBudget: { softBudget: 1, forceWrapUpAt: 2, hardStopAt: 3 },
        priorRequests: 3,
      },
      bridge,
      emit: () => undefined,
      signal: new AbortController().signal,
    });
    expect(outcome.status).toBe('budget-exhausted');
    expect(modelSteps).toHaveLength(0);
  });

  it('yield 工具执行后立即结束本轮，不再发起下一轮模型调用', async () => {
    const { bridge, modelSteps } = createScriptedBridge([
      { text: '提交产出', toolCalls: [{ id: 'y1', name: 'yield', args: { result: '完成' } }] },
      { text: '不应调用', toolCalls: [] },
    ]);
    const outcome = await runWorkerTurn({
      request: baseRequest(),
      bridge,
      emit: () => undefined,
      signal: new AbortController().signal,
    });
    expect(outcome.status).toBe('done');
    expect(modelSteps).toHaveLength(1);
  });

  it('非法 maxSteps 归一为 1（不会零步悬挂）', async () => {
    const { bridge } = createScriptedBridge([{ text: 'ok', toolCalls: [] }]);
    const outcome = await runWorkerTurn({
      request: { ...baseRequest(), maxSteps: 0 },
      bridge,
      emit: () => undefined,
      signal: new AbortController().signal,
    });
    expect(outcome.steps).toBe(1);
  });
});
