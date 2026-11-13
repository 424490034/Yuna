/**
 * @jest-environment node
 */
/**
 * pluginSourceCore 单测 — git: 前缀 source 归一。
 */

import { isGitPrefixedSource, normalizeGitPrefixedSource } from '../pluginSourceCore';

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
