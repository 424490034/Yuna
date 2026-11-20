/**
 * @jest-environment node
 */
// info 开窗入口 WebKit 安装钩子测试：缺宿主安装成功、缺省不安装、未允许安装显式失败

// info 隔离系统默认浏览器与中继扩展状态，仅验证 WebKit 安装接线
jest.mock('../browserRelayBrowser', () => ({
  detectDefaultBrowser: jest.fn(),
}));
jest.mock('../browserRelayCore', () => ({
  isBrowserRelayExtensionInstalled: jest.fn(async () => false),
}));

import fs from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { openBrowserEnsureEngineGate } from '../browserEngineEnsureAdapter';
import type {
  BrowserEngineKind,
  BrowserEngineProbeInputs,
} from '../browserEngineCapabilityCore';
import {
  makeWebkitTempDir,
  writeFakeWebkitHost,
  writeVersionFile,
} from './helpers/webkitInstallFixtures';

/** 当前测试平台 */
const PLATFORM = process.platform;

// info Windows 上真实可执行文件探测较慢，放宽单测超时避免误判
jest.setTimeout(20_000);

/** 按 WebKit 是否可用构造注入探测器 */
function probesOf(webkitAvailable: boolean): BrowserEngineProbeInputs {
  /** 单个引擎的确定性探测结果 */
  const outcomeOf = (engine: BrowserEngineKind) => {
    if (engine === 'webkit') {
      return webkitAvailable
        ? { available: true }
        : { available: false, reason: 'webkit-missing' };
    }
    return engine === 'chromium'
      ? { available: true }
      : { available: false, reason: `${engine}-missing` };
  };
  return {
    probes: {
      chromium: () => outcomeOf('chromium'),
      edge: () => outcomeOf('edge'),
      webkit: () => outcomeOf('webkit'),
      relay: () => outcomeOf('relay'),
    },
  };
}

describe('openBrowserEnsureEngineGate WebKit 安装钩子', () => {
  it('缺宿主且显式提供来源与允许安装时装饰为 WebKit 成功', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-adapter-install-');
    try {
      /** 来源目录 */
      const sourceDir = join(root, 'source');
      await writeFakeWebkitHost(sourceDir, '1.2.3');

      /** 门禁结果 */
      const gate = await openBrowserEnsureEngineGate({
        engine: 'webkit',
        probeInputs: probesOf(false),
        webkitInstall: {
          sourceDir,
          allowInstall: true,
          installDir: join(root, 'abkit'),
          homeDir: root,
          platform: PLATFORM,
        },
      });

      expect(gate.failure).toBeUndefined();
      const decorated = gate.decorate({ ok: true });
      expect(decorated).toMatchObject({ ok: true, engine: 'webkit' });
      expect(decorated.engineExplanation).toContain('installed');
      expect(fs.existsSync(join(root, 'abkit'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('未提供安装钩子时保持默认不可用失败且不安装', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-adapter-default-');
    try {
      /** 门禁结果 */
      const gate = await openBrowserEnsureEngineGate({
        engine: 'webkit',
        probeInputs: probesOf(false),
      });

      expect(gate.failure?.error).toContain('browser-engine-unavailable');
      expect(fs.existsSync(join(root, 'abkit'))).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('提供钩子但未允许安装时显式失败为 blocked', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-adapter-blocked-');
    try {
      /** 来源目录 */
      const sourceDir = join(root, 'source');
      await writeFakeWebkitHost(sourceDir, '1.2.3');

      /** 门禁结果 */
      const gate = await openBrowserEnsureEngineGate({
        engine: 'webkit',
        probeInputs: probesOf(false),
        webkitInstall: {
          sourceDir,
          installDir: join(root, 'abkit'),
          homeDir: root,
          platform: PLATFORM,
        },
      });

      expect(gate.failure?.error).toContain('browser-engine-install-blocked');
      expect(gate.failure?.engine).toBe('webkit');
      expect(fs.existsSync(join(root, 'abkit'))).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('宿主已就绪时安装钩子返回 skipped 并放行', async () => {
    /** 测试根目录 */
    const root = await makeWebkitTempDir('yuna-adapter-ready-');
    try {
      /** 安装目录 */
      const installDir = join(root, 'abkit');
      /** 来源目录 */
      const sourceDir = join(root, 'source');
      await writeFakeWebkitHost(installDir, '1.0.0');
      await writeVersionFile(installDir, '1.0.0');
      await writeFakeWebkitHost(sourceDir, '2.0.0');

      /** 门禁结果 */
      const gate = await openBrowserEnsureEngineGate({
        engine: 'webkit',
        probeInputs: probesOf(true),
        webkitInstall: {
          sourceDir,
          allowInstall: true,
          installDir,
          homeDir: root,
          platform: PLATFORM,
        },
      });

      expect(gate.failure).toBeUndefined();
      const decorated = gate.decorate({ ok: true });
      expect(decorated).toMatchObject({ ok: true, engine: 'webkit' });
      expect(decorated.engineExplanation).toContain('skipped');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
