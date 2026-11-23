/** @jest-environment node */

import path from 'node:path';

import JSZip from 'jszip';

import type { DisasmInstallHost } from '../install';
import { normalizeDisassemblerSettings } from '../settings';
import { installGhidraFromArchive } from '../ghidraArchive';
import {
  isGhidraInstallDir,
  parseGhidraVersion,
  resolveGhidraReadiness,
} from '../ghidraInstall';
import { makeTempDir, removeTempDir, writeTempFile } from './helpers/temp';

// 写入合法的 Ghidra 12 安装目录
function writeGhidraInstall(dir: string, version = '12.2'): string {
  writeTempFile(dir, 'Ghidra/application.properties', `application.version=${version}\n`);
  writeTempFile(dir, 'Ghidra/Features/PyGhidra/lib/PyGhidra.jar', 'jar');
  return dir;
}

// 写入合法的 JDK 目录
function writeJdk(dir: string, version = '21.0.1'): string {
  writeTempFile(dir, 'release', `JAVA_VERSION="${version}"\n`);
  writeTempFile(dir, 'bin/java.exe', '');
  return dir;
}

// 构造 win64 宿主信息
function host(overrides: Partial<DisasmInstallHost> = {}): DisasmInstallHost {
  return {
    platform: 'win32',
    arch: 'x64',
    env: {},
    home: makeTempDir('ghidra-home'),
    defaultDirs: [],
    ...overrides,
  };
}

// 构造设置
function settings(values: Record<string, unknown> = {}) {
  return normalizeDisassemblerSettings(values);
}

describe('Ghidra 受管安装探测', () => {
  const dirs: string[] = [];

  afterAll(() => {
    for (const dir of dirs) {
      removeTempDir(dir);
    }
  });

  function temp(prefix: string): string {
    const dir = makeTempDir(prefix);
    dirs.push(dir);
    return dir;
  }

  it('识别 Ghidra 12 安装与版本', () => {
    const install = writeGhidraInstall(temp('ghidra-ok'));
    expect(isGhidraInstallDir(install)).toBe(true);
    expect(parseGhidraVersion(install)).toBe('12.2');
  });

  it('拒绝低于 12 或缺少 PyGhidra 的目录', () => {
    const old = writeGhidraInstall(temp('ghidra-old'), '11.3');
    expect(isGhidraInstallDir(old)).toBe(false);
    const noJar = temp('ghidra-nojar');
    writeTempFile(noJar, 'Ghidra/application.properties', 'application.version=12.2\n');
    expect(isGhidraInstallDir(noJar)).toBe(false);
  });

  it('显式安装目录优先并使用 JAVA_HOME', () => {
    const install = writeGhidraInstall(temp('ghidra-explicit'));
    const jdk = writeJdk(temp('jdk-explicit'));
    const readiness = resolveGhidraReadiness({
      settings: settings({ 'disassembler.ghidraInstallDir': install }),
      host: host({ env: { JAVA_HOME: jdk } }),
      storeRoot: temp('store-explicit'),
    });
    expect(readiness.state).toBe('ready');
    expect(readiness.installDir).toBe(install);
    expect(readiness.javaHome).toBe(jdk);
    expect(readiness.source).toBe('config');
    expect(readiness.version).toBe('12.2');
  });

  it('显式目录无效时不再回退到环境变量', () => {
    const broken = temp('ghidra-broken');
    const envInstall = writeGhidraInstall(temp('ghidra-env'));
    const jdk = writeJdk(temp('jdk-env'));
    const readiness = resolveGhidraReadiness({
      settings: settings({ 'disassembler.ghidraInstallDir': broken }),
      host: host({ env: { GHIDRA_INSTALL_DIR: envInstall, JAVA_HOME: jdk } }),
      storeRoot: temp('store-broken'),
    });
    expect(readiness.state).toBe('invalid');
    expect(readiness.installDir).toBeUndefined();
  });

  it('使用环境变量中的安装目录', () => {
    const install = writeGhidraInstall(temp('ghidra-env2'));
    const jdk = writeJdk(temp('jdk-env2'));
    const readiness = resolveGhidraReadiness({
      settings: settings(),
      host: host({ env: { GHIDRA_INSTALL_DIR: install, JAVA_HOME: jdk } }),
      storeRoot: temp('store-env'),
    });
    expect(readiness.state).toBe('ready');
    expect(readiness.source).toBe('env');
  });

  it('定位受管目录下的安装与 JDK', () => {
    const store = temp('ghidra-managed');
    const install = writeGhidraInstall(path.join(store, 'ghidra', 'ghidra_12.2_PUBLIC'));
    const jdk = writeJdk(path.join(store, 'ghidra', 'jdk', 'jdk-21.0.1'));
    const readiness = resolveGhidraReadiness({
      settings: settings(),
      host: host({ env: {} }),
      storeRoot: store,
    });
    expect(readiness.state).toBe('ready');
    expect(readiness.installDir).toBe(install);
    expect(readiness.javaHome).toBe(jdk);
    expect(readiness.source).toBe('managed');
  });

  it('找不到安装时明确 missing', () => {
    const readiness = resolveGhidraReadiness({
      settings: settings(),
      host: host({ env: {} }),
      storeRoot: temp('ghidra-missing'),
    });
    expect(readiness.state).toBe('missing');
    expect(readiness.reason).toContain('no Ghidra 12+ install');
  });

  it('缺少可用 JDK 时明确 jdk-missing', () => {
    const install = writeGhidraInstall(temp('ghidra-nojdk'));
    const readiness = resolveGhidraReadiness({
      settings: settings({ 'disassembler.ghidraInstallDir': install }),
      host: host({ env: { PATH: '' } }),
      storeRoot: temp('store-nojdk'),
    });
    expect(readiness.state).toBe('jdk-missing');
    expect(readiness.installDir).toBe(install);
    expect(readiness.reason).toContain('JDK 21+');
  });

  it('不支持的平台明确 unsupported', () => {
    const readiness = resolveGhidraReadiness({
      settings: settings(),
      host: host({ platform: 'win32', arch: 'arm64' }),
      storeRoot: temp('store-unsupported'),
    });
    expect(readiness.state).toBe('unsupported');
  });

  it('从用户提供的归档受管安装并校验', async () => {
    const root = temp('ghidra-archive');
    const zip = new JSZip();
    zip.file('ghidra_12.2_PUBLIC/Ghidra/application.properties', 'application.version=12.2\n');
    zip.file('ghidra_12.2_PUBLIC/Ghidra/Features/PyGhidra/lib/PyGhidra.jar', 'jar');
    const archive = writeTempFile(root, 'ghidra.zip', await zip.generateAsync({ type: 'nodebuffer' }));
    const target = path.join(root, 'managed', 'ghidra_12.2_PUBLIC');

    await expect(installGhidraFromArchive({ archivePath: archive, targetDir: target })).resolves.toBe(
      target,
    );
    expect(isGhidraInstallDir(target)).toBe(true);
  });

  it('归档无效时拒绝落位且不留下目标目录', async () => {
    const root = temp('ghidra-archive-bad');
    const zip = new JSZip();
    zip.file('readme.txt', 'not ghidra');
    const archive = writeTempFile(root, 'bad.zip', await zip.generateAsync({ type: 'nodebuffer' }));
    const target = path.join(root, 'managed', 'ghidra');

    await expect(
      installGhidraFromArchive({ archivePath: archive, targetDir: target }),
    ).rejects.toThrow('does not contain a Ghidra 12+ install');
    expect(isGhidraInstallDir(target)).toBe(false);
  });
});
