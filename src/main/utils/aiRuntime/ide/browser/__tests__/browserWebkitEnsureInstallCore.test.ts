/**
 * @jest-environment node
 */
// info WebKit 开窗安装核心测试：缺失安装、过期更新、来源拒绝、非法来源与就绪跳过

import fs from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { ensureWebkitInstalled } from '../browserWebkitEnsureInstallCore';
import {
  makeWebkitTempDir,
  writeFakeWebkitHost,
  writeVersionFile,
} from './helpers/webkitInstallFixtures';

/** 当前测试平台 */
const PLATFORM = process.platform;

// info Windows 上真实可执行文件探测较慢，放宽单测超时避免误判
jest.setTimeout(20_000);

/** 构造指向独立安装目录的开窗安装选项 */
function optionsOf(root: string, sourceDir?: string) {
  return {
    installDir: join(root, 'abkit'),
    homeDir: root,
    platform: PLATFORM,
    allowInstall: true,
    ...(sourceDir ? { sourceDir } : {}),
  };
}

/** 读取安装目录中的版本记录 */
async function readInstalledVersion(installDir: string): Promise<string> {
  return (await fs.promises.readFile(join(installDir, 'VERSION'), 'utf8')).trim();
}

describe('ensureWebkitInstalled 安装与更新', () => {
  it('缺宿主且显式允许安装时完成安装并重探成功', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-ensure-install-');
    try {
      /** 来源目录 */
      const sourceDir = join(root, 'source');
      await writeFakeWebkitHost(sourceDir, '1.2.3');

      /** 安装结果 */
      const result = await ensureWebkitInstalled(optionsOf(root, sourceDir));
      expect(result).toMatchObject({
        status: 'installed',
        ok: true,
        version: '1.2.3',
        installDir: join(root, 'abkit'),
      });
      expect(result.hostPath).toContain('ABHost');
      expect(await readInstalledVersion(join(root, 'abkit'))).toBe('1.2.3');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('宿主过期时执行更新并保留上一版本', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-ensure-update-');
    try {
      /** 安装目录 */
      const installDir = join(root, 'abkit');
      /** 新版本来源目录 */
      const sourceDir = join(root, 'source');
      await writeFakeWebkitHost(installDir, '1.0.0');
      await writeVersionFile(installDir, '2.0.0', 'VERSION.expected');
      await writeFakeWebkitHost(sourceDir, '2.0.0');

      /** 更新结果 */
      const result = await ensureWebkitInstalled(optionsOf(root, sourceDir));
      expect(result).toMatchObject({
        status: 'updated',
        ok: true,
        version: '2.0.0',
        previousVersion: '1.0.0',
      });
      expect(await readInstalledVersion(installDir)).toBe('2.0.0');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('已就绪宿主直接跳过且不改动安装目录', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-ensure-ready-');
    try {
      /** 安装目录 */
      const installDir = join(root, 'abkit');
      /** 来源目录 */
      const sourceDir = join(root, 'source');
      await writeFakeWebkitHost(installDir, '1.0.0');
      await writeVersionFile(installDir, '1.0.0');
      await writeFakeWebkitHost(sourceDir, '2.0.0');

      /** 跳过结果 */
      const result = await ensureWebkitInstalled(optionsOf(root, sourceDir));
      expect(result).toMatchObject({ status: 'skipped', ok: true, version: '1.0.0' });
      expect(await readInstalledVersion(installDir)).toBe('1.0.0');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('ensureWebkitInstalled 显式拒绝', () => {
  it('缺少来源目录时阻塞且不创建安装目录', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-ensure-nosource-');
    try {
      /** 安装目录 */
      const installDir = join(root, 'abkit');

      /** 阻塞结果 */
      const result = await ensureWebkitInstalled(optionsOf(root));
      expect(result).toMatchObject({ status: 'blocked', ok: false, installDir });
      expect(result.detail).toContain('来源');
      expect(fs.existsSync(installDir)).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('未显式允许安装时即使有来源也保持阻塞', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-ensure-noallow-');
    try {
      /** 来源目录 */
      const sourceDir = join(root, 'source');
      await writeFakeWebkitHost(sourceDir, '1.0.0');

      /** 阻塞结果 */
      const result = await ensureWebkitInstalled({
        ...optionsOf(root, sourceDir),
        allowInstall: false,
      });
      expect(result).toMatchObject({ status: 'blocked', ok: false });
      expect(result.detail).toContain('allowInstall');
      expect(fs.existsSync(join(root, 'abkit'))).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('非法来源诚实失败且不创建安装目录', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-webkit-ensure-invalid-');
    try {
      /** 空来源目录 */
      const sourceDir = join(root, 'source');
      /** 安装目录 */
      const installDir = join(root, 'abkit');
      await fs.promises.mkdir(sourceDir, { recursive: true });

      /** 失败结果 */
      const result = await ensureWebkitInstalled(optionsOf(root, sourceDir));
      expect(result).toMatchObject({ status: 'failed', ok: false, installDir });
      expect(result.detail).toContain('来源主机不存在');
      expect(fs.existsSync(installDir)).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
