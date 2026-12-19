/**
 * 计量层三链路接入单测
 *
 * 覆盖：① 上下文估算 ② 输出预算拟合 ③ 计量条（同口径估算）三条链路统一走计量门面。
 */
import { estimateHistoryTokens, estimateTextTokens } from '../../../chat/chatContextCore';
import { fitRuntimeOutputTokens } from '../../../../core/outputBudgetWiring';
import { resolveIdeSendMaxOutputTokens } from '../../../chat/ideOutputBudgetCore';
import { countTokensSync } from '../tokenizerFacade';

/** 计量上下文（OpenAI 族，走本地精确层） */
const context = { modelId: 'gpt-4o' };

describe('三链路接入 · 上下文估算', () => {
  it('提供计量上下文时与门面计数一致', () => {
    const items = [{ role: 'user', content: 'hello metering world' }];
    const expected = countTokensSync({ modelId: 'gpt-4o', texts: ['hello metering world'] }).tokens;
    expect(estimateHistoryTokens(items, context)).toBe(expected);
  });

  it('提供计量上下文时文本估算与门面一致', () => {
    const text = 'single text probe';
    const expected = countTokensSync({ modelId: 'gpt-4o', texts: [text] }).tokens;
    expect(estimateTextTokens(text, context)).toBe(expected);
  });

  it('缺省上下文时保持字符级启发式（冷启动不高估）', () => {
    const text = 'x'.repeat(400);
    const estimate = estimateTextTokens(text);
    expect(estimate).toBe(100);
  });

  it('图片条目按目标 provider 的未知尺寸预算计入（OpenAI low 档）', () => {
    const items = [
      { role: 'user', content: '', parts: [{ kind: 'image_ref' }] },
    ];
    // info OpenAI low 未知尺寸 = ceil(256 patch × 1.2) = 308
    expect(estimateHistoryTokens(items, context)).toBe(308);
    // info 缺省计量上下文仍回退既有 256 固定档
    expect(estimateHistoryTokens(items)).toBe(256);
  });
});

describe('三链路接入 · 输出预算拟合', () => {
  it('提供模型 id 时按门面口径拟合（不超窗时原样返回）', () => {
    const fitted = fitRuntimeOutputTokens({
      contextWindow: 200_000,
      maxOutputTokens: 4096,
      maxTokens: 4096,
      modelId: 'gpt-4o',
      systemPrompt: 'system prompt text',
      messages: [{ role: 'user', content: 'hello' }],
    });
    expect(fitted).toBe(4096);
  });

  it('提供模型 id 时超窗场景下调输出上限', () => {
    const fitted = fitRuntimeOutputTokens({
      contextWindow: 2_000,
      maxOutputTokens: 8_192,
      maxTokens: 8_192,
      modelId: 'gpt-4o',
      systemPrompt: 'system prompt text',
      messages: [{ role: 'user', content: 'hello world' }],
    });
    expect(fitted).toBeLessThan(8_192);
    expect(fitted).toBeGreaterThanOrEqual(1024);
  });

  it('缺省模型 id 时保持既有字符级拟合口径', () => {
    const fitted = fitRuntimeOutputTokens({
      contextWindow: 2_000,
      maxOutputTokens: 8_192,
      maxTokens: 8_192,
      systemPrompt: 'system prompt text',
      messages: [{ role: 'user', content: 'hello world' }],
    });
    expect(fitted).toBeLessThan(8_192);
  });

  it('IDE 发送侧输出预算接受模型 id 并参与拟合', () => {
    const fitted = resolveIdeSendMaxOutputTokens({
      contextWindowTokens: 2_000,
      requestedMaxOutputTokens: 8_192,
      modelId: 'gpt-4o',
      systemPrompt: 'system prompt text',
      messages: [{ role: 'user', content: 'hello world' }],
    });
    expect(fitted).toBeLessThan(8_192);
  });
});
