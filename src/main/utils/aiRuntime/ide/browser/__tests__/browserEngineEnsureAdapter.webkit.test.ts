/**
 * @jest-environment node
 */
// info 开窗入口能力适配测试：默认真实 WebKit 探测与显式 Tern 可选能力接线

// info 隔离系统默认浏览器与中继扩展状态，仅验证 WebKit/Tern 探测接线
jest.mock('../browserRelayBrowser', () => ({
  detectDefaultBrowser: jest.fn(),
}));
jest.mock('../browserRelayCore', () => ({
  isBrowserRelayExtensionInstalled: jest.fn(async () => false),
}));

import { copyFile, chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createDefaultBrowserEngineProbes,
  resolveTernBrowserCapability,
} from '../browserEngineEnsureAdapter';
import { resolveAbkitHostName } from '../browserWebkitCore';

/** 创建测试用临时目录 */
async function makeTempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'yuna-adapter-'));
}

/** 创建可输出真实版本号的临时主机 */
async function createVersionedHost(dir: string): Promise<string> {
  const hostPath = join(dir, resolveAbkitHostName(process.platform));
  if (process.platform === 'win32') {
    await copyFile(process.execPath, hostPath);
    return hostPath;
  }
  await writeFile(hostPath, '#!/bin/sh\necho "ABKit 2.0.0"\n', { mode: 0o755 });
  await chmod(hostPath, 0o755);
  return hostPath;
}

describe('createDefaultBrowserEngineProbes WebKit 接线', () => {
  it('显式配置真实主机时 webkit 报告可用', async () => {
    const dir = await makeTempDir();
    const previous = process.env.YUNA_WEBKIT_EXECUTABLE;
    try {
      const hostPath = await createVersionedHost(dir);
      process.env.YUNA_WEBKIT_EXECUTABLE = hostPath;
      const probe = createDefaultBrowserEngineProbes().probes.webkit;
      expect(probe).toBeDefined();
      const result = await probe?.('webkit');
      expect(result).toMatchObject({
        available: true,
        executablePath: hostPath,
      });
    } finally {
      if (previous === undefined) {
        delete process.env.YUNA_WEBKIT_EXECUTABLE;
      } else {
        process.env.YUNA_WEBKIT_EXECUTABLE = previous;
      }
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('主机不可用时 webkit 报告不可用而非默认可用', async () => {
    const dir = await makeTempDir();
    const previous = process.env.YUNA_WEBKIT_EXECUTABLE;
    try {
      process.env.YUNA_WEBKIT_EXECUTABLE = join(dir, 'missing-host');
      const probe = createDefaultBrowserEngineProbes().probes.webkit;
      const result = await probe?.('webkit');
      expect(result).toMatchObject({ available: false });
      expect(result?.reason).toContain('missing');
    } finally {
      if (previous === undefined) {
        delete process.env.YUNA_WEBKIT_EXECUTABLE;
      } else {
        process.env.YUNA_WEBKIT_EXECUTABLE = previous;
      }
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('resolveTernBrowserCapability 显式接线', () => {
  it('未处于 Tern 面板时显式报告不可用', async () => {
    const capability = await resolveTernBrowserCapability({ env: {} });
    expect(capability).toMatchObject({
      kind: 'tern',
      available: false,
      reason: 'not-in-tern-pane',
    });
  });
});
