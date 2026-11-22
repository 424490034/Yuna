/**
 * @jest-environment node
 */
// info WebKit/ABKit 主机探测测试：真实可执行文件、真实 execFile 版本输出与安装元数据

import { copyFile, mkdir, mkdtemp, rm, writeFile, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  inspectAbkitInstall,
  probeWebkitHost,
  resolveAbkitHostName,
  resolveAbkitHostPath,
  resolveAbkitInstallDir,
} from '../browserWebkitCore';

/** 创建测试用临时目录 */
async function makeTempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'yuna-webkit-'));
}

/** 创建可输出真实版本号的临时可执行主机 */
async function createVersionedHost(dir: string): Promise<{
  hostPath: string;
  expectedVersion: string;
}> {
  const hostPath = join(dir, resolveAbkitHostName(process.platform));
  if (process.platform === 'win32') {
    // info Windows 缺少可执行脚本解释器，复制当前 Node 可执行文件作为真实主机
    await copyFile(process.execPath, hostPath);
    return { hostPath, expectedVersion: process.version.replace(/^v/, '') };
  }
  // info POSIX 使用真实 shell 脚本，并以可执行权限落盘
  await writeFile(hostPath, '#!/bin/sh\necho "ABKit 1.2.3"\n', { mode: 0o755 });
  await chmod(hostPath, 0o755);
  return { hostPath, expectedVersion: '1.2.3' };
}

/** 创建会以非零状态退出的临时主机（版本查询失败） */
async function createFailingHost(dir: string): Promise<string> {
  const hostPath = join(dir, resolveAbkitHostName(process.platform));
  if (process.platform === 'win32') {
    const systemRoot = process.env.SystemRoot ?? 'C:\\Windows';
    // info where.exe 对 --version 参数返回非零状态，真实模拟版本查询失败
    await copyFile(join(systemRoot, 'System32', 'where.exe'), hostPath);
    return hostPath;
  }
  // info POSIX 脚本直接退出非零状态
  await writeFile(hostPath, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  await chmod(hostPath, 0o755);
  return hostPath;
}

describe('WebKit/ABKit 默认路径与安装元数据', () => {
  it('按平台解析 ABKit 安装目录与主机文件名', () => {
    const homeDir = join(tmpdir(), 'yuna-home');
    expect(resolveAbkitInstallDir({ homeDir })).toBe(
      join(homeDir, '.o2', 'lib', 'abkit'),
    );
    expect(resolveAbkitHostName('win32')).toBe('ABHost.exe');
    expect(resolveAbkitHostName('darwin')).toBe('ABHost');
    expect(resolveAbkitHostName('linux')).toBe('ABHost');
    expect(resolveAbkitHostPath({ homeDir, platform: 'win32' })).toBe(
      join(homeDir, '.o2', 'lib', 'abkit', 'ABHost.exe'),
    );
  });

  it('缺失主机报告 missing，存在主机但无版本记录报告 stale', async () => {
    const homeDir = await makeTempDir();
    try {
      const installDir = resolveAbkitInstallDir({ homeDir });
      const missing = await inspectAbkitInstall({ homeDir });
      expect(missing).toMatchObject({
        installDir,
        missing: true,
        hostExists: false,
        stale: false,
      });

      await mkdir(installDir, { recursive: true });
      await writeFile(join(installDir, resolveAbkitHostName(process.platform)), 'host');
      const present = await inspectAbkitInstall({ homeDir });
      expect(present).toMatchObject({
        installDir,
        missing: false,
        hostExists: true,
        stale: true,
      });
      expect(present.recordedVersion).toBeUndefined();

      await writeFile(join(installDir, 'VERSION'), '1.2.3\n');
      const versioned = await inspectAbkitInstall({ homeDir });
      expect(versioned).toMatchObject({
        recordedVersion: '1.2.3',
        stale: false,
      });
    } finally {
      await rm(homeDir, { recursive: true, force: true });
    }
  });
});

describe('probeWebkitHost', () => {
  it('通过 YUNA_WEBKIT_EXECUTABLE 覆盖路径并返回真实版本', async () => {
    const dir = await makeTempDir();
    try {
      const { hostPath, expectedVersion } = await createVersionedHost(dir);
      const result = await probeWebkitHost({
        env: { YUNA_WEBKIT_EXECUTABLE: hostPath },
        homeDir: dir,
      });

      expect(result).toMatchObject({
        available: true,
        executablePath: hostPath,
        version: expectedVersion,
      });
      expect(result.failure).toBeUndefined();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('未配置时使用用户主目录下的 ABKit 默认主机', async () => {
    const homeDir = await makeTempDir();
    try {
      const installDir = resolveAbkitInstallDir({ homeDir });
      await mkdir(installDir, { recursive: true });
      const { hostPath, expectedVersion } = await createVersionedHost(installDir);
      await writeFile(join(installDir, 'VERSION'), `${expectedVersion}\n`);

      const result = await probeWebkitHost({ env: {}, homeDir });

      expect(result).toMatchObject({
        available: true,
        executablePath: hostPath,
        version: expectedVersion,
        installDir,
        recordedVersion: expectedVersion,
        stale: false,
      });
    } finally {
      await rm(homeDir, { recursive: true, force: true });
    }
  });

  it('主机不存在时诚实报告 missing', async () => {
    const dir = await makeTempDir();
    try {
      const missingPath = join(dir, resolveAbkitHostName(process.platform));
      const result = await probeWebkitHost({
        env: { YUNA_WEBKIT_EXECUTABLE: missingPath },
        homeDir: dir,
      });

      expect(result).toMatchObject({
        available: false,
        failure: 'missing',
      });
      expect(result.version).toBeUndefined();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('普通文件不可执行时报告 not-executable', async () => {
    const dir = await makeTempDir();
    try {
      const filePath = join(dir, 'ABHost.txt');
      await writeFile(filePath, 'not an executable host');
      const result = await probeWebkitHost({
        env: { YUNA_WEBKIT_EXECUTABLE: filePath },
        homeDir: dir,
      });

      expect(result).toMatchObject({
        available: false,
        failure: 'not-executable',
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('版本查询失败时报告 version-failed 且不伪造版本', async () => {
    const dir = await makeTempDir();
    try {
      const hostPath = await createFailingHost(dir);
      const result = await probeWebkitHost({
        env: { YUNA_WEBKIT_EXECUTABLE: hostPath },
        homeDir: dir,
        versionTimeoutMs: 2_000,
      });

      expect(result).toMatchObject({
        available: false,
        failure: 'version-failed',
        executablePath: hostPath,
      });
      expect(result.version).toBeUndefined();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
