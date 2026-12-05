/** 工具运行时设置纯读取与归一化测试。 */

import {
  normalizeImagesNoAutoResize,
  normalizeToolInterceptorRules,
  normalizeToolMaxTimeoutSec,
  readToolRuntimeSettings,
} from '../toolRuntimeSettingsCore';

describe('normalizeToolMaxTimeoutSec', () => {
  it('有限正整数向下取整，其余回落 0', () => {
    expect(normalizeToolMaxTimeoutSec(120)).toBe(120);
    expect(normalizeToolMaxTimeoutSec(120.8)).toBe(120);
    expect(normalizeToolMaxTimeoutSec(0)).toBe(0);
    expect(normalizeToolMaxTimeoutSec(-5)).toBe(0);
    expect(normalizeToolMaxTimeoutSec(Number.NaN)).toBe(0);
    expect(normalizeToolMaxTimeoutSec('120')).toBe(0);
  });

  it('超大值按一天封顶', () => {
    expect(normalizeToolMaxTimeoutSec(999_999_999)).toBe(86_400);
  });
});

describe('normalizeImagesNoAutoResize', () => {
  it('仅显式 true 生效', () => {
    expect(normalizeImagesNoAutoResize(true)).toBe(true);
    expect(normalizeImagesNoAutoResize('true')).toBe(false);
    expect(normalizeImagesNoAutoResize(1)).toBe(false);
    expect(normalizeImagesNoAutoResize(undefined)).toBe(false);
  });
});

describe('normalizeToolInterceptorRules', () => {
  it('保留可评估规则并归一化字段', () => {
    const rules = normalizeToolInterceptorRules([
      {
        tools: ['eval', ' bash '],
        pattern: '^rm\\s+-rf',
        flags: 'i',
        threshold: 0.8,
        whenPolicy: 'prompt',
        message: '禁止递归删除',
      },
      {
        tools: 'mcp__*',
        question: '是否允许该调用？',
        suggestedTool: 'read',
        message: '改用只读工具',
      },
    ]);
    expect(rules).toEqual([
      {
        tools: ['eval', 'bash'],
        pattern: '^rm\\s+-rf',
        flags: 'i',
        threshold: 0.8,
        whenPolicy: 'prompt',
        message: '禁止递归删除',
      },
      {
        tools: 'mcp__*',
        question: '是否允许该调用？',
        suggestedTool: 'read',
        message: '改用只读工具',
      },
    ]);
  });

  it('丢弃缺引导信息或无可评估条件的规则', () => {
    expect(
      normalizeToolInterceptorRules([
        { pattern: 'x' },
        { message: 'no pattern' },
        { pattern: '', question: '   ', message: 'empty' },
      ]),
    ).toEqual([]);
    expect(normalizeToolInterceptorRules('nope')).toEqual([]);
  });
});

describe('readToolRuntimeSettings', () => {
  it('按 tools/images/toolInterceptor 域读取', () => {
    const settings = readToolRuntimeSettings({
      tools: { maxTimeout: 300 },
      images: { noAutoResize: true },
      toolInterceptor: {
        rules: [{ tools: 'bash', pattern: 'rm', message: 'blocked' }],
      },
    });
    expect(settings).toEqual({
      maxTimeoutSec: 300,
      imagesNoAutoResize: true,
      toolInterceptorRules: [{ tools: 'bash', pattern: 'rm', message: 'blocked' }],
    });
  });

  it('缺失或非法根记录回落默认值', () => {
    expect(readToolRuntimeSettings(null)).toEqual({
      maxTimeoutSec: 0,
      imagesNoAutoResize: false,
      toolInterceptorRules: [],
    });
    expect(readToolRuntimeSettings({ tools: 'bad', images: [], toolInterceptor: 1 })).toEqual({
      maxTimeoutSec: 0,
      imagesNoAutoResize: false,
      toolInterceptorRules: [],
    });
  });
});
