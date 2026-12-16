import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../resources/download-extension',
);

/** HLS 主清单样例 */
const HLS_MASTER = [
  '#EXTM3U',
  '#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360',
  'low/index.m3u8',
  '#EXT-X-STREAM-INF:BANDWIDTH=2400000,RESOLUTION=1920x1080',
  'high/index.m3u8',
].join('\n');

/** 来源页面地址 */
const SOURCE_PAGE = 'https://xuexi.12371.cn/2012/06/22/VIDE1.shtml';

/** 媒体清单地址 */
const MANIFEST_URL = 'https://cdn.example.com/stream/master.m3u8';

/**
 * 在隔离上下文中加载扩展脚本
 * @param {string[]} files 脚本文件
 * @param {object} overrides 上下文覆盖
 * @returns {object} 上下文
 */
function load(files, overrides = {}) {
  const context = {
    console,
    URL,
    URLSearchParams,
    AbortSignal,
    AbortController,
    setTimeout,
    clearTimeout,
    crypto: { randomUUID: () => '00000000-0000-4000-8000-000000000001' },
    navigator: { userAgent: 'test-agent' },
    ...overrides,
  };
  context.globalThis = context;
  vm.createContext(context);
  for (const file of files) {
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
    vm.runInContext(source, context, { filename: file });
  }
  return context;
}

/**
 * 等待异步任务队列稳定
 * @param {number} times 轮次
 * @returns {Promise<void>}
 */
async function settle(times = 4) {
  for (let index = 0; index < times; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/**
 * 创建媒体识别器测试桩
 * @param {object} options 覆盖项
 * @returns {object} 测试桩
 */
function setupDetector(options = {}) {
  const listeners = { onBeforeSendHeaders: [], onHeadersReceived: [] };
  const api = {
    webRequest: {
      onBeforeSendHeaders: {
        addListener: (listener) => listeners.onBeforeSendHeaders.push(listener),
      },
      onHeadersReceived: {
        addListener: (listener) => listeners.onHeadersReceived.push(listener),
      },
    },
  };
  const confirmationRequests = [];
  const confirmationResolvers = [];
  const confirmation =
    options.confirmation === undefined
      ? {
          request: (target) => {
            confirmationRequests.push(target);
            return new Promise((resolve) => confirmationResolvers.push(resolve));
          },
        }
      : options.confirmation;
  const badges = [];
  const errors = [];
  const fetchCalls = [];
  const context = load(
    ['shared/takeover.js', 'shared/media-policy.js', 'src/media-detector.js'],
    {
      fetch: async (url) => {
        fetchCalls.push(url);
        return {
          ok: true,
          status: 200,
          text: async () => options.manifestText || HLS_MASTER,
        };
      },
    },
  );
  const detector = context.YunaMediaDetector.createMediaDetector({
    api,
    policy: context.YunaMediaPolicy,
    confirmation,
    readConfig: async () => ({
      token: 'token-abc',
      mediaAutoDetect: options.mediaAutoDetect !== false,
    }),
    setBadge: (value) => badges.push(value),
    rememberError: async (reason, message) => errors.push({ reason, message }),
  });
  assert.equal(detector.register(), true);

  /**
   * 触发媒体清单响应
   * @param {object} details 覆盖详情
   */
  function fireManifest(details = {}) {
    listeners.onHeadersReceived[0]({
      statusCode: 200,
      url: MANIFEST_URL,
      tabId: 7,
      requestId: 'req-1',
      documentUrl: SOURCE_PAGE,
      responseHeaders: [
        { name: 'content-type', value: 'application/vnd.apple.mpegurl' },
      ],
      ...details,
    });
  }

  return {
    confirmationRequests,
    confirmationResolvers,
    badges,
    errors,
    fetchCalls,
    fireManifest,
  };
}

test('识别到 HLS 媒体流后只发起确认，不自动提交下载', async () => {
  const harness = setupDetector();
  harness.fireManifest();
  await settle();

  assert.equal(harness.confirmationRequests.length, 1);
  const target = harness.confirmationRequests[0];
  assert.equal(
    target.url,
    'https://cdn.example.com/stream/high/index.m3u8',
  );
  assert.equal(target.pageUrl, SOURCE_PAGE);
  assert.equal(target.suggestedFilename, 'VIDE1.m3u8');
  assert.equal(target.origin, 'auto');
  assert.equal(target.nativeDownloadCancelled, false);
  assert.ok(target.submitId.startsWith('media:'));
  assert.deepEqual(
    { ...target.media },
    {
      kind: 'hls',
      playlistType: 'master',
      masterUrl: MANIFEST_URL,
      variantCount: 2,
      drm: false,
      encrypted: false,
      sourcePage: SOURCE_PAGE,
    },
  );

  harness.confirmationResolvers[0]({ action: 'accepted' });
  await settle();
  assert.deepEqual(harness.badges, ['↓']);
  assert.deepEqual(harness.errors, []);
});

test('用户取消确认后 10 分钟内不重复弹窗', async () => {
  const harness = setupDetector();
  harness.fireManifest();
  await settle();
  assert.equal(harness.confirmationRequests.length, 1);

  harness.confirmationResolvers[0]({ action: 'cancel' });
  await settle();
  assert.deepEqual(harness.badges, []);
  assert.deepEqual(harness.errors, []);

  harness.fireManifest();
  await settle();
  assert.equal(harness.confirmationRequests.length, 1);
  assert.equal(harness.badges.length, 0);
});

test('确认窗口不可用时记录错误且不自动下载', async () => {
  const harness = setupDetector({ confirmation: null });
  harness.fireManifest();
  await settle();

  assert.equal(harness.confirmationRequests.length, 0);
  assert.deepEqual(harness.badges, ['!']);
  assert.equal(harness.errors.length, 1);
  assert.equal(harness.errors[0].reason, 'confirmation-unavailable');
});

test('DRM 与直播媒体清单不弹确认窗口', async () => {
  const drm = setupDetector({
    manifestText: [
      '#EXTM3U',
      '#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://fairplay-key"',
      '#EXTINF:10,',
      'segment.ts',
    ].join('\n'),
  });
  drm.fireManifest();
  await settle();
  assert.equal(drm.confirmationRequests.length, 0);
  assert.deepEqual(drm.badges, ['DRM']);
  assert.equal(drm.errors[0].reason, 'media-protected');

  const live = setupDetector({
    manifestText: '<MPD type="dynamic"><Period /></MPD>',
  });
  live.fireManifest({ url: 'https://cdn.example.com/stream/live.mpd' });
  await settle();
  assert.equal(live.confirmationRequests.length, 0);
  assert.deepEqual(live.badges, []);
  assert.equal(live.errors[0].reason, 'media-unsupported');
});

test('关闭媒体自动识别后不弹确认窗口', async () => {
  const harness = setupDetector({ mediaAutoDetect: false });
  harness.fireManifest();
  await settle();

  assert.equal(harness.fetchCalls.length, 0);
  assert.equal(harness.confirmationRequests.length, 0);
});

test('媒体确认提交后交给 Yuna 并携带媒体信息', async () => {
  let createdUrl = '';
  const submitted = [];
  const fallbackCalls = [];
  const api = {
    runtime: { getURL: (file) => `chrome-extension://test/${file}` },
    windows: {
      create: async (options) => {
        createdUrl = options.url;
        return { id: 9 };
      },
      remove: async () => undefined,
      onRemoved: { addListener: () => undefined },
    },
    storage: {
      session: {
        get: async () => ({}),
        set: async () => undefined,
      },
    },
  };
  const handoff = {
    defaultOptions: () => ({
      filename: 'VIDE1.m3u8',
      userAgent: 'test-agent',
      referer: SOURCE_PAGE,
      cookie: '',
      authorization: '',
      extraHeaders: '',
      useBrowserCookies: true,
    }),
    parseExtraHeaders: (value) =>
      String(value || '').trim() ? {} : {},
    submitTarget: async (target, options) => {
      submitted.push({ target, options });
      return { kind: 'accepted', taskId: 'task-1' };
    },
  };
  const { YunaInterceptionConfirmation } = load(
    ['src/interception/confirmation.js'],
  );
  const service = YunaInterceptionConfirmation.createConfirmationService({
    api,
    handoff,
    fallbackToBrowser: async (url) => fallbackCalls.push(url),
  });
  const mediaTarget = {
    url: 'https://cdn.example.com/stream/high/index.m3u8',
    pageUrl: SOURCE_PAGE,
    suggestedFilename: 'VIDE1.m3u8',
    filenameFromUrl: false,
    origin: 'auto',
    nativeDownloadCancelled: false,
    media: { kind: 'hls', playlistType: 'master' },
    submitId: 'media:abc',
  };

  const request = service.request(mediaTarget);
  await settle(1);
  const id = new URL(createdUrl).searchParams.get('id');
  const result = await service.handleMessage({
    type: 'confirmation:decide',
    id,
    decision: {
      action: 'submit',
      options: handoff.defaultOptions(),
    },
  });
  assert.equal(result.ok, true);
  assert.deepEqual(
    { ...(await request) },
    { action: 'accepted', taskId: 'task-1' },
  );
  assert.equal(submitted.length, 1);
  assert.equal(submitted[0].target.submitId, 'media:abc');

  const cancelRequest = service.request(mediaTarget);
  await settle(1);
  const cancelId = new URL(createdUrl).searchParams.get('id');
  await service.handleMessage({
    type: 'confirmation:decide',
    id: cancelId,
    decision: { action: 'cancel' },
  });
  assert.deepEqual({ ...(await cancelRequest) }, { action: 'cancel' });
  assert.deepEqual(fallbackCalls, []);
});

test('媒体目标提交载荷合并安全请求头并保留媒体字段', async () => {
  const payloads = [];
  const context = load([
    'shared/takeover.js',
    'shared/takeover-probe.js',
    'src/interception/handoff.js',
  ]);
  const service = context.YunaInterceptionHandoff.createHandoffService({
    submitService: {
      readCookies: async (url) => {
        assert.equal(url, 'https://cdn.example.com/stream/high/index.m3u8');
        return [{ name: 'sid', value: '1' }];
      },
      submitPayload: async (payload) => {
        payloads.push(payload);
        return { ok: true, taskId: 'task-1' };
      },
    },
    getTakeoverConfig: async () => ({ downloadMode: 'direct' }),
  });
  const media = {
    kind: 'hls',
    playlistType: 'master',
    masterUrl: MANIFEST_URL,
    variantCount: 2,
    drm: false,
    encrypted: false,
    sourcePage: SOURCE_PAGE,
  };
  const target = {
    ...context.YunaTakeover.normalizeTarget({
      url: 'https://cdn.example.com/stream/high/index.m3u8',
      referrer: SOURCE_PAGE,
      suggestedFilename: 'VIDE1.m3u8',
      origin: 'auto',
    }),
    media,
    headers: {
      accept: '*/*',
      origin: 'https://xuexi.12371.cn',
      referer: SOURCE_PAGE,
    },
    submitId: 'media:abc',
  };
  const options = {
    ...context.YunaInterceptionHandoff.defaultOptions(target),
    extraHeaders: 'Accept: application/json',
    useBrowserCookies: true,
  };

  const result = await service.submitTarget(target, options);

  assert.equal(result.kind, 'accepted');
  assert.equal(payloads.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(payloads[0])), {
    url: 'https://cdn.example.com/stream/high/index.m3u8',
    filename: 'VIDE1.m3u8',
    referrer: SOURCE_PAGE,
    userAgent: 'test-agent',
    cookies: [{ name: 'sid', value: '1' }],
    headers: {
      Accept: 'application/json',
      origin: 'https://xuexi.12371.cn',
      'User-Agent': 'test-agent',
      Referer: SOURCE_PAGE,
    },
    submitId: 'media:abc',
    media: JSON.parse(JSON.stringify(media)),
  });
});
