import type { ModelMessage } from 'ai';
import {
  IDE_CHAT_CONTINUATION_MAX,
  buildContinuationMessages,
} from '../chat/chatContinuationCore';
import {
  buildIdeThinkingProviderOptions,
  coerceIdeThinkingLevel,
} from '../chat/thinkingProviderOptionsCore';

describe('chatContinuationCore max_tokens 截断续写纯核心', () => {
  it('buildContinuationMessages 追加 assistant 产出与继续指令 user', () => {
    const history: ModelMessage[] = [
      { role: 'user', content: '写一篇长文' },
    ];
    const result = buildContinuationMessages(history, '已输出的前半段');
    // info 历史原样保留 + assistant 截断产出 + user 继续指令
    expect(result).toHaveLength(3);
    expect(result[0]).toEqual({ role: 'user', content: '写一篇长文' });
    expect(result[1]).toEqual({ role: 'assistant', content: '已输出的前半段' });
    expect(result[2].role).toBe('user');
    expect(typeof result[2].content).toBe('string');
    expect((result[2].content as string).length).toBeGreaterThan(0);
    // info 不修改输入数组
    expect(history).toHaveLength(1);
  });

  it('buildContinuationMessages 链式续写保留上一轮追加的消息', () => {
    const first = buildContinuationMessages(
      [{ role: 'user', content: 'q' }],
      'part1',
    );
    const second = buildContinuationMessages(first, 'part1part2');
    // info 首轮(3) + 上一轮产出(assistant=part1part2 覆盖全文) + 指令(user)
    expect(second).toHaveLength(5);
    expect(second[3]).toEqual({ role: 'assistant', content: 'part1part2' });
    expect(second[4].role).toBe('user');
  });

  it('IDE_CHAT_CONTINUATION_MAX 上限为 3', () => {
    expect(IDE_CHAT_CONTINUATION_MAX).toBe(3);
  });
});

describe('thinkingProviderOptionsCore thinking 档位映射纯核心', () => {
  it('coerceIdeThinkingLevel 非法值回退 medium', () => {
    expect(coerceIdeThinkingLevel(undefined)).toBe('medium');
    expect(coerceIdeThinkingLevel('bogus')).toBe('medium');
    expect(coerceIdeThinkingLevel(42)).toBe('medium');
    expect(coerceIdeThinkingLevel('off')).toBe('off');
    expect(coerceIdeThinkingLevel('max')).toBe('max');
  });

  it('off 档位不注入 providerOptions', () => {
    expect(
      buildIdeThinkingProviderOptions('off', 'anthropic-messages', 'claude-sonnet-4-5', 8192),
    ).toBeUndefined();
    expect(
      buildIdeThinkingProviderOptions('off', 'openai-completions', 'gpt-5', 8192),
    ).toBeUndefined();
  });

  it('Anthropic Claude 3.7/4.x 注入 thinking.budgetTokens', () => {
    const opts = buildIdeThinkingProviderOptions(
      'medium',
      'anthropic-messages',
      'claude-sonnet-4-5',
      8192,
    );
    expect(opts).toBeDefined();
    const thinking = (opts as { anthropic?: { thinking?: { type?: string; budgetTokens?: number } } })
      .anthropic?.thinking;
    expect(thinking?.type).toBe('enabled');
    expect(typeof thinking?.budgetTokens).toBe('number');
    expect(thinking!.budgetTokens!).toBeGreaterThanOrEqual(1024);
  });

  it('Anthropic Claude 4.6/4.7 adaptive thinking 不带 budgetTokens', () => {
    for (const modelId of ['claude-sonnet-4-6', 'claude-opus-4-7']) {
      const opts = buildIdeThinkingProviderOptions(
        'high',
        'anthropic-messages',
        modelId,
        8192,
      );
      const thinking = (
        opts as { anthropic?: { thinking?: { type?: string; budgetTokens?: number } } }
      ).anthropic?.thinking;
      expect(thinking?.type).toBe('enabled');
      expect(thinking?.budgetTokens).toBeUndefined();
    }
  });

  it('Gemini 注入 thinkingConfig（thinkingBudget + includeThoughts）', () => {
    const opts = buildIdeThinkingProviderOptions(
      'high',
      'google-gemini',
      'gemini-2.5-pro',
      32768,
    );
    const cfg = (
      opts as {
        google?: {
          thinkingConfig?: { thinkingBudget?: number; includeThoughts?: boolean };
        };
      }
    ).google?.thinkingConfig;
    expect(typeof cfg?.thinkingBudget).toBe('number');
    expect(cfg?.thinkingBudget).toBeGreaterThanOrEqual(1024);
    expect(cfg?.includeThoughts).toBe(true);
  });

  it('OpenAI 兼容协议注入 reasoningEffort（max 保守映射 high）', () => {
    for (const [level, expected] of [
      ['low', 'low'],
      ['medium', 'medium'],
      ['high', 'high'],
      ['max', 'high'],
    ] as const) {
      const opts = buildIdeThinkingProviderOptions(
        level,
        'openai-completions',
        'gpt-5',
        8192,
      );
      const effort = (opts as { openai?: { reasoningEffort?: string } }).openai
        ?.reasoningEffort;
      expect(effort).toBe(expected);
    }
  });
});
