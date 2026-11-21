/**
 * @jest-environment node
 */
// info Browser Relay v2 扩展 worker 测试：直接加载扩展脚本，验证标签、调用、定时与 RPC 行为

import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

/** 扩展资源目录 */
const EXTENSION_DIR = path.resolve(
  __dirname,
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
interface ExtensionSandbox {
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
  };
  chrome: Record<string, unknown>;
}

/** 创建带最小 Chrome API 替身的沙箱 */
function createSandbox(): { sandbox: ExtensionSandbox; context: vm.Context } {
  const chrome: Record<string, unknown> = {
    debugger: {
      attach: jest.fn(async () => undefined),
      detach: jest.fn(async () => undefined),
      sendCommand: jest.fn(async () => ({ value: 1 })),
    },
    tabs: {
      get: jest.fn(async (tabId: number) => ({ id: tabId, groupId: -1 })),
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
function loadScript(context: vm.Context, relative: string): void {
  const code = readFileSync(path.join(EXTENSION_DIR, relative), 'utf8');
  vm.runInContext(code, context, { filename: relative });
}

/** 加载 worker 基础脚本 */
function loadWorker(): { sandbox: ExtensionSandbox; context: vm.Context } {
  const created = createSandbox();
  for (const file of ['worker/protocol.js', 'worker/tabs.js', 'worker/calls.js', 'worker/schedules.js', 'worker/relay-rpc.js']) {
    loadScript(created.context, file);
  }
  return created;
}

describe('Browser Relay v2 扩展 worker', () => {
  it('标签快照归一化并保留关键字段', () => {
    const { sandbox } = loadWorker();
    const snapshot = sandbox.YunaRelay.tabs.normalizeTab({
      id: 7,
      url: 'https://example.com',
      title: '示例',
      active: true,
      discarded: false,
      windowId: 2,
      pinned: true,
      groupId: 3,
    });
    expect(snapshot).toEqual({
      tabId: 7,
      url: 'https://example.com',
      title: '示例',
      active: true,
      discarded: false,
      windowId: 2,
      pinned: true,
      groupId: 3,
    });
    expect(sandbox.YunaRelay.tabs.normalizeTab({ url: 'x' })).toBeNull();
  });

  it('标签组加入与恢复调用 Chrome API', async () => {
    const { sandbox } = loadWorker();
    const grouped = await sandbox.YunaRelay.tabs.groupTabs([1, 2], 'Yuna', 'cyan');
    expect(grouped.groupId).toBe(9);
    expect((sandbox.chrome.tabGroups as { update: jest.Mock }).update).toHaveBeenCalledWith(9, {
      title: 'Yuna',
      color: 'cyan',
    });
    await sandbox.YunaRelay.tabs.ungroupTabs([1, 2]);
    expect((sandbox.chrome.tabs as { ungroup: jest.Mock }).ungroup).toHaveBeenCalledWith([1, 2]);
  });

  it('relay 调用可被结果结算', async () => {
    const { sandbox } = loadWorker();
    const calls = new sandbox.YunaRelay.calls.RelayCalls(50);
    const sent: unknown[] = [];
    const result = calls.start({ op: 'installs' }, (message) => {
      sent.push(message);
      return true;
    });
    expect(sent).toHaveLength(1);
    calls.settle({ id: 1, ok: true, result: [{ dir: '/tmp', version: '1', missing: false }] });
    await expect(result).resolves.toEqual([{ dir: '/tmp', version: '1', missing: false }]);
  });

  it('relay 调用超时与链路断开都会失败', async () => {
    const { sandbox } = loadWorker();
    const short = new sandbox.YunaRelay.calls.RelayCalls(5);
    await expect(short.start({ op: 'installs' }, () => true)).rejects.toThrow(/超时/);

    const calls = new sandbox.YunaRelay.calls.RelayCalls(500);
    const pending = calls.start({ op: 'installs' }, () => true);
    calls.failAll('链路断开');
    await expect(pending).rejects.toThrow(/链路断开/);
  });

  it('定时任务按本地日历计算下一次运行', () => {
    const { sandbox } = loadWorker();
    const base = new Date(2026, 0, 5, 8, 0, 0).getTime();
    const daily = sandbox.YunaRelay.schedules.nextRunAt({ kind: 'daily', time: '09:30' }, base);
    expect(new Date(daily ?? 0).getHours()).toBe(9);
    expect(new Date(daily ?? 0).getMinutes()).toBe(30);

    const weekly = sandbox.YunaRelay.schedules.nextRunAt(
      { kind: 'weekly', weekday: 1, time: '10:00' },
      base,
    );
    expect(new Date(weekly ?? 0).getDay()).toBe(1);

    const once = sandbox.YunaRelay.schedules.nextRunAt(
      { kind: 'once', date: '2026-01-01', time: '10:00' },
      base,
    );
    expect(once).toBeUndefined();
  });

  it('定时计划把过期执行标记为到期', () => {
    const { sandbox } = loadWorker();
    const now = Date.now();
    const plan = sandbox.YunaRelay.schedules.planSchedule(
      { kind: 'daily', time: '23:59' },
      now,
      now - 1000,
    );
    expect(plan.due).toBe(true);
    expect(plan.nextAt).toBeGreaterThan(now);
  });

  it('分片重组器按顺序拼接', () => {
    const { sandbox } = loadWorker();
    const collector = sandbox.YunaRelay.protocol.createChunkCollector();
    expect(collector.push({ id: 1, index: 0, last: false, data: 'a' })).toBeNull();
    expect(collector.push({ id: 1, index: 1, last: true, data: 'b' })).toBe('ab');
  });

  it('RPC 分发到调试器与标签 API', async () => {
    const { sandbox } = loadWorker();
    await sandbox.YunaRelay.relayRpc.runRelayRpc({ op: 'attach', tabId: 3 });
    expect((sandbox.chrome.debugger as { attach: jest.Mock }).attach).toHaveBeenCalledWith(
      { tabId: 3 },
      '1.3',
    );
    const sent = await sandbox.YunaRelay.relayRpc.runRelayRpc({
      op: 'send',
      tabId: 3,
      method: 'Runtime.enable',
      params: {},
    });
    expect(sent).toEqual({ value: 1 });
    await sandbox.YunaRelay.relayRpc.runRelayRpc({ op: 'activateTab', tabId: 3 });
    expect((sandbox.chrome.tabs as { update: jest.Mock }).update).toHaveBeenCalled();
  });
});
