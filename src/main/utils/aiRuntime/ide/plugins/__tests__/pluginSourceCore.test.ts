/**
 * @jest-environment node
 */
/**
 * pluginSourceCore 单测 — git: 前缀 source 归一。
 */

import {
  isGitPrefixedSource,
  normalizeGitPrefixedSource,
  normalizePluginSourceKindValue,
  pluginSourceKindI18nKey,
  marketplaceSourceKindI18nKey,
} from '../pluginSourceCore';

describe('pluginSourceCore git: 前缀归一', () => {
  it('GitHub 主机简写补齐 HTTPS', () => {
    expect(normalizeGitPrefixedSource('git:github.com/foo/bar')).toEqual({
      url: 'https://github.com/foo/bar',
    });
  });

  it('SSH 地址保留原样并拆出 @ref', () => {
    expect(normalizeGitPrefixedSource('git:git@github.com:foo/bar@v1')).toEqual({
      url: 'git@github.com:foo/bar',
      ref: 'v1',
    });
  });

  it('HTTPS 地址支持 #ref', () => {
    expect(normalizeGitPrefixedSource('git:https://github.com/foo/bar.git#dev')).toEqual({
      url: 'https://github.com/foo/bar.git',
      ref: 'dev',
    });
  });

  it('git:// 协议不按简写前缀处理', () => {
    expect(isGitPrefixedSource('git://example.com/foo')).toBe(false);
    expect(normalizeGitPrefixedSource('git://example.com/foo')).toBeNull();
  });

  it('非 git: 输入不改写', () => {
    expect(isGitPrefixedSource('github.com/foo/bar')).toBe(false);
    expect(normalizeGitPrefixedSource('github.com/foo/bar')).toBeNull();
  });
});

describe('pluginSourceCore 来源类型归一', () => {
  it('字符串源区分 URL / git: / 文件 / 相对路径', () => {
    expect(normalizePluginSourceKindValue('https://example.com/x')).toBe('url');
    expect(normalizePluginSourceKindValue('git:github.com/foo/bar')).toBe('git');
    expect(normalizePluginSourceKindValue('./plugin.json')).toBe('file');
    expect(normalizePluginSourceKindValue('sub/dir')).toBe('relative');
  });

  it('对象源识别 npm/file/directory 等稳定类型', () => {
    expect(normalizePluginSourceKindValue({ source: 'npm' })).toBe('npm');
    expect(normalizePluginSourceKindValue({ source: 'file', path: 'x' })).toBe('file');
    expect(normalizePluginSourceKindValue({ source: 'directory', path: 'x' })).toBe('directory');
    expect(normalizePluginSourceKindValue({ source: 'github', repo: 'o/r' })).toBe('github');
  });

  it('无法识别时返回 unknown', () => {
    expect(normalizePluginSourceKindValue({ source: 'mystery' })).toBe('unknown');
    expect(normalizePluginSourceKindValue(undefined)).toBe('unknown');
    expect(normalizePluginSourceKindValue(42)).toBe('unknown');
  });

  it('i18n key 对未知类型回落 unknown', () => {
    expect(pluginSourceKindI18nKey('npm')).toBe('settings.plugins.pluginSourceKind.npm');
    expect(pluginSourceKindI18nKey('mystery')).toBe('settings.plugins.pluginSourceKind.unknown');
    expect(marketplaceSourceKindI18nKey('file')).toBe('settings.plugins.sourceKind.file');
    expect(marketplaceSourceKindI18nKey('mystery')).toBe('settings.plugins.sourceKind.unknown');
  });
});
