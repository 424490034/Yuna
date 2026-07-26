/**
 * @jest-environment node
 */
// info Compose Hooks 单元测试
// info 覆盖 void 钩子串行、onError 投票、prepareStep 链式传递

import type { ModelMessage, StepResult, ToolSet } from 'ai';

import { composeHooks } from '../composeHooks';
import type {
  AgentLoopHooks,
  ErrorContext,
  ToolExecutionEndEvent,
  ToolExecutionStartEvent,
} from '../types';

// info 工具执行开始事件
const TOOL_START_EVENT: ToolExecutionStartEvent = {
  callId: 'c1',
  toolName: 't1',
  input: {},
  messages: [],
};

// info 工具执行结束事件
const TOOL_END_EVENT: ToolExecutionEndEvent = {
  ...TOOL_START_EVENT,
  durationMs: 1,
  toolOutput: { type: 'tool-result', output: 'ok' },
};

describe('composeHooks', () => {
  // info 零片段返回空钩子
  it('零片段返回空钩子', () => {
    expect(composeHooks([])).toEqual({});
  });

  // info 单片段原样返回
  it('单片段原样返回', () => {
    const onStart = jest.fn();
    const part: Partial<AgentLoopHooks> = { onStart };
    expect(composeHooks([part])).toBe(part);
  });

  describe('void 钩子', () => {
    // info 按声明顺序执行所有 void 钩子
    it('按声明顺序执行所有 void 钩子', async () => {
      const calls: string[] = [];
      const composed = composeHooks([
        { onStart: () => void calls.push('a') },
        { onStart: async () => void calls.push('b') },
        { onStart: () => void calls.push('c') },
      ]);
      await composed.onStart!();
      expect(calls).toEqual(['a', 'b', 'c']);
    });

    // info 跳过未定义 void 钩子的片段
    it('跳过未定义 void 钩子的片段', async () => {
      const a = jest.fn();
      const c = jest.fn();
      const composed = composeHooks([{ onFinish: a }, {}, { onFinish: c }]);
      await composed.onFinish!();
      expect(a).toHaveBeenCalledTimes(1);
      expect(c).toHaveBeenCalledTimes(1);
    });

    // info 无片段定义时返回 undefined
    it('无片段定义时返回 undefined', () => {
      const composed = composeHooks([
        { onStart: () => {} },
        { onFinish: () => {} },
      ]);
      expect(composed.onStepFinish).toBeUndefined();
    });

    // info 工具执行事件参数转发
    it('工具执行事件参数转发', async () => {
      const start1 = jest.fn();
      const start2 = jest.fn();
      const end1 = jest.fn();
      const composed = composeHooks([
        { onToolExecutionStart: start1, onToolExecutionEnd: end1 },
        { onToolExecutionStart: start2 },
      ]);
      await composed.onToolExecutionStart!(TOOL_START_EVENT);
      await composed.onToolExecutionEnd!(TOOL_END_EVENT);
      expect(start1).toHaveBeenCalledWith(TOOL_START_EVENT);
      expect(start2).toHaveBeenCalledWith(TOOL_START_EVENT);
      expect(end1).toHaveBeenCalledWith(TOOL_END_EVENT);
    });

    // info onStepFinish 参数转发
    it('onStepFinish 参数转发', async () => {
      const a = jest.fn();
      const b = jest.fn();
      const composed = composeHooks([
        { onStepFinish: a },
        { onStepFinish: b },
      ]);
      const step = { text: 'x' } as unknown as StepResult<ToolSet>;
      await composed.onStepFinish!(step);
      expect(a).toHaveBeenCalledWith(step);
      expect(b).toHaveBeenCalledWith(step);
    });

    // info 单个钩子抛出异常不影响后续
    it('单个钩子抛出异常不影响后续', async () => {
      const a = jest.fn(() => {
        throw new Error('boom');
      });
      const b = jest.fn();
      const composed = composeHooks([{ onFinish: a }, { onFinish: b }]);
      await composed.onFinish!();
      expect(a).toHaveBeenCalledTimes(1);
      expect(b).toHaveBeenCalledTimes(1);
    });
  });

  describe('onError', () => {
    // info 任一返回 retry 则整体 retry
    it('任一返回 retry 则整体 retry', async () => {
      const composed = composeHooks([
        { onError: () => 'abort' as const },
        { onError: () => 'retry' as const },
        { onError: () => 'abort' as const },
      ]);
      const ctx: ErrorContext = { error: new Error('x') };
      expect(await composed.onError!(ctx)).toBe('retry');
    });

    // info 无 retry 时默认 abort
    it('无 retry 时默认 abort', async () => {
      const composed = composeHooks([
        { onError: () => 'abort' as const },
        { onError: () => 'abort' as const },
      ]);
      const ctx: ErrorContext = { error: new Error('x') };
      expect(await composed.onError!(ctx)).toBe('abort');
    });

    // info retry 决策后仍执行所有片段
    it('retry 决策后仍执行所有片段', async () => {
      const a = jest.fn(() => 'retry' as const);
      const b = jest.fn(() => 'abort' as const);
      const composed = composeHooks([{ onError: a }, { onError: b }]);
      const ctx: ErrorContext = { error: new Error('x') };
      await composed.onError!(ctx);
      expect(a).toHaveBeenCalledTimes(1);
      expect(b).toHaveBeenCalledTimes(1);
    });

    // info 抛出异常的 onError 不影响后续
    it('抛出异常的 onError 不影响后续', async () => {
      const a = jest.fn(() => {
        throw new Error('boom');
      });
      const b = jest.fn(() => 'retry' as const);
      const composed = composeHooks([{ onError: a }, { onError: b }]);
      const ctx: ErrorContext = { error: new Error('x') };
      expect(await composed.onError!(ctx)).toBe('retry');
      expect(a).toHaveBeenCalledTimes(1);
      expect(b).toHaveBeenCalledTimes(1);
    });
  });

  describe('prepareStep', () => {
    const baseOptions = {
      stepNumber: 0,
      steps: [],
      messages: [{ role: 'user', content: 'hi' } as ModelMessage],
      model: { modelId: 'fake' } as never,
      experimental_context: undefined,
    };

    // info 单片段定义时保留
    it('单片段定义时保留', () => {
      const fn = jest.fn();
      const composed = composeHooks([{ prepareStep: fn }, {}]);
      expect(composed.prepareStep).toBe(fn);
    });

    // info 链式传递 - 每个片段看到前一个的修改
    it('链式传递 - 每个片段看到前一个的修改', async () => {
      const a = jest.fn(({ messages }) =>
        Promise.resolve({
          messages: [
            ...messages,
            { role: 'user', content: 'a' } as ModelMessage,
          ],
        }),
      );
      const b = jest.fn(({ messages }) =>
        Promise.resolve({
          messages: [
            ...messages,
            { role: 'user', content: 'b' } as ModelMessage,
          ],
        }),
      );
      const composed = composeHooks([{ prepareStep: a }, { prepareStep: b }]);
      const result = await composed.prepareStep!(baseOptions);
      const seenByB = b.mock.calls[0][0].messages;
      expect(seenByB.map((m: ModelMessage) => m.content)).toEqual([
        'hi',
        'a',
      ]);
      expect(
        (result?.messages ?? []).map((m: ModelMessage) => m.content),
      ).toEqual(['hi', 'a', 'b']);
    });

    // info 非 messages 键跨片段合并（后者优先）
    it('非 messages 键跨片段合并（后者优先）', async () => {
      const composed = composeHooks([
        {
          prepareStep: () =>
            Promise.resolve({ system: 'first', toolChoice: 'auto' as const }),
        },
        { prepareStep: () => Promise.resolve({ system: 'last' }) },
      ]);
      const result = await composed.prepareStep!(baseOptions);
      expect(result).toMatchObject({ system: 'last', toolChoice: 'auto' });
    });

    // info 无片段定义时返回 undefined
    it('无片段定义时返回 undefined', () => {
      const composed = composeHooks([
        { onStart: () => {} },
        { onFinish: () => {} },
      ]);
      expect(composed.prepareStep).toBeUndefined();
    });
  });
});
