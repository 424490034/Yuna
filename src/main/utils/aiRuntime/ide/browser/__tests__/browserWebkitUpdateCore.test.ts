/**
 * @jest-environment node
 */
// info WebKit 离线更新测试：同版本跳过、真实更新与降级拒绝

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

describe('updateWebkitFromSource', () => {
  it('来源与已安装版本相同时跳过且不修改安装目录', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-update-same-');
    try {
      /** 来源目录 */
      const sourceDir = join(root, 'source');
      /** 目标安装目录 */
      const installDir = join(root, 'abkit');
      await writeFakeWebkitHost(sourceDir, '1.2.3');
      await installPrevious(installDir, '1.2.3');

      /** 更新结果 */
      const result = await updateWebkitFromSource({
        sourceDir,
        installDir,
        platform: PLATFORM,
      });

      expect(result).toMatchObject({
        status: 'skipped',
        reason: 'same-version',
        version: '1.2.3',
        installDir,
      });
      expect(await readInstalledVersion(installDir)).toBe('1.2.3');
      expect(fs.existsSync(join(installDir, 'VERSION.previous'))).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('来源版本更新时原子替换并记录回滚指针', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-update-');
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
      });

      expect(result).toMatchObject({
        status: 'updated',
        reason: 'updated',
        version: '2.0.0',
        previousVersion: '1.0.0',
        installDir,
      });
      expect(result.metadata.rollback).toEqual({
        version: '1.0.0',
        versionFile: join(installDir, 'VERSION.previous'),
      });
      expect(await readInstalledVersion(installDir)).toBe('2.0.0');
      expect((await fs.promises.readFile(join(installDir, 'VERSION.previous'), 'utf8')).trim()).toBe(
        '1.0.0',
      );
      expect(await probeInstalled(installDir)).toBe('2.0.0');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('未允许降级时拒绝较低的来源版本', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-update-downgrade-');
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
      });

      expect(result).toMatchObject({
        status: 'failed',
        reason: 'downgrade-rejected',
      });
      expect(await readInstalledVersion(installDir)).toBe('2.0.0');
      expect(await probeInstalled(installDir)).toBe('2.0.0');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
