/**
 * @jest-environment node
 */
/**
 * pluginModelRuntimeCore 单测：插件模型的多模态/上下文/思考/能力合并口径。
 */
import { resolvePluginModelRuntimeOverrides } from '../pluginModelRuntimeCore';

describe('resolvePluginModelRuntimeOverrides 插件模型运行时开关', () => {
  it('多模态显式开关优先于模型元数据（true 强制开启、false 强制关闭）', () => {
    const meta = { inputModalities: ['text'] };
    const enabled = resolvePluginModelRuntimeOverrides({
      entryId: 'plm-acme:m1',
      modelId: 'm1',
      snapshot: { models: { multimodalByModelId: { 'plm-acme:m1': true } } },
      meta,
    });
    expect(enabled.capabilities.supportsVision).toBe(true);

    const disabled = resolvePluginModelRuntimeOverrides({
      entryId: 'plm-acme:m1',
      modelId: 'm1',
      snapshot: { models: { multimodalByModelId: { 'plm-acme:m1': false } } },
      meta: { inputModalities: ['text', 'image'] },
    });
    expect(disabled.capabilities.supportsVision).toBe(false);
  });

  it('未显式开关时按模型 inputModalities 判定视觉能力', () => {
    const vision = resolvePluginModelRuntimeOverrides({
      entryId: 'plm-acme:m1',
      modelId: 'm1',
      meta: { inputModalities: ['text', 'image'] },
    });
    expect(vision.capabilities.supportsVision).toBe(true);
    const textOnly = resolvePluginModelRuntimeOverrides({
      entryId: 'plm-acme:m2',
      modelId: 'm2',
      meta: { inputModalities: ['text'] },
    });
    expect(textOnly.capabilities.supportsVision).toBe(false);
  });

  it('更大上下文开启时窗口至少 1M，关闭时保留插件元数据窗口', () => {
    const base = resolvePluginModelRuntimeOverrides({
      entryId: 'plm-acme:m1',
      modelId: 'm1',
      meta: { contextWindowTokens: 128_000 },
    });
    expect(base.contextWindowTokens).toBe(128_000);
    expect(base.capabilities.contextWindow).toBe(128_000);

    const expanded = resolvePluginModelRuntimeOverrides({
      entryId: 'plm-acme:m1',
      modelId: 'm1',
      snapshot: { models: { maxContextByModelId: { 'plm-acme:m1': true } } },
      meta: { contextWindowTokens: 128_000 },
    });
    expect(expanded.contextWindowTokens).toBe(1_000_000);
    expect(expanded.capabilities.contextWindow).toBe(1_000_000);

    const expandedWithoutMeta = resolvePluginModelRuntimeOverrides({
      entryId: 'plm-acme:m2',
      modelId: 'm2',
      snapshot: { models: { maxContextByModelId: { 'plm-acme:m2': true } } },
    });
    expect(expandedWithoutMeta.contextWindowTokens).toBe(1_000_000);
  });

  it('思考档位/输出上限/推理能力从设置与元数据透传', () => {
    const resolved = resolvePluginModelRuntimeOverrides({
      entryId: 'plm-acme:m1',
      modelId: 'm1',
      snapshot: { models: { thinkingByModelId: { 'plm-acme:m1': 'off' } } },
      meta: { reasoningSupported: true, maxOutputTokens: 8192 },
    });
    expect(resolved.thinkingLevel).toBe('off');
    expect(resolved.maxOutputTokens).toBe(8192);
    expect(resolved.capabilities.maxOutputTokens).toBe(8192);
    expect(resolved.capabilities.supportsReasoning).toBe(true);
    expect(resolved.capabilities.supportsTools).toBe(true);
  });
});
