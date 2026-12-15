/**
 * @jest-environment node
 */
/**
 * cuaHelperPaths 用例：打包态 helperPath 指向 resources/binaries 原生产物，开发态返回 undefined。
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { resolveCuaHelperPath } from '../cuaHelperPaths';

/** 在临时资源目录写入指定文件 */
function writeFixture(resourcesPath: string, relative: string): string {
  const target = path.join(resourcesPath, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, 'stub');
  return target;
}

describe('resolveCuaHelperPath', () => {
  let tempRoot: string;

  beforeEach(() => {
    tempRoot = mkdtempSync(path.join(tmpdir(), 'cua-helper-path-'));
  });

  afterEach(() => {
    rmSync(tempRoot, { recursive: true, force: true });
  });

  it('Windows 打包态返回 resources/binaries/cua-windows 下的 helper 路径', () => {
    const resourcesPath = path.join(tempRoot, 'resources');
    writeFixture(resourcesPath, 'app.asar');
    const executable = writeFixture(resourcesPath, 'binaries/cua-windows/dsh-cua-windows.exe');

    expect(resolveCuaHelperPath({ platform: 'win32', arch: 'x64', resourcesPath })).toBe(executable);
  });

  it('开发态优先使用本仓 resources/binaries 已落位的 helper，缺失时返回 undefined', () => {
    const resourcesPath = path.join(tempRoot, 'resources-packed');
    writeFixture(resourcesPath, 'binaries/cua-windows/dsh-cua-windows.exe');
    const repoRoot = path.join(tempRoot, 'repo');
    const executable = writeFixture(repoRoot, 'resources/binaries/win32-x64/cua-windows/dsh-cua-windows.exe');

    expect(
      resolveCuaHelperPath({ platform: 'win32', arch: 'x64', resourcesPath, repoRoot }),
    ).toBe(executable);
    expect(
      resolveCuaHelperPath({ platform: 'win32', arch: 'x64', resourcesPath, isPackaged: true }),
    ).toContain('binaries');
    rmSync(path.join(repoRoot, 'resources'), { recursive: true, force: true });
    expect(
      resolveCuaHelperPath({ platform: 'win32', arch: 'x64', resourcesPath, repoRoot }),
    ).toBeUndefined();
  });

  it('macOS 打包态按 current.json 回执解析应用包可执行文件', () => {
    const resourcesPath = path.join(tempRoot, 'resources');
    writeFixture(resourcesPath, 'app.asar');
    const bundle = 'a'.repeat(64);
    writeFixture(resourcesPath, 'binaries/cua-macos/current.json');
    writeFileSync(path.join(resourcesPath, 'binaries/cua-macos/current.json'), JSON.stringify({ bundle }));
    const executable = writeFixture(
      resourcesPath,
      `binaries/cua-macos/${bundle}/DSH Computer Use.app/Contents/MacOS/dsh-cua-native`,
    );
    writeFixture(
      resourcesPath,
      `binaries/cua-macos/${bundle}/DSH Computer Use.app/Contents/Info.plist`,
    );

    expect(resolveCuaHelperPath({ platform: 'darwin', arch: 'arm64', resourcesPath })).toBe(executable);
  });

  it('macOS 回执非法或应用包缺失时降级返回 undefined', () => {
    const resourcesPath = path.join(tempRoot, 'resources');
    writeFixture(resourcesPath, 'app.asar');
    writeFixture(resourcesPath, 'binaries/cua-macos/current.json');
    writeFileSync(path.join(resourcesPath, 'binaries/cua-macos/current.json'), JSON.stringify({ bundle: 'bad' }));

    expect(resolveCuaHelperPath({ platform: 'darwin', arch: 'arm64', resourcesPath })).toBeUndefined();
  });

  it('不支持的平台或架构返回 undefined', () => {
    const resourcesPath = path.join(tempRoot, 'resources');
    writeFixture(resourcesPath, 'app.asar');
    writeFixture(resourcesPath, 'binaries/cua-windows/dsh-cua-windows.exe');

    expect(resolveCuaHelperPath({ platform: 'linux', arch: 'x64', resourcesPath })).toBeUndefined();
    expect(resolveCuaHelperPath({ platform: 'win32', arch: 'ia32', resourcesPath })).toBeUndefined();
    expect(resolveCuaHelperPath({ platform: 'win32', arch: 'x64', resourcesPath: '', repoRoot: tempRoot })).toBeUndefined();
  });
});
