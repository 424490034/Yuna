/**
 * @jest-environment node
 */
// info WebKit 更新策略测试：允许降级、期望版本、缺失主机与不安全路径

import fs from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { probeWebkitHost } from '../browserWebkitCore';
import { updateWebkitFromSource } from '../browserWebkitUpdateCore';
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

/** 准备已安装的旧版本 */
async function installPrevious(installDir: string, version: string): Promise<void> {
  await writeFakeWebkitHost(installDir, version);
  await writeVersionFile(installDir, version);
}

/** 探测量指定安装目录的真实主机版本 */
async function probeInstalled(installDir: string): Promise<string | undefined> {
  /** 真实探测结果 */
  const probe = await probeWebkitHost({
    configuredPath: join(installDir, TEST_HOST_NAME),
    env: {},
  });
  return probe.version;
}

describe('updateWebkitFromSource 策略', () => {
  it('显式允许降级时替换为较低版本', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-update-allow-down-');
    try {
      /** 来源目录 */
      const sourceDir = join(root, 'source');
      /** 目标安装目录 */
      const installDir = join(root, 'abkit');
      await writeFakeWebkitHost(sourceDir, '1.0.0');
      await installPrevious(installDir, '2.0.0');

      /** 更新结果 */
      const result = await updateWebkitFromSource({
        sourceDir,
        installDir,
        platform: PLATFORM,
        allowDowngrade: true,
      });

      expect(result).toMatchObject({
        status: 'updated',
        version: '1.0.0',
        previousVersion: '2.0.0',
      });
      expect(await probeInstalled(installDir)).toBe('1.0.0');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('来源版本不满足期望版本时拒绝更新', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-update-expected-');
    try {
      /** 来源目录 */
      const sourceDir = join(root, 'source');
      /** 目标安装目录 */
      const installDir = join(root, 'abkit');
      await writeFakeWebkitHost(sourceDir, '2.0.0');
      await installPrevious(installDir, '1.0.0');

      /** 更新结果 */
      const result = await updateWebkitFromSource({
        sourceDir,
        installDir,
        platform: PLATFORM,
        expectedVersion: '3.0.0',
      });

      expect(result).toMatchObject({
        status: 'failed',
        reason: 'expected-version-mismatch',
      });
      expect(await readInstalledVersion(installDir)).toBe('1.0.0');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('主机缺失时报告 needs-install 而不伪造安装', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-update-needs-');
    try {
      /** 来源目录 */
      const sourceDir = join(root, 'source');
      /** 目标安装目录 */
      const installDir = join(root, 'abkit');
      await writeFakeWebkitHost(sourceDir, '1.0.0');

      /** 更新结果 */
      const result = await updateWebkitFromSource({
        sourceDir,
        installDir,
        platform: PLATFORM,
      });

      expect(result).toMatchObject({
        status: 'needs-install',
        reason: 'host-missing',
        installDir,
      });
      expect(fs.existsSync(installDir)).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('来源目录与安装目录重叠时拒绝不安全的路径', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-update-unsafe-');
    try {
      /** 目标安装目录 */
      const installDir = join(root, 'abkit');
      await installPrevious(installDir, '1.0.0');

      /** 更新结果 */
      const result = await updateWebkitFromSource({
        sourceDir: installDir,
        installDir,
        platform: PLATFORM,
      });

      expect(result).toMatchObject({
        status: 'failed',
        reason: 'unsafe-source-path',
      });
      expect(await readInstalledVersion(installDir)).toBe('1.0.0');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('来源目录缺少主机时诚实失败并保留旧版本', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-update-invalid-');
    try {
      /** 来源目录 */
      const sourceDir = join(root, 'source');
      /** 目标安装目录 */
      const installDir = join(root, 'abkit');
      await fs.promises.mkdir(sourceDir, { recursive: true });
      await installPrevious(installDir, '1.0.0');

      /** 更新结果 */
      const result = await updateWebkitFromSource({
        sourceDir,
        installDir,
        platform: PLATFORM,
      });

      expect(result).toMatchObject({ status: 'failed', reason: 'source-missing' });
      expect(await readInstalledVersion(installDir)).toBe('1.0.0');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
