// info L6 M8: Feature 集成管线测试
import { INTERNAL_FEATURES } from '../../../aiHelper/ai/feature';

// info 所有 15 个 Feature 的名称列表
const FEATURE_NAMES = [
  'ai-sdk-devtools', 'gateway-usage-normalize', 'model-params',
  'pdf-compatibility', 'deepseek-dsml-parser', 'reasoning-extraction',
  'simulate-streaming', 'anthropic-cache', 'anthropic-headers',
  'openrouter-reasoning', 'no-think', 'qwen-thinking',
  'skip-gemini-thought-signature', 'provider-web-search', 'provider-url-context',
];

describe('L6 Feature Integration', () => {
  // info 验证 INTERNAL_FEATURES 包含全部 15 个 Feature
  it('should have 15 internal features', () => {
    expect(INTERNAL_FEATURES.length).toBe(15);
    const names = INTERNAL_FEATURES.map((f) => f.name);
    for (const expected of FEATURE_NAMES) {
      expect(names).toContain(expected);
    }
  });

  // info 验证每个 Feature 都有 name
  it('each feature should have a name', () => {
    for (const feature of INTERNAL_FEATURES) {
      expect(feature.name).toBeTruthy();
      expect(typeof feature.name).toBe('string');
    }
  });

  // info 验证 Feature 顺序与 cherry-studio 一致
  it('feature order should match INTERNAL_FEATURES definition', () => {
    const names = INTERNAL_FEATURES.map((f) => f.name);
    expect(names.indexOf('deepseek-dsml-parser')).toBeLessThan(
      names.indexOf('reasoning-extraction'),
    );
    expect(names.indexOf('reasoning-extraction')).toBeLessThan(
      names.indexOf('simulate-streaming'),
    );
    expect(names.indexOf('pdf-compatibility')).toBeLessThan(
      names.indexOf('anthropic-cache'),
    );
  });

  // info 验证关键 Feature 的 applies 门控存在
  it('key features should have applies gate', () => {
    for (const feature of INTERNAL_FEATURES) {
      if (['ai-sdk-devtools', 'no-think', 'qwen-thinking', 'anthropic-cache',
           'anthropic-headers', 'openrouter-reasoning', 'reasoning-extraction',
           'simulate-streaming', 'gateway-usage-normalize',
           'skip-gemini-thought-signature', 'provider-web-search',
           'provider-url-context', 'model-params'].includes(feature.name)) {
        expect(typeof feature.applies).toBe('function');
      }
    }
  });
});
