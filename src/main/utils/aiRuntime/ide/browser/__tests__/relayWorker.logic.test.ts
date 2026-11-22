/**
 * @jest-environment node
 */
// info 扩展后台逻辑测试：教学录制汇聚截图与浮层按需注入

import { createExtensionSandbox } from './helpers/extensionSandbox';

interface TeachStep {
  at: number;
  kind: string;
  screenshot?: { mimeType: string; data: string };
}
interface Collector {
  start(tabId: number): void;
  add(step: Record<string, unknown>): TeachStep | null;
  take(): Promise<TeachStep[]>;
  isRecording(): boolean;
  currentTab(): number | null;
}
interface CollectorModule {
  createTeachCollector(options?: {
    capture?: (tabId: number) => Promise<{ mimeType: string; data: string } | null>;
    now?: () => number;
  }): Collector;
}
interface OverlayHost {
  ensureInjected(tabId: number, kind: 'overlay' | 'teach'): Promise<void>;
  command(tabId: number, command: Record<string, unknown>): Promise<unknown>;
  teachCommand(tabId: number, command: Record<string, unknown>): Promise<unknown>;
  forget(tabId: number): void;
  OVERLAY_FILES: string[];
  TEACH_FILES: string[];
}

function loadCollector(): CollectorModule {
  const sandbox = createExtensionSandbox();
  sandbox.run('worker/teach.js');
  const relay = sandbox.relay();
  const teach = relay.teach as Record<string, unknown>;
  return teach.collector as CollectorModule;
}

interface ChromeCall {
  kind: 'send' | 'inject';
  tabId?: number;
  files?: string[];
  command?: Record<string, unknown>;
}

function loadOverlayHost(): { host: OverlayHost; calls: ChromeCall[] } {
  const calls: ChromeCall[] = [];
  const probeSucceeds = false;
  const chrome = {
    scripting: {
      executeScript: async (options: { files: string[]; target: { tabId: number } }) => {
        calls.push({ kind: 'inject', tabId: options.target.tabId, files: options.files });
      },
    },
    tabs: {
      sendMessage: async (tabId: number, command: Record<string, unknown>) => {
        calls.push({ kind: 'send', tabId, command });
        if (command.op === 'ping' && !probeSucceeds) {
          throw new Error('未注入');
        }
        return true;
      },
    },
  };
  const sandbox = createExtensionSandbox({ globals: { chrome } });
  sandbox.run('worker/overlay-host.js');
  const relay = sandbox.relay();
  return { host: relay.overlayHost as OverlayHost, calls };
}

describe('教学录制汇聚器', () => {
  const collectorModule = loadCollector();

  it('开始后按时间排序并在停止时补齐截图', async () => {
    const collector = collectorModule.createTeachCollector({
      now: () => 500,
      capture: async (tabId) => ({ mimeType: 'image/png', data: 'tab-' + String(tabId) }),
    });
    expect(collector.isRecording()).toBe(false);
    collector.start(7);
    expect(collector.currentTab()).toBe(7);
    collector.add({ kind: 'click', at: 20 });
    collector.add({ kind: 'click', at: 10 });
    const steps = await collector.take();
    expect(steps.map((step) => step.at)).toEqual([10, 20]);
    expect(steps[0].screenshot).toEqual({ mimeType: 'image/png', data: 'tab-7' });
    expect(collector.isRecording()).toBe(false);
    expect(await collector.take()).toEqual([]);
  });

  it('截图失败或缺失时仍保留步骤', async () => {
    const collector = collectorModule.createTeachCollector({
      capture: async () => {
        throw new Error('截图失败');
      },
    });
    collector.start(3);
    collector.add({ kind: 'type', at: 1 });
    const steps = await collector.take();
    expect(steps).toHaveLength(1);
    expect(steps[0].screenshot).toBeUndefined();
  });

  it('未开始录制时不接收步骤', () => {
    const collector = collectorModule.createTeachCollector({ now: () => 1 });
    expect(collector.add({ kind: 'click' })).toBeNull();
  });
});

describe('浮层按需注入', () => {
  it('首次命令先注入浮层脚本再发送', async () => {
    const { host, calls } = loadOverlayHost();
    await host.command(9, { omp: 'overlay', op: 'mount' });
    const injections = calls.filter((call) => call.kind === 'inject');
    expect(injections[0]).toMatchObject({ kind: 'inject', tabId: 9, files: host.OVERLAY_FILES });
    const sent = calls.filter((call) => call.kind === 'send');
    expect(sent.at(-1)).toMatchObject({ kind: 'send', tabId: 9 });
    expect(sent.at(-1)?.command).toEqual({ omp: 'overlay', op: 'mount' });
    await host.command(9, { omp: 'overlay', op: 'show' });
    expect(calls.filter((call) => call.kind === 'inject')).toHaveLength(1);
  });

  it('教学与浮层使用各自脚本，忘记标签后重新注入', async () => {
    const { host, calls } = loadOverlayHost();
    await host.teachCommand(4, { omp: 'teach', op: 'start' });
    const injections = calls.filter((call) => call.kind === 'inject');
    expect(injections[0]).toMatchObject({ kind: 'inject', tabId: 4, files: host.TEACH_FILES });
    host.forget(4);
    await host.teachCommand(4, { omp: 'teach', op: 'stop' });
    expect(calls.filter((call) => call.kind === 'inject')).toHaveLength(2);
  });
});
