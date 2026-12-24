// 发送 capabilities 归一化测试
import {
  isAgentChatAutoApproveMode,
  normalizeAgentChatCapabilities,
} from '../runtime/capabilities';

describe('normalizeAgentChatCapabilities', () => {
  it('缺省或 null 时无权限模式、无未支持字段', () => {
    expect(normalizeAgentChatCapabilities()).toEqual({ permissionMode: null, unsupportedKeys: [] });
    expect(normalizeAgentChatCapabilities(null)).toEqual({
      permissionMode: null,
      unsupportedKeys: [],
    });
  });

  it.each(['auto', 'ask', 'explore'] as const)('接受合法权限模式：%s', (mode) => {
    expect(normalizeAgentChatCapabilities({ permissionMode: mode })).toEqual({
      permissionMode: mode,
      unsupportedKeys: [],
    });
  });

  it('非法权限模式上报为未支持字段', () => {
    expect(normalizeAgentChatCapabilities({ permissionMode: 'yolo' })).toEqual({
      permissionMode: null,
      unsupportedKeys: ['permissionMode'],
    });
    expect(normalizeAgentChatCapabilities({ permissionMode: 1 })).toEqual({
      permissionMode: null,
      unsupportedKeys: ['permissionMode'],
    });
  });

  it('未知字段显式上报，不静默丢弃', () => {
    expect(normalizeAgentChatCapabilities({ foo: 1, bar: 'x' })).toEqual({
      permissionMode: null,
      unsupportedKeys: ['foo', 'bar'],
    });
  });

  it('undefined 值视为未提供', () => {
    expect(normalizeAgentChatCapabilities({ permissionMode: undefined, foo: undefined })).toEqual({
      permissionMode: null,
      unsupportedKeys: [],
    });
  });

  it('权限模式与未知字段可同时上报', () => {
    expect(normalizeAgentChatCapabilities({ permissionMode: 'auto', extra: true })).toEqual({
      permissionMode: 'auto',
      unsupportedKeys: ['extra'],
    });
  });
});

describe('isAgentChatAutoApproveMode', () => {
  it('仅 auto 返回 true', () => {
    expect(isAgentChatAutoApproveMode('auto')).toBe(true);
    expect(isAgentChatAutoApproveMode('ask')).toBe(false);
    expect(isAgentChatAutoApproveMode('explore')).toBe(false);
    expect(isAgentChatAutoApproveMode(null)).toBe(false);
  });
});
