/**
 * @jest-environment node
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

/** 扩展根目录 */
const EXTENSION_DIR = path.join(process.cwd(), 'resources/download-extension');

/** 读取扩展脚本 */
const readScript = (relative: string): string =>
  readFileSync(path.join(EXTENSION_DIR, relative), 'utf8');

/** 下载项 */
interface FakeDownloadItem {
  /** 下载标识 */
  id: number;
  /** 下载地址 */
  url: string;
  /** 最终地址 */
  finalUrl: string;
  /** 来源页面 */
  referrer: string;
  /** 文件名 */
  filename: string;
  /** 内容类型 */
  mime: string;
  /** 总字节 */
  totalBytes: number;
  /** 开始时间 */
  startTime: string;
  /** 发起扩展 */
  byExtensionId?: string;
}

/** 事件替身 */
interface FakeEvent {
  /** 已注册监听器 */
  listeners: Array<(item: FakeDownloadItem, suggest: () => void) => boolean>;
  /** 注册监听 */
  addListener: (
    listener: (item: FakeDownloadItem, suggest: () => void) => boolean,
  ) => void;
}

/** 创建扩展沙箱 */
const createHarness = () => {
  const storageData: Record<string, unknown> = {
    download: { installationId: 'inst-1', token: 'token-abc' },
  };
  const cancel = jest.fn(async () => undefined);
  const erase = jest.fn(async () => undefined);
  const downloadEvent: FakeEvent = {
    listeners: [],
    addListener(listener) {
      this.listeners.push(listener);
    },
  };
  const api = {
    runtime: { id: 'ext-self' },
    storage: {
      local: {
        get: jest.fn(async () => storageData),
        set: jest.fn(async (patch: Record<string, unknown>) => {
          Object.assign(storageData, patch);
        }),
      },
    },
    downloads: {
      onDeterminingFilename: downloadEvent,
      cancel,
      erase,
    },
  };
  const context: Record<string, unknown> = {
    console,
    URL,
    Date,
    Promise,
    Map,
    Set,
    Math,
    Number,
    String,
    Array,
    Object,
    JSON,
    setTimeout,
    clearTimeout,
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(readScript('shared/takeover.js'), context);
  vm.runInContext(readScript('shared/download-ledger.js'), context);
  vm.runInContext(readScript('src/interception/hold.js'), context);
  context.YunaTakeoverProbe = {
    probeTarget: jest.fn(async () => ({
      sizeBytes: 10,
      contentType: 'application/octet-stream',
    })),
    isFaithfulReplay: () => true,
  };
  vm.runInContext(readScript('src/interception/chromium.js'), context);
  vm.runInContext(readScript('src/interception/handoff.js'), context);
  return { api, context, storageData, cancel, erase, downloadEvent };
};

/** 构造下载项 */
const item = (overrides: Partial<FakeDownloadItem>): FakeDownloadItem => ({
  id: 1,
  url: 'https://cdn.example.com/a.bin',
  finalUrl: 'https://cdn.example.com/a.bin',
  referrer: 'https://site.example.com/page',
  filename: 'a.bin',
  mime: 'application/octet-stream',
  totalBytes: 10,
  startTime: new Date().toISOString(),
  ...overrides,
});

/**
 * 触发下载文件名事件
 * @param harness 沙箱
 * @param downloadItem 下载项
 * @returns 事件返回值与 suggest 调用
 */
const fireDetermining = (
  harness: ReturnType<typeof createHarness>,
  downloadItem: FakeDownloadItem,
) => {
  const suggest = jest.fn();
  const listener = harness.downloadEvent.listeners[0];
  const result = listener(downloadItem, suggest);
  return { result, suggest };
};

/**
 * 等待异步流程稳定
 * @returns 等待完成
 */
const settle = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 50));
};

describe('扩展重启后的重复接管防护', () => {
  // 浏览器重启恢复的旧下载项不接管
  it('启动前的旧下载项直接放行', async () => {
    const harness = createHarness();
    const runAutomatic = jest.fn();
    const runtime = (
      harness.context.YunaInterceptionChromium as {
        register: (deps: object) => { isHeld: (url: string) => boolean };
      }
    ).register({
      api: harness.api,
      getTakeoverConfig: async () => ({ enabled: true, downloadMode: 'direct' }),
      readConfig: async () => ({ token: 'token-abc' }),
      confirmation: { request: jest.fn() },
      handoff: { isSensitiveTarget: () => false, runAutomatic },
      bootTime: Date.now() + 60_000,
      isBrowserHandled: jest.fn(async () => false),
      markBrowserHandled: jest.fn(),
    });
    expect(runtime.isHeld('https://cdn.example.com/a.bin')).toBe(false);

    const { result, suggest } = fireDetermining(harness, item({}));
    await settle();
    expect(result).toBeUndefined();
    expect(suggest).not.toHaveBeenCalled();
    expect(runAutomatic).not.toHaveBeenCalled();
  });

  // 台账命中的地址静默取消，不重下也不建任务
  it('台账命中的地址取消本次下载且不提交', async () => {
    const harness = createHarness();
    const runAutomatic = jest.fn();
    const setBadge = jest.fn();
    (
      harness.context.YunaInterceptionChromium as {
        register: (deps: object) => unknown;
      }
    ).register({
      api: harness.api,
      getTakeoverConfig: async () => ({ enabled: true, downloadMode: 'direct' }),
      readConfig: async () => ({ token: 'token-abc' }),
      confirmation: { request: jest.fn() },
      handoff: { isSensitiveTarget: () => false, runAutomatic },
      bootTime: Date.now() - 60_000,
      isBrowserHandled: jest.fn(async () => true),
      setBadge,
    });

    const { result } = fireDetermining(harness, item({}));
    await settle();
    expect(result).toBe(true);
    expect(harness.cancel).toHaveBeenCalledWith(1);
    expect(setBadge).toHaveBeenCalled();
    expect(runAutomatic).not.toHaveBeenCalled();
  });

  // 同一地址在重启后得到相同提交标识，忽略片段差异
  it('提交标识跨重启保持稳定', () => {
    const first = createHarness().context
      .YunaInterceptionHandoff as {
      buildSubmitId: (url: string) => string;
    };
    const restarted = createHarness().context
      .YunaInterceptionHandoff as {
      buildSubmitId: (url: string) => string;
    };
    const a = first.buildSubmitId('https://cdn.example.com/a.bin#part');
    const b = restarted.buildSubmitId('https://cdn.example.com/a.bin');
    expect(a).toBe(b);
    expect(first.buildSubmitId('https://cdn.example.com/b.bin')).not.toBe(a);
  });

  // 新下载仍正常接管一次
  it('新下载正常提交一次', async () => {
    const harness = createHarness();
    const runAutomatic = jest.fn(async () => ({ kind: 'accepted' }));
    (
      harness.context.YunaInterceptionChromium as {
        register: (deps: object) => unknown;
      }
    ).register({
      api: harness.api,
      getTakeoverConfig: async () => ({
        enabled: true,
        downloadMode: 'direct',
        defaultAction: 'motrix',
        unknownSizeAction: 'chrome',
        rules: [],
      }),
      readConfig: async () => ({ token: 'token-abc' }),
      confirmation: { request: jest.fn() },
      handoff: { isSensitiveTarget: () => false, runAutomatic },
      bootTime: Date.now() - 60_000,
      isBrowserHandled: jest.fn(async () => false),
    });

    fireDetermining(harness, item({}));
    await settle();
    expect(runAutomatic).toHaveBeenCalledTimes(1);
  });
});
