/** 本地安装来源识别：node_modules 发布包与源码目录分流。 */

import path from 'node:path';

import { isInstalledPackageSourceDirectory } from '../pluginInstall';

describe('isInstalledPackageSourceDirectory', () => {
  it('识别 DSH profile 与 pnpm 的 node_modules 安装包', () => {
    expect(
      isInstalledPackageSourceDirectory(
        path.join('/profile', 'desktop', 'node_modules', 'dsh-market'),
      ),
    ).toBe(true);
    expect(
      isInstalledPackageSourceDirectory(
        path.join('/cache', '.pnpm', 'pkg@1.0.0', 'node_modules', 'pkg'),
      ),
    ).toBe(true);
  });

  it('源码 checkout 不标记为预构建包', () => {
    expect(isInstalledPackageSourceDirectory(path.join('/workspace', 'plugin-source'))).toBe(false);
  });
});
