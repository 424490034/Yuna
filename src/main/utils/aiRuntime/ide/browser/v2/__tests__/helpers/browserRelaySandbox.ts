// info Browser Relay v2 扩展脚本测试沙箱：在 vm 中加载扩展 worker 并注入最小 Chrome API
// info 本文件仅供测试使用，不参与生产构建

import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

/** 扩展资源目录 */
export const EXTENSION_DIR = path.resolve(
  __dirname,
  '..',
  '..',
  '..',
  '..',
  '..',
  '..',
  '..',
  '..',
  '..',
  'resources',
  'browser-relay',
  'extension',
);

/** 扩展全局类型 */
export interface ExtensionSandbox {
  YunaRelay: {
    protocol: {
      createChunkCollector(): { push(frame: unknown): string | null };
      NATIVE_HOST: string;
      LEGACY_RELAY_PORT: number;
    };
    tabs: {
      normalizeTab(tab: unknown): Record<string, unknown> | null;
      groupTabs(tabIds: number[], title: string, color: string): Promise<{ groupId: number }>;
      ungroupTabs(tabIds: number[]): Promise<void>;
    };
    calls: {
      RelayCalls: new (timeoutMs?: number) => {
        start(call: unknown, send: (message: unknown) => boolean): Promise<unknown>;
        settle(message: unknown): void;
        failAll(reason: string): void;
      };
    };
    schedules: {
      nextRunAt(schedule: Record<string, unknown>, after: number): number | undefined;
      planSchedule(
        schedule: Record<string, unknown>,
        now: number,
        storedAt?: number,
      ): { due: boolean; nextAt?: number };
    };
    relayRpc: {
      runRelayRpc(request: Record<string, unknown>): Promise<unknown>;
    };
    selectOptions: {
      normalizeChoices(values: unknown): Array<Record<string, unknown>>;
      planChoices(
        choices: Array<Record<string, unknown>>,
        options: Array<Record<string, unknown>>,
        multiple: boolean,
      ): { indices: number[]; missing: string[] };
      buildExpression(selector: string, choices: Array<Record<string, unknown>>): string;
      run(chromeApi: unknown, request: Record<string, unknown>): Promise<string[]>;
    };
    scratchPage: {
      DEFAULT_WAIT_MS: number;
      withScratchPage(
        chromeApi: unknown,
        options: { url: string; active?: boolean; timeoutMs?: number },
        use: (page: { tabId: number; url: string }) => Promise<unknown>,
      ): Promise<unknown>;
    };
    pageShot: {
      MAX_VIEWPORT_EDGE: number;
      normalizeViewport(viewport: unknown): { width: number; height: number } | null;
      capturePageShot(
        chromeApi: unknown,
        request: { url: string; viewport?: Record<string, unknown>; timeoutMs?: number; maxBytes?: number },
      ): Promise<{ tabId: number; url: string; mimeType: string; data: string }>;
    };
  };
  chrome: Record<string, unknown>;
}

/** 创建带最小 Chrome API 替身的沙箱 */
export function createSandbox(): { sandbox: ExtensionSandbox; context: vm.Context } {
  const chrome: Record<string, unknown> = {
    debugger: {
      attach: jest.fn(async () => undefined),
      detach: jest.fn(async () => undefined),
      sendCommand: jest.fn(async () => ({ value: 1 })),
    },
    tabs: {
      get: jest.fn(async (tabId: number) => ({
        id: tabId,
        groupId: -1,
        status: 'complete',
        url: 'https://example.com',
      })),
      create: jest.fn(async (options: { url: string }) => ({ id: 42, url: options.url, windowId: 1 })),
      remove: jest.fn(async () => undefined),
      update: jest.fn(async (tabId: number) => ({ id: tabId, windowId: 1 })),
      group: jest.fn(async () => 9),
      ungroup: jest.fn(async () => undefined),
      captureVisibleTab: jest.fn(async () => 'data:image/png;base64,AA=='),
    },
    tabGroups: { update: jest.fn(async () => undefined) },
    windows: { update: jest.fn(async () => undefined) },
  };
  const sandbox = { chrome, console, setTimeout, clearTimeout } as unknown as ExtensionSandbox;
  const context = vm.createContext(sandbox);
  return { sandbox, context };
}

/** 加载扩展脚本 */
export function loadScript(context: vm.Context, relative: string): void {
  const code = readFileSync(path.join(EXTENSION_DIR, relative), 'utf8');
  vm.runInContext(code, context, { filename: relative });
}

/** 加载 worker 基础脚本 */
export function loadWorker(): { sandbox: ExtensionSandbox; context: vm.Context } {
  const created = createSandbox();
  for (const file of [
    'worker/protocol.js',
    'worker/tabs.js',
    'worker/calls.js',
    'worker/select-options.js',
    'worker/scratch-page.js',
    'worker/page-shot.js',
    'worker/schedules.js',
    'worker/relay-rpc.js',
  ]) {
    loadScript(created.context, file);
  }
  return created;
}
