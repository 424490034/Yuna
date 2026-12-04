// info MCP 自主安装设置读写测试
// info 覆盖：默认关闭、读写 roundtrip、白名单 trim/dedupe、schema 拒绝非法值与未知字段

import { beforeEach, describe, expect, it } from '@jest/globals';
import { resetBuiltinMcpSettings } from '../../builtinSettings';
import {
  normalizeWhitelistEntries,
  readMcpAdminSettings,
  updateMcpAdminSettings,
} from '../settings';

describe('readMcpAdminSettings', () => {
  beforeEach(() => {
    // info 每个用例从默认设置开始，避免持久化状态互相污染
    resetBuiltinMcpSettings();
  });

  it('默认关闭且白名单为空', () => {
    expect(readMcpAdminSettings()).toEqual({
      enabled: false,
      whitelist: { packages: [], urls: [], commands: [] },
    });
  });
});

describe('updateMcpAdminSettings', () => {
  beforeEach(() => {
    resetBuiltinMcpSettings();
  });

  it('读写 roundtrip 返回并持久化相同设置', () => {
    const saved = updateMcpAdminSettings({
      enabled: true,
      whitelist: {
        packages: ['@scope/pkg@1.2.3'],
        urls: ['https://example.com/mcp/'],
        commands: ['npx'],
      },
    });
    expect(saved).toEqual({
      enabled: true,
      whitelist: {
        packages: ['@scope/pkg@1.2.3'],
        urls: ['https://example.com/mcp/'],
        commands: ['npx'],
      },
    });
    expect(readMcpAdminSettings()).toEqual(saved);
  });

  it('白名单值 trim 并去重，空项被丢弃', () => {
    const saved = updateMcpAdminSettings({
      enabled: true,
      whitelist: {
        packages: [' foo ', 'foo', '', ' bar@2.0.0 '],
        urls: [' https://a.example/mcp/ ', 'https://a.example/mcp/', '  '],
        commands: [' npx ', 'npx', 'uvx'],
      },
    });
    expect(saved.whitelist).toEqual({
      packages: ['foo', 'bar@2.0.0'],
      urls: ['https://a.example/mcp/'],
      commands: ['npx', 'uvx'],
    });
  });

  it('schema 拒绝非布尔开关', () => {
    expect(() =>
      updateMcpAdminSettings({
        enabled: 'yes',
        whitelist: { packages: [], urls: [], commands: [] },
      }),
    ).toThrow(/参数非法/);
  });

  it('schema 拒绝非数组白名单', () => {
    expect(() =>
      updateMcpAdminSettings({
        enabled: true,
        whitelist: { packages: 'npx', urls: [], commands: [] },
      }),
    ).toThrow(/参数非法/);
  });

  it('schema 拒绝未知字段', () => {
    expect(() =>
      updateMcpAdminSettings({
        enabled: true,
        whitelist: { packages: [], urls: [], commands: [], secrets: ['token'] },
      }),
    ).toThrow(/参数非法/);
  });

  it('拒绝未知字段后不写入持久化数据', () => {
    expect(() =>
      updateMcpAdminSettings({
        enabled: true,
        whitelist: { packages: [], urls: [], commands: [] },
        unexpected: true,
      }),
    ).toThrow(/参数非法/);
    expect(readMcpAdminSettings().enabled).toBe(false);
  });
});

describe('normalizeWhitelistEntries', () => {
  it('保留首次出现顺序并去除重复项', () => {
    expect(normalizeWhitelistEntries([' a ', 'a', '', ' b ', 'a'])).toEqual(['a', 'b']);
  });
});
