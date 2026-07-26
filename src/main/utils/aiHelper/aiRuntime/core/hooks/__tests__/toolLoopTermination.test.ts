/**
 * @jest-environment node
 */
// info toolLoopTermination 单元测试
// info 覆盖终端失败检测、上限触发、steer-yield 优先、追踪器等场景

import type { StepResult, ToolSet } from 'ai';

import { markTrustedLocalToolTerminalFailure } from '../localToolTerminalOutcome';
import {
  createToolCallLimitStopCondition,
  createToolLoopTerminationTracker,
  getLastTerminalToolFailure,
  resolveToolLoopTerminalError,
  stopOnTerminalToolFailure,
  ToolLoopTerminalError,
  trackSteerYieldStopCondition,
} from '../toolLoopTermination';

// info 工具结果覆盖选项
type ToolResultOverrides = {
  toolName?: string;
  input?: unknown;
  providerExecuted?: boolean;
};

// info 构建测试用 steps
function makeSteps(
  outputs: unknown[],
  count = 1,
  {
    toolName = 'local_lookup',
    input = {},
    providerExecuted,
  }: ToolResultOverrides = {},
): Array<StepResult<ToolSet>> {
  return Array.from({ length: count }, (_, index) =>
    ({
      toolResults:
        index === count - 1
          ? outputs.map((output) => ({
              type: 'tool-result',
              toolCallId: 'tc-1',
              toolName,
              input,
              output,
              providerExecuted,
            }))
          : [],
    }) as never,
  );
}

// info 构建终端失败输出
function terminalFailure() {
  return {
    error: 'raw failure',
    retryable: false,
    terminal: true,
    userMessage: 'Check the network connection.',
    i18nKey: 'web_lookup_network_error',
  };
}

// info 测试套件
describe('tool-loop termination', () => {
  // info 携带可信品牌标记的终端失败触发停止
  it('携带可信品牌标记的终端失败触发停止', async () => {
    const output = markTrustedLocalToolTerminalFailure(terminalFailure());
    const steps = makeSteps([output]);

    expect(getLastTerminalToolFailure(steps)).toEqual({
      error: 'raw failure',
      userMessage: 'Check the network connection.',
      i18nKey: 'web_lookup_network_error',
    });
    expect(await stopOnTerminalToolFailure({ steps })).toBe(true);
    expect(
      resolveToolLoopTerminalError({ steps, stopWhen: undefined }),
    ).toMatchObject({
      message: 'Check the network connection.',
      i18nKey: 'web_lookup_network_error',
    });
  });

  // info 外部工具返回相同 JSON 形态时不被信任
  it('外部工具返回相同 JSON 形态时不被信任', async () => {
    const steps = makeSteps([terminalFailure()], 1, {
      toolName: 'mcp__server__lookup',
      input: {},
    });

    expect(getLastTerminalToolFailure(steps)).toBeUndefined();
    expect(await stopOnTerminalToolFailure({ steps })).toBe(false);
  });

  // info providerExecuted 结果即使已品牌标记也跳过
  it('providerExecuted 结果即使已品牌标记也跳过', () => {
    const output = markTrustedLocalToolTerminalFailure(terminalFailure());

    expect(
      getLastTerminalToolFailure(
        makeSteps([output], 1, { providerExecuted: true }),
      ),
    ).toBeUndefined();
  });

  // info 可重试错误（retryable: true）不被标记也不停止
  it('可重试错误（retryable: true）不被标记也不停止', async () => {
    const output = markTrustedLocalToolTerminalFailure({
      error: 'upstream 503',
      retryable: true,
    });
    const steps = makeSteps([output]);

    expect(getLastTerminalToolFailure(steps)).toBeUndefined();
    expect(await stopOnTerminalToolFailure({ steps })).toBe(false);
  });

  // info 触发的上限转为显式错误
  it('触发的上限转为显式错误', async () => {
    const steps = makeSteps([{ ok: true }], 3);
    const stopWhen = createToolCallLimitStopCondition(3);
    expect(await stopWhen({ steps })).toBe(true);

    expect(
      resolveToolLoopTerminalError({ steps, stopWhen }),
    ).toMatchObject({
      name: 'ToolLoopTerminalError',
      i18nKey: 'tool_call_limit_reached',
    });
  });

  // info 未触发的上限不报错（maxToolCalls=1 等待审批时不评估 stopWhen）
  it('未触发的上限不报错', () => {
    const steps = makeSteps([], 1);
    const stopWhen = createToolCallLimitStopCondition(1);

    // info AI SDK 在工具审批 pending 时不评估 stopWhen
    expect(
      resolveToolLoopTerminalError({ steps, stopWhen }),
    ).toBeUndefined();
  });

  // info 同一步上 steer 与 cap 同时触发时 steer 胜出
  it('同一 步上 steer 与 cap 同时触发时 steer 胜出', async () => {
    const steps = makeSteps([{ ok: true }], 3);
    const cap = createToolCallLimitStopCondition(3);
    const steer = trackSteerYieldStopCondition(() => true);
    const stopWhen = [cap, steer];
    await Promise.all(stopWhen.map((condition) => condition({ steps })));

    expect(
      resolveToolLoopTerminalError({ steps, stopWhen }),
    ).toBeUndefined();
  });

  // info 终端失败优先于 steer-yield
  it('终端失败优先于 steer-yield', async () => {
    const output = markTrustedLocalToolTerminalFailure(terminalFailure());
    const steps = makeSteps([output]);
    const steer = trackSteerYieldStopCondition(() => true);
    await steer({ steps });

    const err = resolveToolLoopTerminalError({ steps, stopWhen: steer });
    expect(err).toBeInstanceOf(ToolLoopTerminalError);
    expect(err?.message).toBe('Check the network connection.');
  });
});

// info 测试 createToolLoopTerminationTracker
describe('createToolLoopTerminationTracker', () => {
  // info 集成 trackToolCallLimit / resolveTerminalError
  it('集成 trackToolCallLimit / resolveTerminalError', async () => {
    const tracker = createToolLoopTerminationTracker();
    const stopWhen = tracker.trackToolCallLimit(2);
    const steps = makeSteps([{ ok: true }], 2);

    expect(await stopWhen({ steps })).toBe(true);
    const err = tracker.resolveTerminalError(steps, stopWhen);
    expect(err).toBeInstanceOf(ToolLoopTerminalError);
    expect(err?.i18nKey).toBe('tool_call_limit_reached');
  });

  // info trackSteerYield 让 cap 不报错
  it('trackSteerYield 让 cap 不报错', async () => {
    const tracker = createToolLoopTerminationTracker();
    const cap = tracker.trackToolCallLimit(2);
    const steer = tracker.trackSteerYield(() => true);
    const stopWhen = [cap, steer];
    const steps = makeSteps([{ ok: true }], 2);

    await Promise.all(stopWhen.map((c) => c({ steps })));

    expect(tracker.resolveTerminalError(steps, stopWhen)).toBeUndefined();
  });

  // info getLastFailure 提取终端失败
  it('getLastFailure 提取终端失败', () => {
    const tracker = createToolLoopTerminationTracker();
    const output = markTrustedLocalToolTerminalFailure(terminalFailure());
    const steps = makeSteps([output]);

    expect(tracker.getLastFailure(steps)).toMatchObject({
      error: 'raw failure',
    });
  });
});
