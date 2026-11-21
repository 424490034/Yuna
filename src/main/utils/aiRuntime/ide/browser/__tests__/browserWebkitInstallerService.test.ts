/**
 * @jest-environment node
 */
// info WebKit 安装服务测试：状态、首次安装、更新、同版本跳过与非法来源

import fs from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createWebkitInstallerService } from '../browserWebkitInstallerServiceCore';
import {
  makeWebkitTempDir,
  TEST_HOST_NAME,
  writeFakeWebkitHost,
  writeVersionFile,
} from './helpers/webkitInstallFixtures';

/** 当前测试平台 */
const PLATFORM = process.platform;

// info Windows 上真实可执行文件探测较慢，放宽单测超时避免误判
jest.setTimeout(20_000);

/** 在测试根目录创建指向独立安装目录的服务 */
function createService(root: string) {
  return createWebkitInstallerService({
    homeDir: root,
    installDir: join(root, 'abkit'),
    platform: PLATFORM,
  });
}

/** 读取安装目录中的版本记录 */
async function readInstalledVersion(installDir: string): Promise<string> {
  return (await fs.promises.readFile(join(installDir, 'VERSION'), 'utf8')).trim();
}

describe('createWebkitInstallerService', () => {
  it('未安装时状态报告 missing 与需要安装', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-service-status-');
    try {
      /** 安装服务 */
      const service = createService(root);
      /** 状态快照 */
      const status = await service.status();

      expect(status).toMatchObject({
        state: 'missing',
        available: false,
        needsInstall: true,
        updateNeeded: false,
        busy: false,
        operation: null,
      });
      expect(status.progress).toMatchObject({ operation: null, phase: 'idle' });
      expect(status.installDir).toBe(join(root, 'abkit'));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('从来源目录安装后在状态中报告 ready 与真实版本', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-service-install-');
    try {
      /** 来源目录 */
      const sourceDir = join(root, 'source');
      /** 安装服务 */
      const service = createService(root);
      await writeFakeWebkitHost(sourceDir, '1.2.3');

      /** 安装结果 */
      const result = await service.install({ sourceDir });
      expect(result).toMatchObject({
        status: 'installed',
        reason: 'installed',
        version: '1.2.3',
        installDir: join(root, 'abkit'),
      });
      expect(await readInstalledVersion(join(root, 'abkit'))).toBe('1.2.3');

      /** 安装后状态 */
      const status = await service.status();
      expect(status).toMatchObject({
        state: 'ready',
        available: true,
        needsInstall: false,
        updateNeeded: false,
        version: '1.2.3',
        hostPath: join(root, 'abkit', TEST_HOST_NAME),
      });
      expect(status.metadata.recordedVersion).toBe('1.2.3');
      expect(service.progress()).toMatchObject({ operation: 'install', phase: 'completed' });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('从来源目录更新并保留回滚元数据', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-service-update-');
    try {
      /** 安装目录 */
      const installDir = join(root, 'abkit');
      /** 新版本来源目录 */
      const sourceDir = join(root, 'source');
      /** 安装服务 */
      const service = createService(root);
      await writeFakeWebkitHost(installDir, '1.0.0');
      await writeVersionFile(installDir, '1.0.0');
      await writeFakeWebkitHost(sourceDir, '2.0.0');

      /** 更新结果 */
      const result = await service.update({ sourceDir });
      expect(result).toMatchObject({
        status: 'updated',
        reason: 'updated',
        version: '2.0.0',
        previousVersion: '1.0.0',
      });
      expect(result.metadata.rollback).toEqual({
        version: '1.0.0',
        versionFile: join(installDir, 'VERSION.previous'),
      });
      expect(await readInstalledVersion(installDir)).toBe('2.0.0');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('安装与更新在来源版本相同时显式跳过', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-service-skip-');
    try {
      /** 安装目录 */
      const installDir = join(root, 'abkit');
      /** 来源目录 */
      const sourceDir = join(root, 'source');
      /** 安装服务 */
      const service = createService(root);
      await writeFakeWebkitHost(installDir, '1.2.3');
      await writeVersionFile(installDir, '1.2.3');
      await writeFakeWebkitHost(sourceDir, '1.2.3');

      /** 安装跳过结果 */
      const installResult = await service.install({ sourceDir });
      expect(installResult).toMatchObject({ status: 'skipped', reason: 'same-version' });

      /** 更新跳过结果 */
      const updateResult = await service.update({ sourceDir });
      expect(updateResult).toMatchObject({ status: 'skipped', reason: 'same-version' });
      expect(await readInstalledVersion(installDir)).toBe('1.2.3');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('非法来源诚实失败且不创建安装目录', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-service-invalid-');
    try {
      /** 来源目录 */
      const sourceDir = join(root, 'source');
      /** 安装目录 */
      const installDir = join(root, 'abkit');
      /** 安装服务 */
      const service = createService(root);
      await fs.promises.mkdir(sourceDir, { recursive: true });

      /** 安装结果 */
      const result = await service.install({ sourceDir });
      expect(result).toMatchObject({
        status: 'failed',
        reason: 'install-failed',
        cause: 'source-missing',
      });
      expect(fs.existsSync(installDir)).toBe(false);
      expect(service.progress()).toMatchObject({ operation: 'install', phase: 'failed' });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
