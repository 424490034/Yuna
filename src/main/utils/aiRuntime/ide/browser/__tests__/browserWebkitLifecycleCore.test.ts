/**
 * @jest-environment node
 */
// info WebKit 生命周期测试：真实主机探测、版本钉住、更新判断与回滚指针

import { chmod, copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  resolveAbkitHostName,
  resolveAbkitInstallDir,
} from '../browserWebkitCore';
import { resolveWebkitLifecycle } from '../browserWebkitLifecycleCore';

/** 创建测试用临时目录 */
async function makeTempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'yuna-webkit-life-'));
}

/** 创建可输出真实版本号的临时主机 */
async function createVersionedHost(
  installDir: string,
): Promise<{ hostPath: string; version: string }> {
  /** 平台对应的主机路径 */
  const hostPath = join(installDir, resolveAbkitHostName(process.platform));
  await mkdir(installDir, { recursive: true });
  if (process.platform === 'win32') {
    await copyFile(process.execPath, hostPath);
    return { hostPath, version: process.version.replace(/^v/, '') };
  }
  await writeFile(hostPath, '#!/bin/sh\necho "ABKit 3.4.5"\n', { mode: 0o755 });
  await chmod(hostPath, 0o755);
  return { hostPath, version: '3.4.5' };
}

describe('resolveWebkitLifecycle', () => {
  it('主机缺失时显式报告 missing 与需要安装', async () => {
    /** 临时用户主目录 */
    const homeDir = await makeTempDir();
    try {
      /** 生命周期结果 */
      const result = await resolveWebkitLifecycle({ probe: { homeDir, env: {} } });
      expect(result).toMatchObject({
        state: 'missing',
        available: false,
        needsInstall: true,
        updateNeeded: false,
        failure: 'missing',
      });
      expect(result.metadata.installDir).toBe(resolveAbkitInstallDir({ homeDir }));
    } finally {
      await rm(homeDir, { recursive: true, force: true });
    }
  });

  it('主机与版本记录一致时报告 ready', async () => {
    /** 临时用户主目录 */
    const homeDir = await makeTempDir();
    try {
      /** ABKit 安装目录 */
      const installDir = resolveAbkitInstallDir({ homeDir });
      /** 真实版本主机 */
      const { hostPath, version } = await createVersionedHost(installDir);
      await writeFile(join(installDir, 'VERSION'), `${version}\n`);
      /** 生命周期结果 */
      const result = await resolveWebkitLifecycle({ probe: { homeDir, env: {} } });
      expect(result).toMatchObject({
        state: 'ready',
        available: true,
        needsInstall: false,
        updateNeeded: false,
        version,
        executablePath: hostPath,
      });
      expect(result.metadata.recordedVersion).toBe(version);
    } finally {
      await rm(homeDir, { recursive: true, force: true });
    }
  });

  it('与钉住版本不一致时报告 stale 且需要更新', async () => {
    /** 临时用户主目录 */
    const homeDir = await makeTempDir();
    try {
      /** ABKit 安装目录 */
      const installDir = resolveAbkitInstallDir({ homeDir });
      /** 真实版本主机 */
      const { version } = await createVersionedHost(installDir);
      await writeFile(join(installDir, 'VERSION'), `${version}\n`);
      /** 生命周期结果 */
      const result = await resolveWebkitLifecycle({
        probe: { homeDir, env: {} },
        expectedVersion: '9.9.9',
      });
      expect(result).toMatchObject({
        state: 'stale',
        available: true,
        updateNeeded: true,
      });
      expect(result.metadata.expectedVersion).toBe('9.9.9');
    } finally {
      await rm(homeDir, { recursive: true, force: true });
    }
  });

  it('版本记录与真实版本不一致时报告 stale', async () => {
    /** 临时用户主目录 */
    const homeDir = await makeTempDir();
    try {
      /** ABKit 安装目录 */
      const installDir = resolveAbkitInstallDir({ homeDir });
      /** 真实版本主机 */
      const { version } = await createVersionedHost(installDir);
      await writeFile(join(installDir, 'VERSION'), '0.0.1\n');
      /** 生命周期结果 */
      const result = await resolveWebkitLifecycle({ probe: { homeDir, env: {} } });
      expect(result).toMatchObject({
        state: 'stale',
        available: true,
        updateNeeded: true,
        version,
      });
      expect(result.metadata.recordedVersion).toBe('0.0.1');
    } finally {
      await rm(homeDir, { recursive: true, force: true });
    }
  });

  it('主机不可执行时报告 failed 且不声称可用', async () => {
    /** 临时用户主目录 */
    const homeDir = await makeTempDir();
    try {
      /** ABKit 安装目录 */
      const installDir = resolveAbkitInstallDir({ homeDir });
      /** 平台对应的不可执行文件路径 */
      const filePath = join(
        installDir,
        process.platform === 'win32' ? 'ABHost.txt' : resolveAbkitHostName(process.platform),
      );
      await mkdir(installDir, { recursive: true });
      await writeFile(filePath, 'not an executable host');
      /** 生命周期结果 */
      const result = await resolveWebkitLifecycle({
        probe: { homeDir, env: { YUNA_WEBKIT_EXECUTABLE: filePath } },
      });
      expect(result).toMatchObject({
        state: 'failed',
        available: false,
        needsInstall: false,
        updateNeeded: false,
      });
      expect(result.version).toBeUndefined();
    } finally {
      await rm(homeDir, { recursive: true, force: true });
    }
  });

  it('读取版本钉住文件并暴露回滚指针', async () => {
    /** 临时用户主目录 */
    const homeDir = await makeTempDir();
    try {
      /** ABKit 安装目录 */
      const installDir = resolveAbkitInstallDir({ homeDir });
      /** 真实版本主机 */
      const { version } = await createVersionedHost(installDir);
      await writeFile(join(installDir, 'VERSION'), `${version}\n`);
      await writeFile(join(installDir, 'VERSION.expected'), `${version}\n`);
      await writeFile(join(installDir, 'VERSION.previous'), '2.0.0\n');
      /** 生命周期结果 */
      const result = await resolveWebkitLifecycle({ probe: { homeDir, env: {} } });
      expect(result.metadata.expectedVersion).toBe(version);
      expect(result.metadata.rollback).toEqual({
        version: '2.0.0',
        versionFile: join(installDir, 'VERSION.previous'),
      });
      expect(result.state).toBe('ready');
    } finally {
      await rm(homeDir, { recursive: true, force: true });
    }
  });
});
