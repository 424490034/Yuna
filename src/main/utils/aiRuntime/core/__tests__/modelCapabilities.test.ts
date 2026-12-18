/**
 * modelCapabilities 测试 — 思考占位回传能力位（requiresThinkingPresence）
 */
import { resolveModelCapabilities } from '../modelCapabilities';

describe('requiresThinkingPresence 能力位', () => {
  it('deepseek 系模型声明该位（官方 Anthropic 兼容端点严格校验当前轮思考块存在性）', () => {
    expect(resolveModelCapabilities('deepseek-chat', 'deepseek').requiresThinkingPresence).toBe(true);
    expect(resolveModelCapabilities('deepseek-v4', 'deepseek').requiresThinkingPresence).toBe(true);
    expect(resolveModelCapabilities('deepseek-reasoner', 'deepseek').requiresThinkingPresence).toBe(true);
    expect(resolveModelCapabilities('deepseek-r1', 'deepseek').requiresThinkingPresence).toBe(true);
  });

  it('deepseek 模型经代理路由（带厂商前缀 id）同样命中该位', () => {
    expect(resolveModelCapabilities('deepseek/deepseek-chat', 'custom').requiresThinkingPresence).toBe(true);
  });

  it('claude / gpt / gemini 等模型缺省不声明（不声明即缺省 false，行为不变）', () => {
    expect(resolveModelCapabilities('claude-sonnet-4-7', 'anthropic').requiresThinkingPresence).toBeUndefined();
    expect(resolveModelCapabilities('gpt-5', 'openai').requiresThinkingPresence).toBeUndefined();
    expect(resolveModelCapabilities('gemini-3-pro', 'google').requiresThinkingPresence).toBeUndefined();
  });

  it('声明该位不影响 deepseek 模型其余既有能力位', () => {
    const caps = resolveModelCapabilities('deepseek-chat', 'deepseek');
    expect(caps.requiresReasoningContentForToolCalls).toBe(true);
    expect(caps.requiresReasoningContentForAllAssistantTurns).toBe(true);
    expect(caps.contextWindow).toBe(128_000);
  });

  it('声明该位不影响 claude 模型既有能力位', () => {
    const caps = resolveModelCapabilities('claude-sonnet-4-7', 'anthropic');
    expect(caps.contextWindow).toBe(200_000);
    expect(caps.supportsVision).toBe(true);
  });
});

describe('deepseek-v4 系列能力口径', () => {
  it('deepseek-v4 系列声明 1M 窗口与视觉输入能力', () => {
    const caps = resolveModelCapabilities('deepseek-v4.1-flash', 'custom', 'openai-completions');
    expect(caps.contextWindow).toBe(1_048_576);
    expect(caps.supportsVision).toBe(true);
    expect(caps.supportsReasoning).toBe(true);
    expect(caps.requiresReasoningContentForToolCalls).toBe(true);
    expect(caps.requiresThinkingPresence).toBe(true);
  });
});

describe('GLM-5.2/5.3 上下文窗口口径', () => {
  it('glm-5.2/5.3 系列为 1M（与共享窗口表一致，早于通用 glm-5 规则命中）', () => {
    expect(resolveModelCapabilities('glm-5.3', 'zai').contextWindow).toBe(1_000_000);
    expect(resolveModelCapabilities('glm-5.3-flash', 'zhipu').contextWindow).toBe(1_000_000);
    expect(resolveModelCapabilities('glm-5.2', 'custom').contextWindow).toBe(1_000_000);
    expect(resolveModelCapabilities('glm-5.2-flash', 'custom').contextWindow).toBe(1_000_000);
  });

  it('其余 glm-5/glm-4 仍按 128k 处理', () => {
    expect(resolveModelCapabilities('glm-5', 'zai').contextWindow).toBe(128_000);
    expect(resolveModelCapabilities('glm-5.1', 'custom').contextWindow).toBe(128_000);
    expect(resolveModelCapabilities('glm-4-plus', 'zhipu').contextWindow).toBe(128_000);
  });
});
