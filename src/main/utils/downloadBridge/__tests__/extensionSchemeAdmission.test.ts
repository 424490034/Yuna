import { createRequire } from 'node:module';
import path from 'node:path';

/** Node 环境 require */
const nodeRequire = createRequire(__filename);

/** 接管目标 */
type HandoffTarget = Record<string, unknown>;

/** 交接结果 */
interface HandoffResult {
  /** 结果类型 */
  kind: string;
  /** 失败原因 */
  reason?: string;
}

/** 交接服务 */
interface HandoffService {
  /** 运行时提交 */
  submitTarget: (
    target: HandoffTarget,
    options: Record<string, unknown>,
  ) => Promise<HandoffResult>;
  /** 自动接管 */
  runAutomatic: (
    target: HandoffTarget,
    actions: Record<string, unknown>,
  ) => Promise<HandoffResult>;
  /** 判断地址是否可提交 */
  isSubmittableUrl: (url: string) => boolean;
}

/** 交接模块 */
interface HandoffModule {
  /** 创建交接服务 */
  createHandoffService: (options: Record<string, unknown>) => HandoffService;
}

/**
 * 挂载全局依赖并加载扩展交接模块
 * @returns 交接模块
 */
const loadModule = (): HandoffModule => {
  const scope = globalThis as unknown as Record<string, unknown>;
  // info 测试环境缺少 crypto.randomUUID，补最小实现
  const cryptoScope = scope.crypto as { randomUUID?: () => string } | undefined;
  if (!cryptoScope || typeof cryptoScope.randomUUID !== 'function') {
    Object.defineProperty(scope, 'crypto', {
      value: { randomUUID: () => 'test-submit-id' },
      configurable: true,
    });
  }
  scope.YunaTakeover = {
    sanitizeFilename: (value: string) => value || 'download',
    hostOf: (value: string) => {
      try {
        return new URL(value).hostname;
      } catch {
        return '';
      }
    },
    isSensitiveDomain: () => false,
  };
  nodeRequire(
    path.join(
      __dirname,
      '../../../../../resources/download-extension/src/interception/handoff.js',
    ),
  );
  return scope.YunaInterceptionHandoff as HandoffModule;
};

/**
 * 构造接管目标
 * @param url 下载地址
 * @returns 接管目标
 */
const targetOf = (url: string): HandoffTarget => ({
  url,
  pageUrl: 'https://page.example.com/watch',
  pageTitle: 'demo',
  suggestedFilename: 'demo.mp4',
  filenameFromUrl: false,
  mime: 'video/mp4',
  sizeBytes: 1024,
  siteHint: 'page.example.com',
  origin: 'auto',
  nativeDownloadCancelled: false,
});

describe('扩展协议准入', () => {
  it('识别页面内生成地址与可提交地址', () => {
    const service = loadModule().createHandoffService({
      submitService: { submitPayload: jest.fn(), readCookies: jest.fn() },
      getTakeoverConfig: async () => ({}),
    });
    expect(service.isSubmittableUrl('blob:https://example.com/abc')).toBe(false);
    expect(service.isSubmittableUrl('data:text/plain,hello')).toBe(false);
    expect(service.isSubmittableUrl('https://example.com/a.bin')).toBe(true);
    expect(service.isSubmittableUrl('magnet:?xt=urn:btih:abc')).toBe(true);
  });

  it('自动接管遇到 blob 地址时保留浏览器原生下载', async () => {
    const submitPayload = jest.fn();
    const service = loadModule().createHandoffService({
      submitService: { submitPayload, readCookies: jest.fn(async () => []) },
      getTakeoverConfig: async () => ({
        enabled: true,
        downloadMode: 'direct',
      }),
    });
    const cancelNative = jest.fn(async () => undefined);
    const fallbackToBrowser = jest.fn(async () => undefined);

    const result = await service.runAutomatic(
      targetOf('blob:https://vdownload.example.com/407484'),
      { cancelNative, fallbackToBrowser },
    );

    expect(result).toMatchObject({
      kind: 'skipped',
      reason: 'unsupported-protocol',
    });
    expect(cancelNative).not.toHaveBeenCalled();
    expect(submitPayload).not.toHaveBeenCalled();
    expect(fallbackToBrowser).not.toHaveBeenCalled();
  });

  it('自动接管 http 地址时取消原生下载并提交', async () => {
    const submitPayload = jest.fn(async () => ({
      ok: true,
      taskId: 'task-1',
    }));
    const service = loadModule().createHandoffService({
      submitService: { submitPayload, readCookies: jest.fn(async () => []) },
      getTakeoverConfig: async () => ({
        enabled: true,
        downloadMode: 'direct',
      }),
    });
    const cancelNative = jest.fn(async () => undefined);

    const result = await service.runAutomatic(
      targetOf('https://vdownload.example.com/407484-1080p.mp4'),
      { cancelNative },
    );

    expect(result).toMatchObject({ kind: 'accepted' });
    expect(cancelNative).toHaveBeenCalledTimes(1);
    expect(submitPayload).toHaveBeenCalledTimes(1);
  });

  it('非 http(s) 页面地址不作为 referrer 提交', async () => {
    const submitted: Array<Record<string, unknown>> = [];
    const submitPayload = jest.fn(async (payload: Record<string, unknown>) => {
      submitted.push(payload);
      return { ok: true, taskId: 'task-2' };
    });
    const service = loadModule().createHandoffService({
      submitService: { submitPayload, readCookies: jest.fn() },
      getTakeoverConfig: async () => ({}),
    });

    const result = await service.submitTarget(
      {
        ...targetOf('https://vdownload.example.com/407484-1080p.mp4'),
        pageUrl: 'about:client',
      },
      { useBrowserCookies: false },
    );

    expect(result).toMatchObject({ kind: 'accepted' });
    expect(submitPayload).toHaveBeenCalledTimes(1);
    expect(submitted).toHaveLength(1);
    expect(submitted[0].referrer).toBe('');
  });

  it('直接提交非白名单协议时返回跳过且不请求后端', async () => {
    const submitPayload = jest.fn();
    const service = loadModule().createHandoffService({
      submitService: { submitPayload, readCookies: jest.fn() },
      getTakeoverConfig: async () => ({}),
    });

    const result = await service.submitTarget(
      targetOf('filesystem:https://example.com/temporary/a.bin'),
      { useBrowserCookies: false },
    );

    expect(result).toMatchObject({
      kind: 'skipped',
      reason: 'unsupported-protocol',
    });
    expect(submitPayload).not.toHaveBeenCalled();
  });
});
