/**
 * @jest-environment node
 */
// info 思考环护栏分档与跨行短环阈值测试
import { detectExactSuffixCycle } from '../thinkingLoopCore';
import { resolveThinkingLoopGuardLevel } from '../thinkingLoopGuardLevelCore';

describe('resolveThinkingLoopGuardLevel 模型档位', () => {
  it('Anthropic/Claude 关闭护栏（正常推理不误杀）', () => {
    expect(resolveThinkingLoopGuardLevel({ providerKey: 'anthropic' })).toBe('off');
    expect(resolveThinkingLoopGuardLevel({ modelId: 'claude-sonnet-4-5' })).toBe('off');
  });

  it('DeepSeek / Gemini / Grok 启用语义档', () => {
    expect(resolveThinkingLoopGuardLevel({ providerKey: 'deepseek' })).toBe('semantic');
    expect(resolveThinkingLoopGuardLevel({ modelId: 'gemini-3-pro' })).toBe('semantic');
    expect(resolveThinkingLoopGuardLevel({ providerKey: 'xai', modelId: 'grok-4' })).toBe('semantic');
  });

  it('未登记模型回落 semantic 档（保持旧语义检测面）', () => {
    expect(resolveThinkingLoopGuardLevel({ providerKey: 'openai', modelId: 'gpt-5' })).toBe('semantic');
    expect(resolveThinkingLoopGuardLevel({ providerKey: 'qwen' })).toBe('semantic');
    expect(resolveThinkingLoopGuardLevel({ providerKey: 'glm' })).toBe('semantic');
    expect(resolveThinkingLoopGuardLevel({})).toBe('semantic');
  });
});

describe('跨行短环阈值', () => {
  it('短单元含换行时按长环字符量级判定（摘要态状态行不被误杀）', () => {
    const unit = `${'a'.repeat(44)}\n`;
    expect(detectExactSuffixCycle(unit.repeat(4))).toBeNull();
    expect(detectExactSuffixCycle(unit.repeat(30))).not.toBeNull();
  });

  it('短单元不含换行时保留 180 字符灵敏度', () => {
    expect(detectExactSuffixCycle('ab'.repeat(120))).not.toBeNull();
  });
});
