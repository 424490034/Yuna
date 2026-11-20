/**
 * @jest-environment node
 */
// info WebKit 开窗安装守卫测试：安装服务忙碌与发布切换失败均显式暴露

import fs from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { ensureWebkitInstalled } from '../browserWebkitEnsureInstallCore';
import { createWebkitInstallerService } from '../browserWebkitInstallerServiceCore';
import { makeWebkitTempDir, writeFakeWebkitHost } from './helpers/webkitInstallFixtures';

/** 当前测试平台 */
const PLATFORM = process.platform;

// info Windows 上真实可执行文件探测较慢，放宽单测超时避免误判
jest.setTimeout(20_000);

/** 构造指向独立安装目录的服务选项 */
function serviceOptions(root: string) {
  return {
    installDir: join(root, 'abkit'),
    homeDir: root,
    platform: PLATFORM,
  };
}

/** 构造开窗安装选项 */
function optionsOf(root: string, sourceDir: string) {
  return {
    ...serviceOptions(root),
    sourceDir,
    allowInstall: true,
  };
}

describe('ensureWebkitInstalled 守卫', () => {
  it('安装服务忙碌时显式返回 busy', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-ensure-busy-');
    try {
      /** 来源目录 */
      const sourceDir = join(root, 'source');
      await writeFakeWebkitHost(sourceDir, '1.0.0');
      /** 安装服务 */
      const service = createWebkitInstallerService(serviceOptions(root));

      /** 首个安装操作 */
      const first = service.install({ sourceDir });
      /** 开窗安装结果 */
      const result = await ensureWebkitInstalled({
        ...optionsOf(root, sourceDir),
        service,
      });
      expect(result).toMatchObject({ status: 'busy', ok: false });
      expect(result.detail).toContain('进行中');

      await first;
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('发布切换失败时返回 failed 且不留下安装目录', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-ensure-fail-');
    try {
      /** 来源目录 */
      const sourceDir = join(root, 'source');
      /** 安装目录 */
      const installDir = join(root, 'abkit');
      await writeFakeWebkitHost(sourceDir, '2.0.0');
      /** 真实重命名实现 */
      const originalRename = fs.promises.rename.bind(fs.promises);
      /** 模拟暂存目录切换到目标目录失败 */
      const renameSpy = jest
        .spyOn(fs.promises, 'rename')
        .mockImplementation(async (from, to) => {
          if (String(from).includes('.staging-') && String(to) === installDir) {
            /** 模拟的 IO 错误 */
            const error = new Error('EIO: simulated publish failure') as NodeJS.ErrnoException;
            error.code = 'EIO';
            throw error;
          }
          await originalRename(from, to);
        });
      try {
        /** 失败结果 */
        const result = await ensureWebkitInstalled(optionsOf(root, sourceDir));
        expect(result).toMatchObject({ status: 'failed', ok: false, installDir });
        expect(result.detail).toContain('publish');
      } finally {
        renameSpy.mockRestore();
      }

      expect(fs.existsSync(installDir)).toBe(false);
      /** 安装根目录残留项 */
      const leftovers = (await fs.promises.readdir(root)).filter(
        (name) => name.includes('.staging-') || name.includes('.backup-'),
      );
      expect(leftovers).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
