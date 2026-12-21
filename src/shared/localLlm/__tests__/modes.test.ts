/**
 * 按模式设置纯逻辑测试。
 */
import {
  builtInModeSampling,
  LOCAL_LLM_MODE_LABELS,
  modeDefaultsEmpty,
  modePromptExtra,
  resolveModeLoad,
  resolveModeSampling,
  sameLoadPreset,
  withPromptExtra,
} from '../modes';

describe('localLlm modes', () => {
  it('提供四个非 Chat 模式的标签与内置采样', () => {
    expect(Object.keys(LOCAL_LLM_MODE_LABELS)).toEqual(['re', 'adventure', 'writing', 'coding']);
    expect(builtInModeSampling('re').temperature).toBe(0.6);
    expect(builtInModeSampling('writing').temperature).toBe(0.9);
    expect(builtInModeSampling('adventure').temperature).toBe(0.8);
  });

  it('模式自定义覆盖优先，否则回落到内置与基础加载设置', () => {
    const modes = {
      coding: {
        load: { contextSize: 8192 },
        sampling: { temperature: 0.2 },
        systemPrompt: ' be concise ',
      },
    };
    expect(resolveModeLoad({ contextSize: 4096 }, modes, 'coding')).toEqual({ contextSize: 8192 });
    expect(resolveModeLoad({ contextSize: 4096 }, modes, 'writing')).toEqual({ contextSize: 4096 });
    expect(resolveModeSampling(modes, 'coding')).toEqual({ temperature: 0.2 });
    expect(resolveModeSampling(modes, 're').temperature).toBe(0.6);
    expect(modePromptExtra(modes, 'coding')).toBe('be concise');
    expect(modePromptExtra(modes, 'writing')).toBe('');
    expect(withPromptExtra('base', 'extra')).toBe('base\n\nextra');
    expect(withPromptExtra('base', '')).toBe('base');
    expect(modeDefaultsEmpty(null)).toBe(true);
    expect(
      modeDefaultsEmpty({ load: null, sampling: null, systemPrompt: '' }),
    ).toBe(true);
    expect(
      modeDefaultsEmpty({ load: null, sampling: null, systemPrompt: 'x' }),
    ).toBe(false);
    expect(sameLoadPreset({ contextSize: 4096, gpuLayers: 10 }, { gpuLayers: 10, contextSize: 4096 })).toBe(true);
    expect(sameLoadPreset({ contextSize: 4096 }, { contextSize: 8192 })).toBe(false);
  });
});
