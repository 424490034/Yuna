// info peer 解析锚点候选测试：自报安装目录优先、推导路径兜底、去重

import { join } from 'node:path';

import { buildPeerAnchorDirs } from '../peerAnchor';

describe('buildPeerAnchorDirs', () => {
  it('优先自报安装目录下的 node_modules/<包名>，其次目录本身，最后推导路径', () => {
    const result = buildPeerAnchorDirs({
      installPath: '/mise/installs/npm-a/1.0.0',
      derivedVersionDir: '/mise/installs/npm-scope-pkg/1.0.0',
      packageName: '@scope/pkg',
    });
    expect(result).toEqual([
      join('/mise/installs/npm-a/1.0.0', 'node_modules', '@scope/pkg'),
      '/mise/installs/npm-a/1.0.0',
      join('/mise/installs/npm-scope-pkg/1.0.0', 'node_modules', '@scope/pkg'),
    ]);
  });

  it('无自报路径时仅返回推导路径候选', () => {
    const result = buildPeerAnchorDirs({
      derivedVersionDir: '/mise/installs/x/2.0.0',
      packageName: 'pkg',
    });
    expect(result).toEqual([join('/mise/installs/x/2.0.0', 'node_modules', 'pkg')]);
  });

  it('自报路径与推导路径重合时去重', () => {
    const derived = '/mise/installs/x/2.0.0';
    const result = buildPeerAnchorDirs({
      installPath: derived,
      derivedVersionDir: derived,
      packageName: 'pkg',
    });
    expect(result).toEqual([join(derived, 'node_modules', 'pkg'), derived]);
  });
});
