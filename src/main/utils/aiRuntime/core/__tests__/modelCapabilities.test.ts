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
