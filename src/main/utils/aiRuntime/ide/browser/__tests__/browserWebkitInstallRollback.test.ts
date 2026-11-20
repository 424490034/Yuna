/**
 * @jest-environment node
 */
// info WebKit 安装回滚测试：发布切换失败时恢复旧版本并清理暂存与备份残留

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

describe('installWebkitFromSource 回滚', () => {
  it('发布切换失败时回滚并保留旧版本', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-install-rollback-');
    try {
      /** 来源目录 */
      const sourceDir = join(root, 'source');
      /** 目标安装目录 */
      const installDir = join(root, 'abkit');
      await writeFakeWebkitHost(sourceDir, '2.0.0');
      await writeFakeWebkitHost(installDir, '1.0.0');
      await writeVersionFile(installDir, '1.0.0');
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
        const result = await installWebkitFromSource({
          sourceDir,
          installDir,
          platform: PLATFORM,
        });
        expect(result).toMatchObject({ status: 'failed', reason: 'publish-failed' });
      } finally {
        renameSpy.mockRestore();
      }

      expect((await fs.promises.readFile(join(installDir, 'VERSION'), 'utf8')).trim()).toBe('1.0.0');
      /** 回滚后的真实探测结果 */
      const probe = await probeWebkitHost({
        configuredPath: join(installDir, TEST_HOST_NAME),
        env: {},
      });
      expect(probe).toMatchObject({ available: true, version: '1.0.0' });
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
