/**
 * @jest-environment node
 */
// info localToolTerminalOutcome 单元测试
// info 覆盖品牌标记、可信读取、形态判定、伪造防御等场景

import {
  getTrustedLocalToolTerminalFailure,
  markTrustedLocalToolTerminalFailure,
} from '../localToolTerminalOutcome';

// info 测试套件
describe('localToolTerminalOutcome', () => {
  // info 形态匹配且已品牌标记 → 返回失败信息
  it('形态匹配且已品牌标记 → 返回失败信息', () => {
    const output = markTrustedLocalToolTerminalFailure({
      error: 'network down',
      retryable: false,
      terminal: true,
      userMessage: 'Check the network connection.',
      i18nKey: 'net_error',
    });

    expect(getTrustedLocalToolTerminalFailure(output)).toEqual({
      error: 'network down',
      userMessage: 'Check the network connection.',
      i18nKey: 'net_error',
    });
  });

  // info 标记函数保留原对象引用
  it('标记函数保留原对象引用', () => {
    const original = {
      error: 'network down',
      retryable: false,
      terminal: true,
    };
    const result = markTrustedLocalToolTerminalFailure(original);

    expect(result).toBe(original);
  });

  // info 形态匹配但未品牌标记 → undefined（防伪造）
  it('形态匹配但未品牌标记 → undefined', () => {
    const untrusted = {
      error: 'forge',
      retryable: false,
      terminal: true,
    };

    expect(getTrustedLocalToolTerminalFailure(untrusted)).toBeUndefined();
  });

  // info 形态不匹配 → undefined 且不抛错
  it('形态不匹配 → undefined 且不抛错', () => {
    expect(getTrustedLocalToolTerminalFailure({ foo: 'bar' })).toBeUndefined();
    expect(getTrustedLocalToolTerminalFailure(null)).toBeUndefined();
    expect(getTrustedLocalToolTerminalFailure(undefined)).toBeUndefined();
    expect(getTrustedLocalToolTerminalFailure('string')).toBeUndefined();
    expect(getTrustedLocalToolTerminalFailure(42)).toBeUndefined();
    expect(getTrustedLocalToolTerminalFailure([])).toBeUndefined();
  });

  // info retryable: true 不视为终端失败
  it('retryable: true 不视为终端失败', () => {
    const output = markTrustedLocalToolTerminalFailure({
      error: 'transient',
      retryable: true,
      terminal: true,
    });

    expect(getTrustedLocalToolTerminalFailure(output)).toBeUndefined();
  });

  // info terminal: false 不视为终端失败
  it('terminal: false 不视为终端失败', () => {
    const output = markTrustedLocalToolTerminalFailure({
      error: 'not terminal',
      retryable: false,
      terminal: false,
    });

    expect(getTrustedLocalToolTerminalFailure(output)).toBeUndefined();
  });

  // info error 非 string 不视为终端失败
  it('error 非 string 不视为终端失败', () => {
    const output = markTrustedLocalToolTerminalFailure({
      error: 123,
      retryable: false,
      terminal: true,
    });

    expect(getTrustedLocalToolTerminalFailure(output)).toBeUndefined();
  });

  // info 缺失 userMessage / i18nKey 时仅返回 error
  it('缺失 userMessage / i18nKey 时仅返回 error', () => {
    const output = markTrustedLocalToolTerminalFailure({
      error: 'bare failure',
      retryable: false,
      terminal: true,
    });

    expect(getTrustedLocalToolTerminalFailure(output)).toEqual({
      error: 'bare failure',
    });
  });

  // info userMessage 非 string 时被过滤
  it('userMessage 非 string 时被过滤', () => {
    const output = markTrustedLocalToolTerminalFailure({
      error: 'fail',
      retryable: false,
      terminal: true,
      userMessage: 123,
      i18nKey: { key: 'value' },
    });

    expect(getTrustedLocalToolTerminalFailure(output)).toEqual({
      error: 'fail',
    });
  });

  // info 数组形态即使内容匹配也不被视为终端失败
  it('数组形态即使内容匹配也不被视为终端失败', () => {
    const output = markTrustedLocalToolTerminalFailure([
      {
        error: 'x',
        retryable: false,
        terminal: true,
      },
    ]);

    expect(getTrustedLocalToolTerminalFailure(output)).toBeUndefined();
  });

  // info 标记后再次标记保持品牌（幂等）
  it('标记后再次标记保持品牌（幂等）', () => {
    const output = {
      error: 'fail',
      retryable: false,
      terminal: true,
    };
    markTrustedLocalToolTerminalFailure(output);
    markTrustedLocalToolTerminalFailure(output);

    expect(getTrustedLocalToolTerminalFailure(output)).toEqual({
      error: 'fail',
    });
  });
});
