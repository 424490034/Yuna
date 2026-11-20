/**
 * @jest-environment node
 */
// info WebKit 安装服务守卫测试：并发拒绝、发布失败回滚与上一版本回滚

import fs from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { probeWebkitHost } from '../browserWebkitCore';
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

/** 准备已安装的旧版本 */
async function installPrevious(installDir: string, version: string): Promise<void> {
  await writeFakeWebkitHost(installDir, version);
  await writeVersionFile(installDir, version);
}

/** 探测指定安装目录的真实主机版本 */
async function probeInstalled(installDir: string): Promise<string | undefined> {
  /** 真实探测结果 */
  const probe = await probeWebkitHost({
    configuredPath: join(installDir, TEST_HOST_NAME),
    env: {},
  });
  return probe.version;
}

describe('WebKit 安装服务并发与回滚', () => {
  it('同一时刻只允许一个操作，并发安装被显式拒绝', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-service-busy-');
    try {
      /** 来源目录 */
      const sourceDir = join(root, 'source');
      /** 安装服务 */
      const service = createService(root);
      await writeFakeWebkitHost(sourceDir, '1.0.0');

      /** 首个安装操作 */
      const first = service.install({ sourceDir });
      expect(service.progress()).toMatchObject({ operation: 'install', phase: 'validating' });
      /** 并发第二个安装操作 */
      const second = service.install({ sourceDir });
      /** 第二个安装结果 */
      const secondResult = await second;
      expect(secondResult).toMatchObject({
        status: 'failed',
        reason: 'operation-in-progress',
      });

      /** 首个安装结果 */
      const firstResult = await first;
      expect(firstResult).toMatchObject({ status: 'installed', version: '1.0.0' });
      expect((await service.status()).busy).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('发布切换失败时保留旧版本并返回失败原因', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-service-fail-');
    try {
      /** 来源目录 */
      const sourceDir = join(root, 'source');
      /** 安装目录 */
      const installDir = join(root, 'abkit');
      /** 安装服务 */
      const service = createService(root);
      await writeFakeWebkitHost(sourceDir, '2.0.0');
      await installPrevious(installDir, '1.0.0');
      /** 真实重命名实现 */
      const originalRename = fs.promises.rename.bind(fs.promises);
      /** 模拟暂存目录切换到目标目录失败 */
      const renameSpy = jest.spyOn(fs.promises, 'rename').mockImplementation(async (from, to) => {
        if (String(from).includes('.staging-') && String(to) === installDir) {
          /** 模拟的 IO 错误 */
          const error = new Error('EIO: simulated publish failure') as NodeJS.ErrnoException;
          error.code = 'EIO';
          throw error;
        }
        await originalRename(from, to);
      });
      try {
        /** 安装结果 */
        const result = await service.install({ sourceDir });
        expect(result).toMatchObject({
          status: 'failed',
          reason: 'install-failed',
          cause: 'publish-failed',
        });
      } finally {
        renameSpy.mockRestore();
      }

      expect(await readInstalledVersion(installDir)).toBe('1.0.0');
      expect(await probeInstalled(installDir)).toBe('1.0.0');
      /** 安装根目录残留项 */
      const leftovers = (await fs.promises.readdir(root)).filter(
        (name) => name.includes('.staging-') || name.includes('.backup-'),
      );
      expect(leftovers).toEqual([]);
      expect((await service.status()).state).toBe('ready');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('存在回滚指针时可用上一版本来源回滚', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-service-rollback-');
    try {
      /** 新版本来源目录 */
      const sourceDir = join(root, 'source-new');
      /** 旧版本来源目录 */
      const rollbackSource = join(root, 'source-old');
      /** 安装目录 */
      const installDir = join(root, 'abkit');
      /** 安装服务 */
      const service = createService(root);
      await writeFakeWebkitHost(sourceDir, '2.0.0');
      await writeFakeWebkitHost(rollbackSource, '1.0.0');
      await installPrevious(installDir, '1.0.0');
      await service.update({ sourceDir });

      /** 回滚结果 */
      const result = await service.rollback({ sourceDir: rollbackSource });
      expect(result).toMatchObject({
        status: 'rolled-back',
        version: '1.0.0',
        previousVersion: '2.0.0',
      });
      expect(await readInstalledVersion(installDir)).toBe('1.0.0');
      expect(await probeInstalled(installDir)).toBe('1.0.0');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('没有回滚指针时拒绝回滚且不触碰安装目录', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-service-no-rollback-');
    try {
      /** 安装目录 */
      const installDir = join(root, 'abkit');
      /** 回滚来源目录 */
      const rollbackSource = join(root, 'source-old');
      /** 安装服务 */
      const service = createService(root);
      await installPrevious(installDir, '1.0.0');
      await writeFakeWebkitHost(rollbackSource, '1.0.0');

      /** 回滚结果 */
      const result = await service.rollback({ sourceDir: rollbackSource });
      expect(result).toMatchObject({ status: 'failed', reason: 'rollback-unavailable' });
      expect(await readInstalledVersion(installDir)).toBe('1.0.0');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
