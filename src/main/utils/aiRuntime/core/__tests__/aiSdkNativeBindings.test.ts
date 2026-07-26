// info aiSdkNativeBindings 单元测试
// info 覆盖：normalizeAspectRatio 的各种输入（空/ASPECT_X_Y/X:Y/非法）、nativeBindingFor 查找

import {
  AI_SDK_NATIVE_BINDINGS,
  nativeBindingFor,
  normalizeAspectRatio,
} from '../aiSdkNativeBindings';

describe('normalizeAspectRatio', () => {
  // info 空值返回 undefined
  it('should return undefined for empty string', () => {
    expect(normalizeAspectRatio('')).toBeUndefined();
  });

  // info undefined 返回 undefined
  it('should return undefined for undefined', () => {
    expect(normalizeAspectRatio(undefined)).toBeUndefined();
  });

  // info ASPECT_X_Y 格式转换为 X:Y
  it('should convert ASPECT_16_9 to 16:9', () => {
    expect(normalizeAspectRatio('ASPECT_16_9')).toBe('16:9');
  });

  // info 小写的 aspect_ 前缀也能处理
  it('should handle lowercase aspect_ prefix', () => {
    expect(normalizeAspectRatio('aspect_1_1')).toBe('1:1');
  });

  // info 已规范化的 X:Y 格式幂等
  it('should be idempotent for X:Y format', () => {
    expect(normalizeAspectRatio('16:9')).toBe('16:9');
  });

  // info 带小数的宽高比
  it('should handle decimal aspect ratio', () => {
    expect(normalizeAspectRatio('ASPECT_1.5_1')).toBe('1.5:1');
  });

  // info 非法格式返回 undefined
  it('should return undefined for invalid format', () => {
    expect(normalizeAspectRatio('invalid')).toBeUndefined();
  });

  // info 非法字符返回 undefined
  it('should return undefined for non-numeric', () => {
    expect(normalizeAspectRatio('ASPECT_AB_CD')).toBeUndefined();
  });
});

describe('nativeBindingFor', () => {
  // info numImages 映射到 n
  it('should map numImages to n option', () => {
    expect(nativeBindingFor('numImages')?.option).toBe('n');
  });

  // info size 保留原名
  it('should keep size option', () => {
    expect(nativeBindingFor('size')?.option).toBe('size');
  });

  // info seed 保留原名
  it('should keep seed option', () => {
    expect(nativeBindingFor('seed')?.option).toBe('seed');
  });

  // info aspectRatio 携带 map 函数
  it('should provide map for aspectRatio', () => {
    const binding = nativeBindingFor('aspectRatio');
    expect(binding?.option).toBe('aspectRatio');
    expect(typeof binding?.map).toBe('function');
  });

  // info aspectRatio 的 map 应该执行归一化
  it('should normalize aspectRatio via map', () => {
    const binding = nativeBindingFor('aspectRatio');
    expect(binding?.map?.('ASPECT_16_9')).toBe('16:9');
  });

  // info vendor-bag 参数返回 undefined
  it('should return undefined for vendor-bag params', () => {
    expect(nativeBindingFor('quality')).toBeUndefined();
    expect(nativeBindingFor('style')).toBeUndefined();
    expect(nativeBindingFor('unknownKey')).toBeUndefined();
  });
});

describe('AI_SDK_NATIVE_BINDINGS', () => {
  // info 包含 4 个原生绑定
  it('should contain numImages, size, seed, aspectRatio', () => {
    expect(AI_SDK_NATIVE_BINDINGS.numImages.option).toBe('n');
    expect(AI_SDK_NATIVE_BINDINGS.size.option).toBe('size');
    expect(AI_SDK_NATIVE_BINDINGS.seed.option).toBe('seed');
    expect(AI_SDK_NATIVE_BINDINGS.aspectRatio.option).toBe('aspectRatio');
  });
});
