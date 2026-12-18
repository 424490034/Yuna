/**
 * ideModelCapabilitiesCore 纯核心用例：显式开关、发现元数据与模式推断的合并优先级。
 */
import { buildIdeModelCapabilities } from '../ideModelCapabilitiesCore';

describe('buildIdeModelCapabilities 能力合并', () => {
  it('deepseek-v4 默认按模式推断获得 1M 窗口与视觉能力', () => {
    const caps = buildIdeModelCapabilities({
      modelId: 'deepseek-v4.1-flash',
      vendorId: 'custom',
      apiProtocol: 'openai-completions',
    });
    expect(caps.contextWindow).toBe(1_048_576);
    expect(caps.supportsVision).toBe(true);
    expect(caps.supportsTools).toBe(true);
    expect(caps.supportsReasoning).toBe(true);
    expect(caps.requiresReasoningContentForToolCalls).toBe(true);
    expect(caps.requiresThinkingPresence).toBe(true);
  });

  it('显式多模态开关开启可覆盖未知模型的视觉判定', () => {
    const base = buildIdeModelCapabilities({
      modelId: 'unknown-custom-model',
      vendorId: 'custom',
      apiProtocol: 'openai-completions',
    });
    expect(base.supportsVision).toBe(false);
    const enabled = buildIdeModelCapabilities({
      modelId: 'unknown-custom-model',
      vendorId: 'custom',
      apiProtocol: 'openai-completions',
      visionOverride: { supportsVision: true },
    });
    expect(enabled.supportsVision).toBe(true);
  });

  it('已解析上下文窗口优先于发现元数据与模式推断', () => {
    const caps = buildIdeModelCapabilities({
      modelId: 'deepseek-v4.1-flash',
      vendorId: 'custom',
      apiProtocol: 'openai-completions',
      contextWindowTokens: 1_000_000,
      discoveredMetadata: { contextWindow: 512_000, supportsVision: false },
    });
    expect(caps.contextWindow).toBe(1_000_000);
    // info 发现元数据显式能力位优先于模式推断
    expect(caps.supportsVision).toBe(false);
  });

  it('发现元数据缺失能力位时保留模式推断结果', () => {
    const caps = buildIdeModelCapabilities({
      modelId: 'deepseek-v4.1-flash',
      vendorId: 'custom',
      apiProtocol: 'openai-completions',
      discoveredMetadata: { contextWindow: 512_000 },
    });
    expect(caps.contextWindow).toBe(512_000);
    expect(caps.supportsVision).toBe(true);
  });
});
