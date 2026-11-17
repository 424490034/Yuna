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

/**
 * 加载扩展脚本到隔离上下文
 * @param {string[]} files 相对文件
 * @param {object} overrides 上下文覆盖
 * @returns {object} 上下文
 */
function load(files, overrides = {}) {
  const context = {
    console,
    URL,
    URLSearchParams,
    AbortSignal,
    setTimeout,
    clearTimeout,
    crypto: { randomUUID: () => '00000000-0000-4000-8000-000000000001' },
    navigator: { userAgent: 'test-agent' },
    fetch: async () => ({
      ok: true,
      status: 200,
      headers: {
        get: (name) =>
          name === 'content-type' ? 'application/octet-stream' : '1024',
      },
      body: { cancel: async () => {} },
    }),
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

/** 基础纯逻辑上下文 */
function loadPolicy() {
  return load([
    'shared/takeover.js',
    'shared/takeover-probe.js',
  ]);
}

test('决定接管时优先匹配站点排除与最小大小', () => {
  const { YunaTakeover: policy } = loadPolicy();
  const config = policy.normalizeConfig({
    enabled: true,
    defaultAction: 'motrix',
    unknownSizeAction: 'chrome',
    rules: [
      {
        id: 'denylist',
        match: { domains: ['example.com'] },
        action: 'chrome',
      },
      {
        id: 'min-size',
        match: { minSizeMB: 10 },
        action: 'chrome',
      },
    ],
  });
  const denied = policy.normalizeTarget({
    url: 'https://cdn.example.com/file.bin',
    referrer: 'https://example.com/page',
    sizeBytes: 20 * policy.MIB,
    origin: 'auto',
  });
  const small = policy.normalizeTarget({
    url: 'https://cdn.other.com/file.bin',
    sizeBytes: 5 * policy.MIB,
    origin: 'auto',
  });
  const large = policy.normalizeTarget({
    url: 'https://cdn.other.com/file.bin',
    sizeBytes: 20 * policy.MIB,
    origin: 'auto',
  });

  assert.equal(policy.decideTakeover(config, denied), 'chrome');
  assert.equal(policy.decideTakeover(config, small), 'chrome');
  assert.equal(policy.decideTakeover(config, large), 'motrix');
});

test('未知大小使用独立策略，右键始终交给 Yuna', () => {
  const { YunaTakeover: policy } = loadPolicy();
  const config = policy.normalizeConfig({
    enabled: true,
    defaultAction: 'motrix',
    unknownSizeAction: 'chrome',
  });
  const unknown = policy.normalizeTarget({
    url: 'https://example.com/file.bin',
    origin: 'auto',
  });
  const menu = policy.normalizeTarget({
    url: 'https://example.com/file.bin',
    origin: 'context-menu',
  });

  assert.equal(policy.decideTakeover(config, unknown), 'chrome');
  assert.equal(policy.decideTakeover(config, menu), 'motrix');
});

test('文件名清理与敏感域名判断', () => {
  const { YunaTakeover: policy } = loadPolicy();

  assert.equal(policy.sanitizeFilename('CON', 'download'), '_CON');
  assert.equal(policy.sanitizeFilename('../a:b?.bin', 'download'), '.._a_b_.bin');
  assert.equal(policy.isSensitiveDomain('secure.bank'), true);
  assert.equal(policy.isSensitiveDomain('example.com'), false);
});

test('HTML 探测结果拒绝不忠实重放', () => {
  const { YunaTakeoverProbe: probe } = loadPolicy();

  assert.equal(
    probe.isFaithfulReplay({
      itemMime: 'application/octet-stream',
      suggestedFilename: 'file.bin',
      probedContentType: 'text/html',
    }),
    false,
  );
  assert.equal(
    probe.isFaithfulReplay({
      itemMime: 'text/html',
      suggestedFilename: 'file.html',
      probedContentType: 'text/html',
    }),
    true,
  );
});

test('挂起控制器取消成功后不再释放浏览器下载', async () => {
  const { YunaInterceptionHold: holdModule } = load([
    'src/interception/hold.js',
  ]);
  const calls = [];
  const hold = holdModule.createHold(
    {
      suggest: () => calls.push('suggest'),
      cancel: async () => calls.push('cancel'),
      erase: async () => calls.push('erase'),
    },
    1000,
  );

  await hold.cancelNative();
  hold.release();
  hold.dispose();

  assert.deepEqual(calls, ['cancel', 'erase']);
});

test('交接顺序为取消浏览器下载后提交，失败时恢复浏览器', async () => {
  const { YunaTakeover: policy } = loadPolicy();
  const { YunaInterceptionHandoff: handoffModule } = load([
    'shared/takeover.js',
    'shared/takeover-probe.js',
    'src/interception/handoff.js',
  ]);
  const order = [];
  const target = policy.normalizeTarget({
    url: 'https://example.com/file.bin',
    sizeBytes: 1024,
    origin: 'auto',
  });
  const service = handoffModule.createHandoffService({
    submitService: {
      readCookies: async () => [],
      submitPayload: async () => {
        order.push('submit');
        return { ok: false, reason: 'rejected' };
      },
    },
    getTakeoverConfig: async () => ({ downloadMode: 'direct' }),
  });

  const result = await service.runAutomatic(target, {
    cancelNative: async () => order.push('cancel'),
    fallbackToBrowser: async () => order.push('fallback'),
  });

  assert.deepEqual(order, ['cancel', 'submit', 'fallback']);
  assert.equal(result.kind, 'browser');
});

test('确认模式提交、保留浏览器与取消', async () => {
  const calls = [];
  let createdUrl = '';
  const api = {
    runtime: { getURL: (file) => `chrome-extension://test/${file}` },
    windows: {
      create: async (options) => {
        createdUrl = options.url;
        return { id: 7 };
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
  const { YunaInterceptionConfirmation: confirmationModule } = load([
    'src/interception/confirmation.js',
  ]);
  const handoff = {
    defaultOptions: () => ({
      filename: 'file.bin',
      userAgent: 'ua',
      referer: '',
      cookie: '',
      authorization: '',
      extraHeaders: '',
      useBrowserCookies: false,
    }),
    parseExtraHeaders: () => ({}),
    submitTarget: async () => {
      calls.push('submit');
      return { kind: 'accepted', taskId: 'task-1' };
    },
  };
  const service = confirmationModule.createConfirmationService({
    api,
    handoff,
    fallbackToBrowser: async () => {
      calls.push('fallback');
    },
  });
  const target = {
    url: 'https://example.com/file.bin',
    pageUrl: 'https://example.com',
    pageTitle: 'file',
    suggestedFilename: 'file.bin',
    filenameFromUrl: false,
    mime: '',
    sizeBytes: 1024,
    siteHint: 'example.com',
    origin: 'auto',
    nativeDownloadCancelled: false,
  };

  const submitRequest = service.request(target);
  await new Promise((resolve) => setTimeout(resolve, 0));
  const submitId = new URL(createdUrl).searchParams.get('id');
  const submitResult = await service.handleMessage({
    type: 'confirmation:decide',
    id: submitId,
    decision: {
      action: 'submit',
      options: handoff.defaultOptions(),
    },
  });
  assert.equal(submitResult.ok, true);
  const submitDecision = await submitRequest;
  assert.equal(submitDecision.action, 'accepted');
  assert.equal(submitDecision.taskId, 'task-1');

  const browserTarget = {
    ...target,
    nativeDownloadCancelled: true,
  };
  const browserRequest = service.request(browserTarget);
  await new Promise((resolve) => setTimeout(resolve, 0));
  const browserId = new URL(createdUrl).searchParams.get('id');
  await service.handleMessage({
    type: 'confirmation:decide',
    id: browserId,
    decision: { action: 'browser' },
  });
  assert.equal((await browserRequest).action, 'browser');

  const cancelRequest = service.request(target);
  await new Promise((resolve) => setTimeout(resolve, 0));
  const cancelId = new URL(createdUrl).searchParams.get('id');
  await service.handleMessage({
    type: 'confirmation:decide',
    id: cancelId,
    decision: { action: 'cancel' },
  });
  assert.equal((await cancelRequest).action, 'cancel');
  assert.deepEqual(calls, ['submit', 'fallback']);
});
test('提交结果未知时不允许浏览器重复下载', async () => {
  const { YunaTakeover: policy } = loadPolicy();
  const { YunaInterceptionHandoff: handoffModule } = load([
    'shared/takeover.js',
    'shared/takeover-probe.js',
    'src/interception/handoff.js',
  ]);
  const order = [];
  const target = policy.normalizeTarget({
    url: 'https://example.com/file.bin',
    sizeBytes: 1024,
    origin: 'auto',
  });
  const service = handoffModule.createHandoffService({
    submitService: {
      readCookies: async () => [],
      submitPayload: async () => {
        order.push('submit');
        return { ok: false, unknown: true, reason: 'timeout' };
      },
    },
    getTakeoverConfig: async () => ({ downloadMode: 'direct' }),
  });

  const result = await service.runAutomatic(target, {
    cancelNative: async () => order.push('cancel'),
    fallbackToBrowser: async () => order.push('fallback'),
  });

  assert.deepEqual(order, ['cancel', 'submit']);
  assert.equal(result.kind, 'unknown');
});
