// src/main/utils/aiRuntime/ide/__tests__/thinkingProviderOptionsCore.test.ts
import { buildIdeThinkingProviderOptions } from '../chat/thinkingProviderOptionsCore';

/** 窗口空间感知降级（windowInfo 齐备时） */
describe('buildIdeThinkingProviderOptions 窗口感知降级', () => {
  it('空间充足：行为与不传 windowInfo 一致', () => {
    const base = buildIdeThinkingProviderOptions(
      'high',
      'anthropic-messages',
      'claude-3-7-sonnet',
      8192,
    );
    const withWin = buildIdeThinkingProviderOptions(
      'high',
      'anthropic-messages',
      'claude-3-7-sonnet',
      8192,
      { contextWindow: 200_000, estimatedPromptTokens: 50_000 },
    );
    expect(withWin).toEqual(base);
  });

  it('空间不足：budget 压至 max(1024, space)（providerOptions 仍注入）', () => {
    // info space = 30000 - 14000 - 8192 = 7808：budget 超出时钳到该值，不足时保持原值
    const opts = buildIdeThinkingProviderOptions(
      'high',
      'anthropic-messages',
      'claude-3-7-sonnet',
      8192,
      { contextWindow: 30_000, estimatedPromptTokens: 14_000 },
    );
    expect(opts).toBeDefined();
    const thinking = (
      opts?.anthropic as { thinking?: { type?: string; budgetTokens?: number } }
    ).thinking;
    expect(thinking?.type).toBe('enabled');
    if (thinking?.budgetTokens !== undefined) {
      expect(thinking.budgetTokens).toBeLessThanOrEqual(7_808);
      expect(thinking.budgetTokens).toBeGreaterThanOrEqual(1024);
    }
  });

  it('space < 1024：返回 undefined（等效 off，thinking 关闭）', () => {
    const opts = buildIdeThinkingProviderOptions(
      'high',
      'anthropic-messages',
      'claude-3-7-sonnet',
      8192,
      { contextWindow: 16_000, estimatedPromptTokens: 15_500 },
    );
    expect(opts).toBeUndefined();
  });

  it('budget 型协议（google-gemini）同样受降级约束', () => {
    const opts = buildIdeThinkingProviderOptions(
      'high',
      'google-gemini',
      'gemini-2.5-pro',
      8192,
      { contextWindow: 16_000, estimatedPromptTokens: 15_500 },
    );
    expect(opts).toBeUndefined();
  });

  it('effort 型协议（openai-responses）空间枯竭时同样关闭', () => {
    const opts = buildIdeThinkingProviderOptions(
      'high',
      'openai-responses',
      'o4-mini',
      8192,
      { contextWindow: 16_000, estimatedPromptTokens: 15_500 },
    );
    expect(opts).toBeUndefined();
  });

  it('Gemini 3：按 thinkingLevel 档位注入（不再写 thinkingBudget）', () => {
    for (const [level, expected] of [
      ['low', 'low'],
      ['medium', 'medium'],
      ['high', 'high'],
      ['max', 'high'],
    ] as const) {
      const opts = buildIdeThinkingProviderOptions(
        level,
        'google-gemini',
        'gemini-3-pro',
        8192,
      );
      const thinkingConfig = (
        opts?.google as {
          thinkingConfig?: { thinkingLevel?: string; thinkingBudget?: number };
        }
      ).thinkingConfig;
      expect(thinkingConfig?.thinkingLevel).toBe(expected);
      expect(thinkingConfig?.thinkingBudget).toBeUndefined();
    }
  });

  it('Gemini 2.x：继续按 thinkingBudget 预算注入', () => {
    const opts = buildIdeThinkingProviderOptions(
      'high',
      'google-gemini',
      'gemini-2.5-pro',
      8192,
    );
    const thinkingConfig = (
      opts?.google as {
        thinkingConfig?: { thinkingLevel?: string; thinkingBudget?: number };
      }
    ).thinkingConfig;
    expect(thinkingConfig?.thinkingLevel).toBeUndefined();
    expect(thinkingConfig?.thinkingBudget).toBeDefined();
  });

  it('windowInfo 缺省：行为与引入前一致（budget 不受空间压档）', () => {
    const opts = buildIdeThinkingProviderOptions(
      'high',
      'anthropic-messages',
      'claude-3-7-sonnet',
      8192,
    );
    expect(opts).toBeDefined();
  });
});
