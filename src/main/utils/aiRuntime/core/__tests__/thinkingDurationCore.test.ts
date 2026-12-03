/**
 * @jest-environment node
 */
// info 思考块级时长元数据纯核心测试：
// info 验证统一命名空间构造，以及直接字段 / providerOptions / providerMetadata 三来源读取
import {
  buildThinkingDurationMetadata,
  readThinkingDurationMs,
} from '../thinkingDurationCore';

describe('buildThinkingDurationMetadata', () => {
  // info 构造的元数据带统一 provider 键
  it('构造元数据使用统一键', () => {
    expect(buildThinkingDurationMetadata(500)).toEqual({
      yuna: { durationMs: 500 },
    });
  });
});

describe('readThinkingDurationMs', () => {
  // info 支持直接字段、providerOptions 与 providerMetadata 三种来源
  it('从直接字段/providerOptions/providerMetadata 读取时长', () => {
    expect(readThinkingDurationMs({ durationMs: 100 })).toBe(100);
    expect(
      readThinkingDurationMs({ providerOptions: { yuna: { durationMs: 200 } } }),
    ).toBe(200);
    expect(
      readThinkingDurationMs({ providerMetadata: { yuna: { durationMs: 300 } } }),
    ).toBe(300);
  });

  // info 直接字段优先于嵌套来源
  it('直接字段优先', () => {
    expect(
      readThinkingDurationMs({
        durationMs: 100,
        providerOptions: { yuna: { durationMs: 900 } },
      }),
    ).toBe(100);
  });

  // info 非法值返回 undefined
  it('非法值返回 undefined', () => {
    expect(readThinkingDurationMs(undefined)).toBeUndefined();
    expect(readThinkingDurationMs(null)).toBeUndefined();
    expect(readThinkingDurationMs({ durationMs: -1 })).toBeUndefined();
    expect(readThinkingDurationMs({ durationMs: '100' })).toBeUndefined();
    expect(readThinkingDurationMs({ providerOptions: {} })).toBeUndefined();
  });
});
