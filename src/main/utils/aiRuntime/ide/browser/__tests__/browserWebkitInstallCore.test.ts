/**
 * @jest-environment node
 */
// info WebKit 离线安装测试：真实主机校验、暂存切换、版本记录与发布失败回滚

import fs from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { probeWebkitHost } from '../browserWebkitCore';
import { installWebkitFromSource } from '../browserWebkitInstallCore';
import {
  makeWebkitTempDir,
  TEST_HOST_NAME,
  writeFakeWebkitHost,
  writeVersionFile,
} from './helpers/webkitInstallFixtures';

/** 当前测试平台 */
const PLATFORM = process.platform;

/** 读取安装目录中的版本记录 */
async function readInstalledVersion(installDir: string): Promise<string> {
  return (await fs.promises.readFile(join(installDir, 'VERSION'), 'utf8')).trim();
}

describe('installWebkitFromSource', () => {
  it('从来源目录完成首次离线安装并写入版本元数据', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-install-');
    try {
      /** 来源目录 */
      const sourceDir = join(root, 'source');
      /** 目标安装目录 */
      const installDir = join(root, 'abkit');
      await writeFakeWebkitHost(sourceDir, '1.2.3');

      /** 安装结果 */
      const result = await installWebkitFromSource({
        sourceDir,
        installDir,
        platform: PLATFORM,
      });

      expect(result).toMatchObject({
        status: 'installed',
        reason: 'installed',
        version: '1.2.3',
        installDir,
      });
      expect(result.metadata).toMatchObject({
        installDir,
        versionFile: join(installDir, 'VERSION'),
        recordedVersion: '1.2.3',
      });
      expect(result.metadata.rollback).toBeUndefined();
      expect(await readInstalledVersion(installDir)).toBe('1.2.3');
      expect(fs.existsSync(join(installDir, 'VERSION.previous'))).toBe(false);

      /** 安装后真实探测结果 */
      const probe = await probeWebkitHost({
        configuredPath: join(installDir, TEST_HOST_NAME),
        env: {},
      });
      expect(probe).toMatchObject({ available: true, version: '1.2.3' });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('安装时保留旧版本记录与期望版本钉住', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-install-meta-');
    try {
      /** 来源目录 */
      const sourceDir = join(root, 'source');
      /** 目标安装目录 */
      const installDir = join(root, 'abkit');
      await writeFakeWebkitHost(installDir, '1.0.0');
      await writeVersionFile(installDir, '1.0.0');
      await writeVersionFile(installDir, '9.9.9', 'VERSION.expected');
      await writeFakeWebkitHost(sourceDir, '2.0.0');

      /** 安装结果 */
      const result = await installWebkitFromSource({
        sourceDir,
        installDir,
        platform: PLATFORM,
      });

      expect(result).toMatchObject({
        status: 'installed',
        version: '2.0.0',
        previousVersion: '1.0.0',
      });
      expect(result.metadata.expectedVersion).toBe('9.9.9');
      expect(result.metadata.rollback).toEqual({
        version: '1.0.0',
        versionFile: join(installDir, 'VERSION.previous'),
      });
      expect(await readInstalledVersion(installDir)).toBe('2.0.0');
      expect((await fs.promises.readFile(join(installDir, 'VERSION.previous'), 'utf8')).trim()).toBe(
        '1.0.0',
      );
      expect((await fs.promises.readFile(join(installDir, 'VERSION.expected'), 'utf8')).trim()).toBe(
        '9.9.9',
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('来源目录缺少主机时诚实失败且不创建安装目录', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-install-invalid-');
    try {
      /** 来源目录 */
      const sourceDir = join(root, 'source');
      /** 目标安装目录 */
      const installDir = join(root, 'abkit');
      await fs.promises.mkdir(sourceDir, { recursive: true });

      /** 安装结果 */
      const result = await installWebkitFromSource({
        sourceDir,
        installDir,
        platform: PLATFORM,
      });

      expect(result).toMatchObject({ status: 'failed', reason: 'source-missing' });
      expect(fs.existsSync(installDir)).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('来源版本记录与真实主机版本不一致时拒绝安装', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-install-mismatch-');
    try {
      /** 来源目录 */
      const sourceDir = join(root, 'source');
      /** 目标安装目录 */
      const installDir = join(root, 'abkit');
      await writeFakeWebkitHost(sourceDir, '1.2.3');
      await writeVersionFile(sourceDir, '2.0.0');

      /** 安装结果 */
      const result = await installWebkitFromSource({
        sourceDir,
        installDir,
        platform: PLATFORM,
      });

      expect(result).toMatchObject({ status: 'failed', reason: 'version-mismatch' });
      expect(fs.existsSync(installDir)).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('调用方期望版本与来源主机不一致时拒绝安装', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-install-expected-');
    try {
      /** 来源目录 */
      const sourceDir = join(root, 'source');
      /** 目标安装目录 */
      const installDir = join(root, 'abkit');
      await writeFakeWebkitHost(sourceDir, '1.2.3');

      /** 安装结果 */
      const result = await installWebkitFromSource({
        sourceDir,
        installDir,
        platform: PLATFORM,
        expectedVersion: '9.9.9',
      });

      expect(result).toMatchObject({ status: 'failed', reason: 'version-mismatch' });
      expect(fs.existsSync(installDir)).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('来源目录与安装目录重叠时拒绝不安全的路径', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-install-unsafe-');
    try {
      /** 目标安装目录 */
      const installDir = join(root, 'abkit');
      await writeFakeWebkitHost(installDir, '1.0.0');
      await writeVersionFile(installDir, '1.0.0');

      /** 安装结果 */
      const result = await installWebkitFromSource({
        sourceDir: installDir,
        installDir,
        platform: PLATFORM,
      });

      expect(result).toMatchObject({ status: 'failed', reason: 'unsafe-source-path' });
      expect(await readInstalledVersion(installDir)).toBe('1.0.0');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

});
