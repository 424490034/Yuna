// Electron shared texture 运行时版本守卫：预览视频帧在低版本 Electron 上会崩溃。
const fs = require('node:fs');
const path = require('node:path');

/**
 * 读取依赖范围的最低版本。
 * @param {string} range semver 依赖范围
 * @returns {{ major: number; minor: number; patch: number } | null} 版本三元组
 */
function readMinimumVersion(range) {
  const matched = /\^(\d+)\.(\d+)\.(\d+)/u.exec(range);
  if (matched === null) {
    return null;
  }
  return {
    major: Number(matched[1]),
    minor: Number(matched[2]),
    patch: Number(matched[3]),
  };
}

describe('Electron shared texture 运行时版本', () => {
  it('Electron 版本包含 shared texture VideoFrame 生命周期修复', () => {
    // 根包清单
    const manifest = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));
    // 依赖的 Electron 最低版本
    const version = readMinimumVersion(manifest.devDependencies.electron);
    expect(version).not.toBeNull();
    if (version === null) {
      return;
    }
    // 44.9.3 起包含共享纹理 VideoFrame 生命周期修复；低于该版本预览出帧后渲染进程崩溃
    const fixed = version.major > 44
      || (version.major === 44 && version.minor > 9)
      || (version.major === 44 && version.minor === 9 && version.patch >= 3);
    expect(fixed).toBe(true);
  });
});
