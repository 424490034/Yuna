// worker 原生别名核心测试：外置参数、别名文件生成、npm natives 替换与内置包自检
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildAliasFiles,
  replaceWorkerNatives,
  resolveWorkerExternalArgs,
  validateInternalNatives,
} from '../lib/native-alias-core';

/** 当前平台标签 */
const platformTag = `${process.platform}-${process.arch}`;

/** 断言临时目录位于系统临时目录内，避免误删 */
function assertTempRootGuard(tempRoot: string): void {
  const relative = path.relative(path.resolve(os.tmpdir()), path.resolve(tempRoot));
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`临时目录越界: ${tempRoot}`);
  }
}

/** 写入最小的内置原生包（清单 + 平台 addon + 第三方声明） */
function writeFakeVendorNative(vendorNativeDir: string, version: string): void {
  mkdirSync(path.join(vendorNativeDir, 'native'), { recursive: true });
  writeFileSync(
    path.join(vendorNativeDir, 'package.json'),
    `${JSON.stringify({ name: '@yuna-platform/ide-natives', version, type: 'module' }, null, 2)}\n`,
    'utf8',
  );
  writeFileSync(
    path.join(vendorNativeDir, 'native', `yuna_natives.${platformTag}.node`),
    'fake-addon',
    'utf8',
  );
  writeFileSync(path.join(vendorNativeDir, 'THIRD-PARTY-NOTICES.txt'), 'notices', 'utf8');
}

describe('native-alias-core', () => {
  it('外置内置包与兼容别名', () => {
    expect(resolveWorkerExternalArgs()).toEqual(
      expect.arrayContaining([
        '--external=@yuna-platform/ide-natives',
        '--external=@oh-my-pi/pi-natives',
      ]),
    );
  });

  it('为全部 worker 子路径生成别名入口与清单', () => {
    const files = buildAliasFiles('19.4.1');
    expect(files.get('vcs.js')).toContain('@yuna-platform/ide-natives/vcs');
    expect(files.get('vcs.d.ts')).toContain('@yuna-platform/ide-natives/vcs');
    expect(files.get('index.js')).toContain("export * from '@yuna-platform/ide-natives';");
    expect(files.get('package.json')).toContain('"name": "@oh-my-pi/pi-natives"');
    expect(files.get('package.json')).toContain('"./vcs"');
    expect(files.get('package.json')).toContain('THIRD-PARTY-NOTICES.txt');
  });

  describe('replaceWorkerNatives', () => {
    let tempRoot: string;
    let stagingDir: string;
    let vendorNativeDir: string;

    beforeEach(() => {
      tempRoot = mkdtempSync(path.join(os.tmpdir(), 'native-alias-core-'));
      assertTempRootGuard(tempRoot);
      stagingDir = path.join(tempRoot, 'staging');
      vendorNativeDir = path.join(tempRoot, 'vendor', '@yuna-platform', 'ide-natives');
      mkdirSync(path.join(stagingDir, 'node_modules', '@oh-my-pi', 'pi-natives'), { recursive: true });
      mkdirSync(path.join(stagingDir, 'node_modules', '@oh-my-pi', 'pi-natives-win32-x64'), {
        recursive: true,
      });
      writeFakeVendorNative(vendorNativeDir, '19.4.1');
    });

    afterEach(() => {
      rmSync(tempRoot, { recursive: true, force: true });
    });

    it('移除旧 npm 包并落盘内置包与兼容别名', () => {
      replaceWorkerNatives({ stagingDir, vendorNativeDir });

      const scopeDir = path.join(stagingDir, 'node_modules', '@oh-my-pi');
      const legacyLeaf = path.join(scopeDir, 'pi-natives-win32-x64');
      expect(existsSync(legacyLeaf)).toBe(false);

      const installedInternal = path.join(stagingDir, 'node_modules', '@yuna-platform', 'ide-natives');
      expect(
        existsSync(path.join(installedInternal, 'native', `yuna_natives.${platformTag}.node`)),
      ).toBe(true);

      const aliasManifest = JSON.parse(
        readFileSync(path.join(scopeDir, 'pi-natives', 'package.json'), 'utf8'),
      ) as { name: string; version: string };
      expect(aliasManifest.name).toBe('@oh-my-pi/pi-natives');
      expect(aliasManifest.version).toBe('19.4.1');
      expect(readFileSync(path.join(scopeDir, 'pi-natives', 'vcs.js'), 'utf8')).toContain(
        '@yuna-platform/ide-natives/vcs',
      );
      expect(readFileSync(path.join(scopeDir, 'pi-natives', 'THIRD-PARTY-NOTICES.txt'), 'utf8')).toBe(
        'notices',
      );

      expect(() => validateInternalNatives(stagingDir)).not.toThrow();
    });

    it('内置包缺失时 fail-loud', () => {
      expect(() =>
        replaceWorkerNatives({ stagingDir, vendorNativeDir: path.join(tempRoot, 'missing') }),
      ).toThrow('内置 Rust 原生包缺失');
    });
  });

  describe('validateInternalNatives', () => {
    let tempRoot: string;
    let stagingDir: string;

    beforeEach(() => {
      tempRoot = mkdtempSync(path.join(os.tmpdir(), 'native-alias-validate-'));
      assertTempRootGuard(tempRoot);
      stagingDir = path.join(tempRoot, 'staging');
      const vendorNativeDir = path.join(tempRoot, 'vendor', '@yuna-platform', 'ide-natives');
      writeFakeVendorNative(vendorNativeDir, '19.4.1');
      replaceWorkerNatives({ stagingDir, vendorNativeDir });
    });

    afterEach(() => {
      rmSync(tempRoot, { recursive: true, force: true });
    });

    it('内置包或别名缺失时抛错', () => {
      rmSync(path.join(stagingDir, 'node_modules', '@oh-my-pi', 'pi-natives'), {
        recursive: true,
        force: true,
      });
      expect(() => validateInternalNatives(stagingDir)).toThrow('兼容别名包未写入 staging');
    });
  });
});
