/**
 * @jest-environment node
 */
// info 模型选择器索引单测：1000 模型量级重建/选择常数命中，避免阻塞主线程

import {
  buildModelPickerItems,
  buildModelSelectorIndex,
  isModelVisionEnabledByIndex,
  resolvePluginModelPillLabel,
  resolveModelPillLabel,
} from '../../../../../../agent-chat/src/utils/modelSelectorIndex';
import { mergeEnabledIdsWithAllModels, type UserLlmProvider, type UserModelEntry } from '../../../../../../agent-chat/src/utils/modelCatalog';

// info 简易翻译桩（直接回显 key）
const t = (key: string): string => key;

/** 构造 1000 条模型与 5 个提供商 */
function buildLargeCatalog(): { entries: UserModelEntry[]; providers: UserLlmProvider[] } {
  // info 1000 条模型条目
  const entries: UserModelEntry[] = Array.from({ length: 1000 }, (_, index) => ({
    id: `m-${index}`,
    providerId: `p-${index % 5}`,
    displayName: `Model ${index}`,
    requestName: `request-${index}`,
    ...(index % 10 === 0 ? { supportsVision: true } : {}),
  }));
  // info 5 个提供商
  const providers: UserLlmProvider[] = Array.from({ length: 5 }, (_, index) => ({
    id: `p-${index}`,
    displayName: `Provider ${index}`,
    paradigm: 'openai-compatible',
  }));
  return { entries, providers };
}

describe('buildModelSelectorIndex', () => {
  it('选择器条目保持模型顺序且提供商标签按 id 命中', () => {
    const { entries, providers } = buildLargeCatalog();
    const enabledIds = entries.map((entry) => entry.id);
    const index = buildModelSelectorIndex(entries, enabledIds, providers);
    const items = buildModelPickerItems(index, t);
    expect(items).toHaveLength(1000);
    expect(items[0]).toMatchObject({
      id: 'm-0',
      label: 'Model 0',
      providerLabel: 'Provider 0',
    });
    expect(items[999].providerLabel).toBe('Provider 4');
  });

  it('默认模型回显与视觉判定常数命中', () => {
    const { entries, providers } = buildLargeCatalog();
    const index = buildModelSelectorIndex(entries, entries.map((entry) => entry.id), providers);
    expect(resolveModelPillLabel(index, 'm-10', t)).toBe('Model 10');
    expect(resolveModelPillLabel(index, '', t)).toBe('modelPicker.selectModel');
    expect(resolveModelPillLabel(index, 'missing', t)).toBe('missing');
    // info m-10 条目自身 supportsVision=true（无显式多模态开关也视为支持）
    expect(isModelVisionEnabledByIndex(index, {}, 'm-10')).toBe(true);
    expect(isModelVisionEnabledByIndex(index, { 'm-11': true }, 'm-11')).toBe(true);
    expect(isModelVisionEnabledByIndex(index, {}, 'm-11')).toBe(false);
  });

  it('1000 模型重建与 10000 次选择查询不阻塞（<1000ms）', () => {
    const { entries, providers } = buildLargeCatalog();
    const enabledIds = entries.map((entry) => entry.id);
    const startAt = Date.now();
    const index = buildModelSelectorIndex(entries, enabledIds, providers);
    const items = buildModelPickerItems(index, t);
    for (let i = 0; i < 10_000; i += 1) {
      const modelId = `m-${i % 1000}`;
      resolveModelPillLabel(index, modelId, t);
      isModelVisionEnabledByIndex(index, {}, modelId);
    }
    const elapsedMs = Date.now() - startAt;
    // info 性能证据：记录原始耗时并给出宽松上限，避免 CI 抖动误报
    console.log(`[perf] modelSelectorIndex 1000 rebuild + 10000 lookups: ${elapsedMs}ms`);
    expect(items).toHaveLength(1000);
    expect(elapsedMs).toBeLessThan(1000);
  });

  it('mergeEnabledIdsWithAllModels 在 1000 模型量级保持顺序且不重复', () => {
    const { entries } = buildLargeCatalog();
    const preferred = entries.map((entry) => entry.id).reverse();
    const startAt = Date.now();
    const merged = mergeEnabledIdsWithAllModels(entries, preferred);
    const elapsedMs = Date.now() - startAt;
    console.log(`[perf] mergeEnabledIdsWithAllModels 1000 entries: ${elapsedMs}ms`);
    expect(merged).toHaveLength(1000);
    expect(new Set(merged).size).toBe(1000);
    expect(merged[0]).toBe('m-999');
    expect(elapsedMs).toBeLessThan(200);
  });

  it('插件模型胶囊标签剥离 plm- 路由前缀：目录命中取展示名，缺省取路由 modelId', () => {
    expect(
      resolvePluginModelPillLabel(
        [{ id: 'plm-workbuddy-global:deepseek-v4.1-flash', provider: 'workbuddy-global', providerName: 'WorkBuddy', modelName: 'DeepSeek V4.1 Flash' }],
        'plm-workbuddy-global:deepseek-v4.1-flash',
      ),
    ).toBe('DeepSeek V4.1 Flash');
    expect(resolvePluginModelPillLabel([], 'plm-workbuddy-global:deepseek-v4.1-flash')).toBe('deepseek-v4.1-flash');
    // info 非插件 id 原样返回（helper 只服务 plm- 路由）
    expect(resolvePluginModelPillLabel([], 'm-1')).toBe('m-1');
  });
});
