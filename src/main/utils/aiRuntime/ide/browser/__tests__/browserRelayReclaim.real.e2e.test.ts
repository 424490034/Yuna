/**
 * @jest-environment node
 */
/**
 * BR4 Relay 陈旧空白标签真实关闭：启动本机 Chromium 的 CDP 端点，
 * 通过 `/json/list` 识别 about:blank，再经浏览器级 WebSocket 关闭并重新探活校验。
 *
 * 缺少本机 Chromium 时整体跳过，不以假页面替代。
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const CHROME_CANDIDATES = [
  path.join(process.env.ProgramFiles ?? '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  path.join(
    process.env['ProgramFiles(x86)'] ?? '',
    'Google',
    'Chrome',
    'Application',
    'chrome.exe',
  ),
  path.join(
    process.env['ProgramFiles(x86)'] ?? '',
    'Microsoft',
    'Edge',
    'Application',
    'msedge.exe',
  ),
];

/** 真实浏览器验收开关：未显式开启时整体 skip，避免无环境时空跑计通过 */
const REAL_ACCEPT = process.env.YUAN_OMP_BROWSER_REAL_ACCEPT === '1';

const chromePath = CHROME_CANDIDATES.find((candidate) => candidate && existsSync(candidate)) ?? '';

/** 真实用例入口：同时要求开关与本机 Chromium，否则显式 skip */
const realIt = REAL_ACCEPT && chromePath ? it : it.skip;

const userDataDir = path.join(os.tmpdir(), `yuna-relay-reclaim-${process.pid}`);

jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: () => userDataDir,
  },
  shell: {
    openPath: jest.fn(async () => ''),
  },
}));

import { readBrowserRelayStatus } from '../browserRelayCore';

/** Chromium 进程 */
let chromium: ChildProcess | undefined;

/** 临时 profile 目录 */
let profileDir = '';

/** 本次验收使用的独立 CDP 端口与端点（避免与其他实例的 9224 冲突） */
let cdpPort = 0;
let relayUrl = '';

/** 申请空闲端口 */
async function reservePort(): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

/** 等待 CDP 就绪 */
async function waitForCdp(timeoutMs = 20_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${relayUrl}/json/version`, {
        signal: AbortSignal.timeout(1_000),
      });
      if (response.ok) {
        return true;
      }
    } catch {
      // 启动中
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 300));
  }
  return false;
}

/** 读取当前标签地址列表 */
async function listTabUrls(): Promise<string[]> {
  try {
    const response = await fetch(`${relayUrl}/json/list`, {
      signal: AbortSignal.timeout(3_000),
    });
    const body = (await response.json()) as unknown;
    return Array.isArray(body)
      ? body
          .map((entry) =>
            entry && typeof entry === 'object'
              ? String((entry as { url?: unknown }).url ?? '')
              : '',
          )
          .filter(Boolean)
      : [];
  } catch {
    // 浏览器关闭最后一个标签后可能退出；按无标签处理
    return [];
  }
}

describe('BR4 Relay 陈旧空白标签真实关闭', () => {
  beforeAll(async () => {
    // info 未开启真实验收时 hook 不做任何准备，用例由 realIt 显式 skip
    if (!REAL_ACCEPT || !chromePath) {
      return;
    }
    cdpPort = await reservePort();
    relayUrl = `http://127.0.0.1:${cdpPort}`;
    profileDir = mkdtempSync(path.join(os.tmpdir(), 'br4-chrome-profile-'));
    chromium = spawn(
      chromePath,
      [
        '--headless=new',
        '--no-sandbox',
        '--disable-setuid-sandbox',
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${profileDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-gpu',
        '--disable-dev-shm-usage',
        'about:blank',
      ],
      { stdio: 'ignore', windowsHide: true },
    );
    const ready = await waitForCdp();
    if (!ready) {
      chromium.kill();
      chromium = undefined;
      // info 已显式开启真实验收却未起 CDP：直接失败，不允许空跑计通过
      throw new Error(`[BR4] 真实浏览器环境未就绪：CDP ${relayUrl} 在超时内未响应`);
    }
    // info 额外保留一个真实页面，关闭空白页后仍可重新探活确认归零
    try {
      await fetch(
        `${relayUrl}/json/new?${encodeURIComponent('data:text/html,<title>BR4-LIVE</title><h1>live</h1>')}`,
        { method: 'PUT', signal: AbortSignal.timeout(3_000) },
      );
    } catch {
      // 不支持新建时仅校验空白页被关闭
    }
  }, 40_000);

  afterAll(async () => {
    chromium?.kill();
    chromium = undefined;
    // info Windows 下 Chrome 退出后仍可能短暂占用 profile 句柄
    await new Promise<void>((resolve) => setTimeout(resolve, 800));
    try {
      if (profileDir) {
        rmSync(profileDir, { recursive: true, force: true });
      }
      rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // 清理失败不改变验收结论
    }
  });

  realIt('状态链路真实关闭 about:blank 并重新探活归零', async () => {
    // info 已通过 realIt 环境门禁；这里只做类型收窄，缺失进程直接失败
    if (!chromium) {
      throw new Error('[BR4] 真实浏览器进程缺失，用例不再空跑');
    }
    const before = await listTabUrls();
    expect(before.some((url) => url === 'about:blank' || url.startsWith('about:blank#'))).toBe(
      true,
    );

    const first = await readBrowserRelayStatus(undefined, { relayUrl });
    expect(first.service.staleBlankReclaimedTabCount ?? 0).toBeGreaterThanOrEqual(1);

    const after = await listTabUrls();
    expect(after.some((url) => url === 'about:blank' || url.startsWith('about:blank#'))).toBe(
      false,
    );

    const second = await readBrowserRelayStatus(undefined, { relayUrl });
    expect(second.service.staleBlankTabCount).toBeUndefined();
    expect(second.service.staleBlankReclaimedTabCount).toBeUndefined();
  }, 40_000);
});
