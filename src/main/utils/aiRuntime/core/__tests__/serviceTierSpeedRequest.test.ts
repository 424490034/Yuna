/**
 * @jest-environment node
 */
// 模型速度选择器请求侧接线：后缀拆分、按能力解析档位、ultrafast→priority 降级、无后缀行为不变

import {
  resolveServiceTierForRequest,
  serviceTierCostMultiplier,
} from '../serviceTierRequestCore';
import { buildServiceTierProviderOptions } from '../serviceTierSettingsCore';
import { splitModelSpeedSelector } from '../serviceTierSpeedCore';

describe('splitModelSpeedSelector', () => {
  it('无后缀时原样返回', () => {
    expect(splitModelSpeedSelector('gpt-5')).toEqual({ base: 'gpt-5' });
    expect(splitModelSpeedSelector('gpt-5:right')).toEqual({ base: 'gpt-5:right' });
  });

  it('解析尾部速度后缀并裁剪空白', () => {
    expect(splitModelSpeedSelector('gpt-5:fast')).toEqual({ base: 'gpt-5', speed: 'fast' });
    expect(splitModelSpeedSelector('  gpt-5:ultra ')).toEqual({
      base: 'gpt-5',
      speed: 'ultrafast',
    });
  });

  it('仅有 isKnownBase 命中基础选择器时才剥离', () => {
    const known = (base: string): boolean => base === 'gpt-5';
    expect(splitModelSpeedSelector('gpt-5:fast', known)).toEqual({ base: 'gpt-5', speed: 'fast' });
    expect(splitModelSpeedSelector('qwen3:8b:fast', known)).toEqual({ base: 'qwen3:8b:fast' });
  });
});

describe('resolveServiceTierForRequest 速度覆盖', () => {
  it('fast 解析为 priority', () => {
    const decision = resolveServiceTierForRequest({ family: 'openai', modelSpeed: 'fast' });
    expect(decision.tier).toBe('priority');
    expect(decision.degraded).toBe(false);
    expect(decision.costMultiplier).toBe(serviceTierCostMultiplier('priority'));
  });

  it('openai 仅实现 priority 时 ultrafast 降级为 priority', () => {
    const decision = resolveServiceTierForRequest({
      family: 'openai',
      modelSpeed: 'ultrafast',
      modelSupportsUltrafast: false,
    });
    expect(decision.tier).toBe('priority');
    expect(decision.degraded).toBe(true);
  });

  it('openai 声明 ultrafast 时保持 ultrafast', () => {
    const decision = resolveServiceTierForRequest({
      family: 'openai',
      modelSpeed: 'ultrafast',
      modelSupportsUltrafast: true,
    });
    expect(decision.tier).toBe('ultrafast');
    expect(decision.degraded).toBe(false);
  });

  it('slow 解析为 flex，std 省略且不降级', () => {
    expect(resolveServiceTierForRequest({ family: 'openai', modelSpeed: 'slow' }).tier).toBe('flex');
    const std = resolveServiceTierForRequest({ family: 'openai', modelSpeed: 'std' });
    expect(std.tier).toBeUndefined();
    expect(std.omittedReason).toBe('none');
    expect(std.degraded).toBe(false);
  });

  it('族不支持该速度时省略并标记降级', () => {
    const decision = resolveServiceTierForRequest({ family: 'anthropic', modelSpeed: 'slow' });
    expect(decision.tier).toBeUndefined();
    expect(decision.omittedReason).toBe('speed-unsupported');
    expect(decision.degraded).toBe(true);
  });

  it('速度存在时优先于设置值', () => {
    const decision = resolveServiceTierForRequest({
      family: 'openai',
      requested: 'flex',
      modelSpeed: 'fast',
    });
    expect(decision.tier).toBe('priority');
  });
});

describe('buildServiceTierProviderOptions 速度接线', () => {
  it('携带速度后缀时写入 openai 服务等级', () => {
    const result = buildServiceTierProviderOptions({
      apiProtocol: 'openai-responses',
      rawSettings: 'none',
      modelSpeed: 'fast',
    });
    expect(result.family).toBe('openai');
    expect(result.providerOptions).toEqual({ openai: { serviceTier: 'priority' } });
  });

  it('无速度后缀时保持既有设置解析（行为不变）', () => {
    const result = buildServiceTierProviderOptions({
      apiProtocol: 'openai-responses',
      rawSettings: { openai: 'flex' },
    });
    expect(result.providerOptions).toEqual({ openai: { serviceTier: 'flex' } });
  });
});
