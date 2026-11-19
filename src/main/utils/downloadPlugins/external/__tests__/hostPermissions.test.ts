/**
 * @jest-environment node
 */
import {
  assertUrlAllowedByHostPermissions,
  hostPermissionRisk,
  parseHostPermission,
  parseHostPermissions,
} from '../hostPermissions';

describe('plugin host permissions', () => {
  it('解析合法网络作用域', () => {
    expect(
      parseHostPermissions([
        'https://example.com/*',
        'https://*.example.com/assets/*',
        'http://example.com/api/*',
      ]),
    ).toEqual([
      'https://example.com/*',
      'https://*.example.com/assets/*',
      'http://example.com/api/*',
    ]);
  });

  it('拒绝非法网络作用域', () => {
    expect(() => parseHostPermission('example.com/*')).toThrow();
    expect(() => parseHostPermission('ftp://example.com/*')).toThrow();
    expect(() => parseHostPermission('https://example.com')).toThrow();
    expect(() => parseHostPermission('https://*.com/*')).toThrow();
    expect(() =>
      parseHostPermission('https://example.com/path?query=1'),
    ).toThrow();
    expect(() =>
      parseHostPermissions([
        'https://example.com/*',
        'https://example.com/*',
      ]),
    ).toThrow('重复');
  });

  it('按主机与路径边界匹配', () => {
    const patterns = ['https://*.example.com/assets/*'];
    expect(() =>
      assertUrlAllowedByHostPermissions(
        patterns,
        new URL('https://cdn.example.com/assets/a.js'),
      ),
    ).not.toThrow();
    expect(() =>
      assertUrlAllowedByHostPermissions(
        patterns,
        new URL('https://example.com/assets/a.js'),
      ),
    ).not.toThrow();
    expect(() =>
      assertUrlAllowedByHostPermissions(
        patterns,
        new URL('https://evil-example.com/assets/a.js'),
      ),
    ).toThrow('不允许');
    expect(() =>
      assertUrlAllowedByHostPermissions(
        patterns,
        new URL('https://cdn.example.com/assets2/a.js'),
      ),
    ).toThrow('不允许');
    expect(() =>
      assertUrlAllowedByHostPermissions(
        patterns,
        new URL('http://cdn.example.com/assets/a.js'),
      ),
    ).toThrow('不允许');
  });

  it('未声明作用域时拒绝访问', () => {
    expect(() =>
      assertUrlAllowedByHostPermissions([], new URL('https://example.com/')),
    ).toThrow('未声明网络作用域');
  });

  it('全站匹配允许 http 与 https', () => {
    const patterns = ['<all_urls>'];
    expect(() =>
      assertUrlAllowedByHostPermissions(
        patterns,
        new URL('https://example.com/'),
      ),
    ).not.toThrow();
    expect(() =>
      assertUrlAllowedByHostPermissions(
        patterns,
        new URL('http://example.com/'),
      ),
    ).not.toThrow();
  });

  it('识别网络作用域风险等级', () => {
    expect(hostPermissionRisk(['<all_urls>'])).toBe('high');
    expect(hostPermissionRisk(['*://*/*'])).toBe('high');
    expect(hostPermissionRisk(['https://*.example.com/*'])).toBe('medium');
    expect(hostPermissionRisk(['https://example.com/api/*'])).toBe('low');
    expect(hostPermissionRisk([])).toBe('low');
  });
});
