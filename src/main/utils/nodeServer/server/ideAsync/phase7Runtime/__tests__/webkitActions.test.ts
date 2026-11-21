/**
 * @jest-environment node
 */
/**
 * WebKit 域动作测试 — 离线安装、更新、回滚、状态与路径/并发安全。
 */

import fs from 'node:fs';
import path from 'node:path';

import {
  TEST_HOST_NAME,
  writeFakeWebkitHost,
} from '../../../../../aiRuntime/ide/browser/__tests__/helpers/webkitInstallFixtures';
import {
  callFailure,
  callOk,
  callRaw,
  makeTempDir,
  removeTempDir,
} from './helpers/rpcTestUtils';

/** 读取安装目录中的版本记录 */
function readInstalledVersion(installDir: string): string {
  return fs.readFileSync(path.join(installDir, 'VERSION'), 'utf8').trim();
}

describe('webkit 域动作', () => {
  jest.setTimeout(40_000);

  it('缺少来源目录时返回 invalid-payload', async () => {
    /** 临时根目录 */
    const root = makeTempDir('phase7-webkit-missing-source-');
    try {
      await callFailure('webkit', 'install', { installDir: path.join(root, 'abkit') }, 'invalid-payload');
    } finally {
      removeTempDir(root);
    }
  });

  it('缺少安装目录时返回 invalid-payload', async () => {
    /** 临时根目录 */
    const root = makeTempDir('phase7-webkit-missing-target-');
    try {
      await callFailure('webkit', 'install', { sourceDir: root }, 'invalid-payload');
    } finally {
      removeTempDir(root);
    }
  });

  it('更新与回滚缺少来源目录时返回 invalid-payload', async () => {
    /** 临时根目录 */
    const root = makeTempDir('phase7-webkit-missing-update-');
    try {
      /** 安装目录 */
      const installDir = path.join(root, 'abkit');
      await callFailure('webkit', 'update', { installDir }, 'invalid-payload');
      await callFailure('webkit', 'rollback', { installDir }, 'invalid-payload');
    } finally {
      removeTempDir(root);
    }
  });

  it('来源目录为 URL 或相对路径时返回 unsafe-input', async () => {
    /** 临时根目录 */
    const root = makeTempDir('phase7-webkit-unsafe-');
    try {
      /** 安装目录 */
      const installDir = path.join(root, 'abkit');
      await callFailure(
        'webkit',
        'install',
        { sourceDir: 'https://example.com/abkit', installDir },
        'unsafe-input',
      );
      await callFailure('webkit', 'install', { sourceDir: 'relative-source', installDir }, 'unsafe-input');
    } finally {
      removeTempDir(root);
    }
  });

  it('提供安装目录时 status 返回安装器生命周期', async () => {
    /** 临时根目录 */
    const root = makeTempDir('phase7-webkit-status-');
    try {
      /** 状态数据 */
      const data = await callOk('webkit', 'status', { installDir: path.join(root, 'abkit') });
      expect(data.domain).toBe('webkit');
      /** 安装器状态 */
      const installer = data.installer as { state: string; needsInstall: boolean } | undefined;
      expect(installer?.state).toBe('missing');
      expect(installer?.needsInstall).toBe(true);
    } finally {
      removeTempDir(root);
    }
  });

  it('从本地来源完成安装、更新与回滚', async () => {
    /** 临时根目录 */
    const root = makeTempDir('phase7-webkit-lifecycle-');
    try {
      /** 安装目录 */
      const installDir = path.join(root, 'abkit');
      /** 旧版本来源 */
      const oldSource = path.join(root, 'source-old');
      /** 新版本来源 */
      const newSource = path.join(root, 'source-new');
      await writeFakeWebkitHost(oldSource, '1.0.0');
      await writeFakeWebkitHost(newSource, '2.0.0');

      /** 安装数据 */
      const installed = await callOk('webkit', 'install', {
        sourceDir: oldSource,
        installDir,
        versionTimeoutMs: 10_000,
      });
      /** 安装结果 */
      const installResult = installed.result as { status: string; version?: string } | undefined;
      expect(installResult?.status).toBe('installed');
      expect(installResult?.version).toBe('1.0.0');
      expect(readInstalledVersion(installDir)).toBe('1.0.0');

      /** 更新数据 */
      const updated = await callOk('webkit', 'update', {
        sourceDir: newSource,
        installDir,
        versionTimeoutMs: 10_000,
      });
      /** 更新结果 */
      const updateResult = updated.result as { status: string; version?: string } | undefined;
      expect(updateResult?.status).toBe('updated');
      expect(updateResult?.version).toBe('2.0.0');
      expect(readInstalledVersion(installDir)).toBe('2.0.0');

      /** 回滚数据 */
      const rolledBack = await callOk('webkit', 'rollback', {
        sourceDir: oldSource,
        installDir,
        versionTimeoutMs: 10_000,
      });
      /** 回滚结果 */
      const rollbackResult = rolledBack.result as { status: string; version?: string } | undefined;
      expect(rollbackResult?.status).toBe('rolled-back');
      expect(rollbackResult?.version).toBe('1.0.0');
      expect(readInstalledVersion(installDir)).toBe('1.0.0');

      /** 安装后状态 */
      const status = await callOk('webkit', 'status', { installDir, versionTimeoutMs: 10_000 });
      expect(status.available).toBe(true);
      /** 安装器状态 */
      const installer = status.installer as { state: string; version?: string } | undefined;
      expect(installer?.state).toBe('ready');
      expect(installer?.version).toBe('1.0.0');
      expect(fs.existsSync(path.join(installDir, TEST_HOST_NAME))).toBe(true);
    } finally {
      removeTempDir(root);
    }
  });

  it('并发安装时拒绝第二个操作', async () => {
    /** 临时根目录 */
    const root = makeTempDir('phase7-webkit-busy-');
    try {
      /** 安装目录 */
      const installDir = path.join(root, 'abkit');
      /** 来源目录 */
      const sourceDir = path.join(root, 'source');
      await writeFakeWebkitHost(sourceDir, '3.0.0');
      /** 并发响应 */
      const responses = await Promise.all([
        callRaw('webkit', 'install', { sourceDir, installDir, versionTimeoutMs: 10_000 }),
        callRaw('webkit', 'install', { sourceDir, installDir, versionTimeoutMs: 10_000 }),
      ]);
      expect(responses.some((item) => !item.ok && item.code === 'denied')).toBe(true);
      expect(responses.some((item) => item.ok)).toBe(true);
    } finally {
      removeTempDir(root);
    }
  });
});
