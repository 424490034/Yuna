/**
 * @jest-environment node
 */
// info outputBudgetCore 单元测试：窗口拟合、锚点计数、memo、OpenRouter 省略
import {
  MIN_FITTED_OUTPUT_TOKENS,
  OUTPUT_FIT_HEADWAY_TOKENS,
  countContextOverrun,
  countPromptTokens,
  fitOutputTokensToContextWindow,
  type OutputBudgetModel,
  type OutputBudgetPrompt,
  type TokenCounter,
} from '../outputBudgetCore';

// info 计数桩：片段按字符数、消息按 10 token 计
function makeCounter(): TokenCounter & { tokensCalls: number } {
  const counter = {
    tokensCalls: 0,
    countTokens(fragments: readonly string[]): number {
      counter.tokensCalls++;
      return fragments.reduce((sum, fragment) => sum + fragment.length, 0);
    },
    countMessages(messages: readonly unknown[]): number {
      return messages.length * 10;
    },
    countMessage(): number {
      return 10;
    },
  };
  return counter;
}

describe('countPromptTokens', () => {
  it('无锚时全量本地计数并上浮 1/10', () => {
    const counter = makeCounter();
    const prompt: OutputBudgetPrompt = { messages: [1, 2, 3] };
    expect(countPromptTokens(prompt, counter)).toBe(33);
  });

  it('有锚时取「锚 tokens + 尾段本地计数」', () => {
    const counter = makeCounter();
    const prompt: OutputBudgetPrompt = { messages: [1, 2, 3], usageAnchor: { index: -1, tokens: 100 } };
    expect(countPromptTokens(prompt, counter)).toBe(133);
  });
});

describe('fitOutputTokensToContextWindow', () => {
  const baseModel: OutputBudgetModel = { maxTokens: 1000, contextWindow: 100_000 };

  it('剩余空间足够时保持原上限', () => {
    const counter = makeCounter();
    expect(
      fitOutputTokensToContextWindow(baseModel, { messages: [] }, 1000, counter),
    ).toBe(1000);
  });

  it('越窗时压到「窗口 − prompt − 头寸」，不低于下限', () => {
    const counter = makeCounter();
    const prompt: OutputBudgetPrompt = { messages: new Array(100).fill(0) };
    // info prompt = 1000 → 上浮 1100；room = 1300 - 1100 - 64 = 136 → 下限 1024
    const fitted = fitOutputTokensToContextWindow({ maxTokens: 1000, contextWindow: 1300 }, prompt, 1000, counter);
    expect(fitted).toBe(MIN_FITTED_OUTPUT_TOKENS);
    expect(OUTPUT_FIT_HEADWAY_TOKENS).toBe(64);
  });

  it('room 高于下限时返回精确 room', () => {
    const counter = makeCounter();
    const prompt: OutputBudgetPrompt = { messages: new Array(10).fill(0) };
    // info prompt = 100 → 上浮 110；room = 5000 - 110 - 64 = 4826
    const fitted = fitOutputTokensToContextWindow({ maxTokens: 10_000, contextWindow: 5000 }, prompt, 10_000, counter);
    expect(fitted).toBe(4826);
  });

  it('宿主在窗口处停止生成时不拟合（stopsOutputAtContextWindow）', () => {
    const counter = makeCounter();
    const fitted = fitOutputTokensToContextWindow(
      { maxTokens: 1000, contextWindow: 500, stopsOutputAtContextWindow: true },
      { messages: new Array(100).fill(0) },
      1000,
      counter,
    );
    expect(fitted).toBe(1000);
  });

  it('OpenRouter 未给 cap 时省略（返回 undefined）', () => {
    const counter = makeCounter();
    const fitted = fitOutputTokensToContextWindow(
      { maxTokens: 500, contextWindow: 1000, isOpenRouterHost: true, alwaysSendMaxTokens: false },
      { messages: [] },
      undefined,
      counter,
    );
    expect(fitted).toBeUndefined();
  });

  it('framing 计数按数组身份 memo', () => {
    const counter = makeCounter();
    const tools = [{ name: 'read', description: 'read a file', parameters: {} }];
    const prompt: OutputBudgetPrompt = { messages: [], tools };
    fitOutputTokensToContextWindow(baseModel, prompt, 1000, counter);
    const first = counter.tokensCalls;
    fitOutputTokensToContextWindow(baseModel, prompt, 1000, counter);
    expect(counter.tokensCalls).toBe(first);
  });

  it('未声明窗口时保持原上限', () => {
    const counter = makeCounter();
    expect(
      fitOutputTokensToContextWindow({ maxTokens: 1000, contextWindow: 0 }, { messages: [] }, 1000, counter),
    ).toBe(1000);
  });
});

describe('countContextOverrun', () => {
  it('明确超窗时返回计数（窗口 − 头寸 − 最小输出为预算）', () => {
    const counter = makeCounter();
    const prompt: OutputBudgetPrompt = { messages: new Array(892).fill(0) };
    expect(countContextOverrun(10_000, prompt, counter)).toBe(8_920);
  });

  it('未超窗或窗口未知返回 undefined', () => {
    const counter = makeCounter();
    expect(countContextOverrun(10_000, { messages: new Array(100).fill(0) }, counter)).toBeUndefined();
    expect(countContextOverrun(0, { messages: new Array(100).fill(0) }, counter)).toBeUndefined();
  });

  it('计数在越过预算处停止（不遍历剩余消息）', () => {
    const counter = makeCounter();
    const prompt: OutputBudgetPrompt = { messages: new Array(10_000).fill(0) };
    expect(countContextOverrun(10_000, prompt, counter)).toBe(8_920);
  });
});
