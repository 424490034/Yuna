/**
 * 标题副调用用量归因测试：purpose 标记、键稳定与重复结算去重。
 */
import type { IdeUsageEvent } from '../usageStatsService';
import {
  TITLE_SIDE_CHANNEL_CATEGORY,
  TITLE_USAGE_PURPOSE,
  buildTitleUsageEvent,
  buildTitleUsageKey,
  recordTitleUsageOnce,
  resetTitleUsageLedgerForTest,
} from '../titleUsageCore';

/** 构造标题用量输入 */
function makeInput(overrides: Partial<Parameters<typeof buildTitleUsageEvent>[0]> = {}) {
  return {
    threadId: 'thread-1',
    modelId: 'tiny-model',
    providerId: 'provider-a',
    userText: '帮我修复登录问题',
    assistantPreview: '好的，我先看下',
    usage: {
      inputTokens: 120,
      outputTokens: 8,
      totalTokens: 128,
      cachedTokens: 60,
      cachedWriteTokens: 4,
      reasoningTokens: 0,
    },
    at: 1000,
    ...overrides,
  };
}

describe('titleUsageCore', () => {
  beforeEach(() => {
    resetTitleUsageLedgerForTest();
  });

  it('标题用途归入 side channel 类别 title', () => {
    expect(TITLE_SIDE_CHANNEL_CATEGORY).toBe('title');
  });

  it('标题调用按 purpose=title 归因并携带会话与模型', () => {
    const event = buildTitleUsageEvent(makeInput());
    expect(event).toMatchObject({
      at: 1000,
      modelId: 'tiny-model',
      providerId: 'provider-a',
      threadId: 'thread-1',
      purpose: TITLE_USAGE_PURPOSE,
      input: 120,
      output: 8,
      cacheRead: 60,
      cacheWrite: 4,
    });
    expect(event?.usageKey?.startsWith(`${TITLE_USAGE_PURPOSE}:`)).toBe(true);
  });

  it('同会话同输入同模型的逻辑键稳定，跨会话/跨输入变化', () => {
    const base = buildTitleUsageKey(makeInput());
    expect(buildTitleUsageKey(makeInput())).toBe(base);
    expect(buildTitleUsageKey(makeInput({ threadId: 'thread-2' }))).not.toBe(base);
    expect(buildTitleUsageKey(makeInput({ userText: '另一件事' }))).not.toBe(base);
  });

  it('无有效用量时不入账', () => {
    expect(buildTitleUsageEvent(makeInput({ usage: null }))).toBeNull();
    expect(
      buildTitleUsageEvent(
        makeInput({
          usage: {
            inputTokens: 0,
            outputTokens: 0,
            totalTokens: 0,
            cachedTokens: 0,
            cachedWriteTokens: 0,
            reasoningTokens: 0,
          },
        }),
      ),
    ).toBeNull();
  });

  it('同一次标题请求重复结算只入账一次', () => {
    const events: IdeUsageEvent[] = [];
    expect(recordTitleUsageOnce(makeInput(), (event) => events.push(event))).toBe(true);
    expect(recordTitleUsageOnce(makeInput({ at: 2000 }), (event) => events.push(event))).toBe(false);
    expect(events).toHaveLength(1);
    expect(events[0]?.purpose).toBe(TITLE_USAGE_PURPOSE);
  });
});
