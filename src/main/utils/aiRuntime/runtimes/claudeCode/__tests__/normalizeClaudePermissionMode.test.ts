/**
 * @jest-environment node
 */
// info normalizeClaudePermissionMode 函数单元测试
// info 验证输入校验、非法值降级、大小写敏感处理

import { normalizeClaudePermissionMode } from '../normalizeClaudePermissionMode';

// info 测试组：正常输入场景
describe('normalizeClaudePermissionMode - 正常输入', () => {
  // info 测试用例：有效模式原样返回
  it('default 模式原样返回', () => {
    expect(normalizeClaudePermissionMode('default')).toBe('default');
  });

  it('acceptEdits 模式原样返回', () => {
    expect(normalizeClaudePermissionMode('acceptEdits')).toBe('acceptEdits');
  });

  it('bypassPermissions 模式原样返回', () => {
    expect(normalizeClaudePermissionMode('bypassPermissions')).toBe('bypassPermissions');
  });

  it('plan 模式原样返回', () => {
    expect(normalizeClaudePermissionMode('plan')).toBe('plan');
  });

  it('auto 模式原样返回', () => {
    expect(normalizeClaudePermissionMode('auto')).toBe('auto');
  });
});

// info 测试组：非法值降级
describe('normalizeClaudePermissionMode - 非法值降级', () => {
  // info 测试用例：非法字符串使用 fallback
  it('非法字符串使用指定 fallback', () => {
    expect(normalizeClaudePermissionMode('invalid', 'default')).toBe('default');
    expect(normalizeClaudePermissionMode('invalid', 'plan')).toBe('plan');
  });

  // info 测试用例：null 使用 fallback
  it('null 使用指定 fallback', () => {
    expect(normalizeClaudePermissionMode(null, 'plan')).toBe('plan');
  });

  // info 测试用例：undefined 使用 fallback
  it('undefined 使用指定 fallback', () => {
    expect(normalizeClaudePermissionMode(undefined, 'default')).toBe('default');
  });

  // info 测试用例：数字类型使用 fallback
  it('数字类型使用指定 fallback', () => {
    expect(normalizeClaudePermissionMode(123, 'auto')).toBe('auto');
  });

  // info 测试用例：无 fallback 时非法值降级为 default
  it('无 fallback 时非法值降级为 default', () => {
    expect(normalizeClaudePermissionMode('invalid')).toBe('default');
    expect(normalizeClaudePermissionMode(null)).toBe('default');
  });
});

// info 测试组：大小写敏感
describe('normalizeClaudePermissionMode - 大小写敏感', () => {
  // info 测试用例：首字母大写不匹配
  it('首字母大写的 Default 不匹配，使用 fallback', () => {
    expect(normalizeClaudePermissionMode('Default', 'default')).toBe('default');
  });

  // info 测试用例：全大写不匹配
  it('全大写的 AUTO 不匹配，使用 fallback', () => {
    expect(normalizeClaudePermissionMode('AUTO', 'default')).toBe('default');
  });
});