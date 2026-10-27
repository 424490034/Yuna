/**
 * Anthropic 接口版本解析单测
 *
 * 锁定缺省零变化（未配置恒 2023-06-01）与配置覆盖 opt-in（合法版本原样生效、非法回退缺省）。
 */
import {
  ANTHROPIC_API_VERSION_DEFAULT,
  ANTHROPIC_API_VERSIONS,
  buildAnthropicApiVersionHeaders,
  resolveAnthropicApiVersion,
} from '../anthropicApiVersionCore';

describe('resolveAnthropicApiVersion', () => {
  it('未配置时返回缺省版本 2023-06-01', () => {
    expect(resolveAnthropicApiVersion(undefined)).toBe('2023-06-01');
    expect(resolveAnthropicApiVersion()).toBe(ANTHROPIC_API_VERSION_DEFAULT);
  });

  it('空白配置视为未配置，返回缺省版本', () => {
    expect(resolveAnthropicApiVersion('')).toBe('2023-06-01');
    expect(resolveAnthropicApiVersion('   ')).toBe('2023-06-01');
  });

  it('已知覆盖版本原样返回（首尾空白规整）', () => {
    expect(resolveAnthropicApiVersion('2026-10-21')).toBe('2026-10-21');
    expect(resolveAnthropicApiVersion('  2026-10-21  ')).toBe('2026-10-21');
  });

  it('显式配置旧版本时返回同值', () => {
    expect(resolveAnthropicApiVersion('2023-06-01')).toBe('2023-06-01');
  });

  it('非法版本回退缺省版本', () => {
    expect(resolveAnthropicApiVersion('2099-01-01')).toBe('2023-06-01');
    expect(resolveAnthropicApiVersion('not-a-version')).toBe('2023-06-01');
  });

  it('已知版本清单仅含缺省与覆盖两档', () => {
    expect(ANTHROPIC_API_VERSIONS).toEqual(['2023-06-01', '2026-10-21']);
  });
});

describe('buildAnthropicApiVersionHeaders', () => {
  it('未配置时返回空对象（SDK 头零注入，保持缺省零变化）', () => {
    expect(buildAnthropicApiVersionHeaders(undefined)).toEqual({});
    expect(buildAnthropicApiVersionHeaders('')).toEqual({});
    expect(buildAnthropicApiVersionHeaders('   ')).toEqual({});
  });

  it('合法覆盖版本时返回 anthropic-version 头', () => {
    expect(buildAnthropicApiVersionHeaders('2026-10-21')).toEqual({
      'anthropic-version': '2026-10-21',
    });
  });

  it('非法版本返回空对象并回退 SDK 内置缺省', () => {
    expect(buildAnthropicApiVersionHeaders('2099-01-01')).toEqual({});
  });
});
