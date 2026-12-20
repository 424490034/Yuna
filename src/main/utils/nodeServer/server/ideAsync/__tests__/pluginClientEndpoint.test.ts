/**
 * @jest-environment node
 */
// 插件客户端分发端点用例：源码/资产/组合脚本缓存、ETag 协商、HEAD 与安全拒绝
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** 用户插件根（按用例设置） */
let userRoot = '';

jest.mock('../../../../aiRuntime/ide/plugins/PluginManagerService', () => ({
  getUserPluginsRoot: () => userRoot,
  getProjectPluginsRoot: async () => null,
}));

jest.mock('../../../../aiRuntime/ide/plugins/pluginClientRuntime', () => ({
  listBundleRowPackageDirs: () => [],
}));

import pluginClientFile from '../pluginClientFile';
import pluginClientCombo from '../pluginClientCombo';
import pluginClientAsset from '../pluginClientAsset';
import { clearClientRuntimeCacheForTest, readEntryFileState } from '../../../../aiRuntime/ide/plugins/pluginClientRuntimeCache';

/** 记录响应状态与发送体的替身 */
interface FakeResponse {
  /** 状态码 */
  statusCode: number;
  /** 响应头 */
  headers: Record<string, string>;
  /** 发送内容 */
  body: unknown;
  /** 是否已结束 */
  ended: boolean;
  status: (code: number) => FakeResponse;
  json: (payload: unknown) => FakeResponse;
  send: (payload: unknown) => FakeResponse;
  end: () => FakeResponse;
  setHeader: (key: string, value: string) => void;
}

/** 创建响应替身 */
function createResponse(): FakeResponse {
  const res: FakeResponse = {
    statusCode: 0,
    headers: {},
    body: undefined,
    ended: false,
    status(code) {
      res.statusCode = code;
      return res;
    },
    json(payload) {
      res.body = payload;
      res.ended = true;
      return res;
    },
    send(payload) {
      res.body = payload;
      res.ended = true;
      return res;
    },
    end() {
      res.ended = true;
      return res;
    },
    setHeader(key, value) {
      res.headers[key.toLowerCase()] = value;
    },
  };
  return res;
}

/** 构造端点入参 */
function makeProps(params: {
  query: Record<string, string>;
  headers?: Record<string, string>;
  method?: string;
}): { props: Parameters<typeof pluginClientFile>[0]; res: FakeResponse } {
  const res = createResponse();
  const props = {
    requestBody: {
      query: params.query,
      headers: { host: '127.0.0.1:14520', ...(params.headers ?? {}) },
      method: params.method ?? 'GET',
    },
    responseBody: res,
  } as unknown as Parameters<typeof pluginClientFile>[0];
  return { props, res };
}

/** 临时目录集合 */
const tempDirs: string[] = [];

/** 创建临时目录 */
function createTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/** 写入插件源码与资产 */
function writePlugin(dir: string): { script: string; asset: string } {
  fs.mkdirSync(path.join(dir, 'dist'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  const script = path.join(dir, 'dist', 'client.js');
  const asset = path.join(dir, 'assets', 'logo.png');
  fs.writeFileSync(script, 'export const apply = () => 1;\n', 'utf8');
  fs.writeFileSync(asset, Buffer.from([137, 80, 78, 71]));
  return { script, asset };
}

beforeEach(() => {
  clearClientRuntimeCacheForTest();
  userRoot = createTempDir('yuna-endpoint-user-');
});

afterEach(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  tempDirs.length = 0;
});

describe('pluginClientFile 端点', () => {
  it('返回源码与 ETag，命中 If-None-Match 回 304，文件变化后 ETag 翻新', async () => {
    const pluginDir = path.join(userRoot, 'demo');
    const { script } = writePlugin(pluginDir);
    const query = { installDir: pluginDir, path: 'dist/client.js' };

    const first = makeProps({ query });
    await pluginClientFile(first.props);
    expect(first.res.statusCode).toBe(200);
    expect(first.res.body).toBe('export const apply = () => 1;\n');
    expect(first.res.headers['cache-control']).toBe('no-cache');
    const etag = first.res.headers.etag ?? '';
    expect(etag).toMatch(/^"[0-9a-f]+"$/);

    const cached = makeProps({ query, headers: { 'if-none-match': etag } });
    await pluginClientFile(cached.props);
    expect(cached.res.statusCode).toBe(304);
    expect(cached.res.body).toBeUndefined();

    const head = makeProps({ query, method: 'HEAD' });
    await pluginClientFile(head.props);
    expect(head.res.statusCode).toBe(200);
    expect(head.res.body).toBeUndefined();

    fs.writeFileSync(script, 'export const apply = () => 123456;\n', 'utf8');
    const changed = makeProps({ query });
    await pluginClientFile(changed.props);
    expect(changed.res.statusCode).toBe(200);
    expect(changed.res.headers.etag).not.toBe(etag);
  });

  it('拒绝非回环 Host、越界路径与缺失文件', async () => {
    const pluginDir = path.join(userRoot, 'demo');
    writePlugin(pluginDir);

    const badHost = makeProps({
      query: { installDir: pluginDir, path: 'dist/client.js' },
      headers: { host: 'evil.example' },
    });
    await pluginClientFile(badHost.props);
    expect(badHost.res.statusCode).toBe(403);

    const escape = makeProps({ query: { installDir: pluginDir, path: '../secret.js' } });
    await pluginClientFile(escape.props);
    expect(escape.res.statusCode).toBe(403);

    const missing = makeProps({ query: { installDir: pluginDir, path: 'dist/missing.js' } });
    await pluginClientFile(missing.props);
    expect(missing.res.statusCode).toBe(404);
  });

  it('入口 rev 与当前文件不一致时拒绝服务新字节', async () => {
    const pluginDir = path.join(userRoot, 'demo');
    const { script } = writePlugin(pluginDir);
    // 等文件戳变化使写入后的 rev 与写入前不同
    await new Promise((resolve) => setTimeout(resolve, 20));
    const staleRev = readEntryFileState(script).state.rev;
    expect(staleRev).toBeTruthy();
    fs.writeFileSync(script, 'export const apply = () => 5;\n', 'utf8');
    const future = new Date(Date.now() + 2000);
    fs.utimesSync(script, future, future);
    const mismatch = makeProps({
      query: { installDir: pluginDir, path: 'dist/client.js', rev: staleRev! },
    });
    await pluginClientFile(mismatch.props);
    expect(mismatch.res.statusCode).toBe(409);
    expect(mismatch.res.body).toEqual({ ok: false, error: 'client-rev-mismatch' });

    const current = readEntryFileState(script).state.rev;
    const matched = makeProps({
      query: { installDir: pluginDir, path: 'dist/client.js', rev: current! },
    });
    await pluginClientFile(matched.props);
    expect(matched.res.statusCode).toBe(200);
  });
});

describe('pluginClientAsset 端点', () => {
  it('返回资产头与字节，If-None-Match 多值/弱标签命中 304，HEAD 不发送正文', async () => {
    const pluginDir = path.join(userRoot, 'demo');
    writePlugin(pluginDir);
    const query = { installDir: pluginDir, path: 'assets/logo.png' };

    const first = makeProps({ query });
    await pluginClientAsset(first.props);
    expect(first.res.statusCode).toBe(200);
    expect(Buffer.isBuffer(first.res.body)).toBe(true);
    expect(first.res.headers['content-type']).toBe('image/png');
    expect(first.res.headers['cache-control']).toBe('no-cache');
    expect(first.res.headers.etag).toMatch(/^"[0-9a-f]+"$/);
    expect(first.res.headers.etag).not.toBe('"assets/logo.png"');

    const multi = makeProps({
      query,
      headers: { 'if-none-match': `"other", W/${first.res.headers.etag}` },
    });
    await pluginClientAsset(multi.props);
    expect(multi.res.statusCode).toBe(304);

    const mismatch = makeProps({ query, headers: { 'if-none-match': '"assets/other.png"' } });
    await pluginClientAsset(mismatch.props);
    expect(mismatch.res.statusCode).toBe(200);

    const head = makeProps({ query, method: 'HEAD' });
    await pluginClientAsset(head.props);
    expect(head.res.statusCode).toBe(200);
    expect(head.res.body).toBeUndefined();

    // 资产内容变化后 etag 翻新（内容戳驱动）
    const assetFile = path.join(pluginDir, 'assets', 'logo.png');
    fs.writeFileSync(assetFile, Buffer.from([137, 80, 78, 71, 1, 2, 3]));
    const future = new Date(Date.now() + 2000);
    fs.utimesSync(assetFile, future, future);
    const changed = makeProps({ query });
    await pluginClientAsset(changed.props);
    expect(changed.res.statusCode).toBe(200);
    expect(changed.res.headers.etag).not.toBe(first.res.headers.etag);

    const unsupported = makeProps({ query: { installDir: pluginDir, path: 'assets/script.js' } });
    await pluginClientAsset(unsupported.props);
    expect(unsupported.res.statusCode).toBe(404);

    const escape = makeProps({ query: { installDir: pluginDir, path: '../secret.png' } });
    await pluginClientAsset(escape.props);
    expect(escape.res.statusCode).toBe(400);
  });

  it('通过 package exports 通配读取 lib/assets 中的官方资产', async () => {
    const pluginDir = path.join(userRoot, 'cua');
    writePlugin(pluginDir);
    fs.writeFileSync(
      path.join(pluginDir, 'package.json'),
      JSON.stringify({ name: '@deepseek-ai/dsh-cua', exports: { './assets/*': './lib/assets/*' } }),
      'utf8',
    );
    fs.mkdirSync(path.join(pluginDir, 'lib', 'assets'), { recursive: true });
    fs.writeFileSync(path.join(pluginDir, 'lib', 'assets', 'preview.svg'), '<svg />', 'utf8');
    const props = makeProps({ query: { installDir: pluginDir, path: 'assets/preview.svg' } });
    await pluginClientAsset(props.props);
    expect(props.res.statusCode).toBe(200);
    expect(props.res.headers['content-type']).toBe('image/svg+xml');
    expect(String(props.res.body)).toContain('<svg');
  });
});

describe('pluginClientCombo 端点', () => {
  it('拼装组合脚本并返回 X-Combo-Rev 与 ETag；命中 304，入口变化后组合刷新', async () => {
    const pluginA = path.join(userRoot, 'plugin-a');
    const pluginB = path.join(userRoot, 'plugin-b');
    const a = writePlugin(pluginA);
    writePlugin(pluginB);
    fs.writeFileSync(path.join(pluginB, 'dist', 'client.js'), 'export const b = () => 2;\n', 'utf8');
    const items = Buffer.from(
      JSON.stringify([
        { key: 'a', installDir: pluginA, path: 'dist/client.js' },
        { key: 'b', installDir: pluginB, path: 'dist/client.js' },
      ]),
      'utf8',
    ).toString('base64url');

    const first = makeProps({ query: { items } });
    await pluginClientCombo(first.props);
    expect(first.res.statusCode).toBe(200);
    expect(String(first.res.body)).toContain('export const apply = () => 1;');
    expect(String(first.res.body)).toContain('export const b = () => 2;');
    expect(first.res.headers['x-combo-rev']).toMatch(/^[0-9a-f]{12}$/);
    const etag = first.res.headers.etag ?? '';
    expect(etag).not.toBe('');

    const cached = makeProps({ query: { items }, headers: { 'if-none-match': etag } });
    await pluginClientCombo(cached.props);
    expect(cached.res.statusCode).toBe(304);
    expect(cached.res.headers['x-combo-rev']).toBe(first.res.headers['x-combo-rev']);

    const head = makeProps({ query: { items }, method: 'HEAD' });
    await pluginClientCombo(head.props);
    expect(head.res.statusCode).toBe(200);
    expect(head.res.body).toBeUndefined();

    fs.writeFileSync(a.script, 'export const apply = () => 999999;\n', 'utf8');
    const changed = makeProps({ query: { items } });
    await pluginClientCombo(changed.props);
    expect(changed.res.statusCode).toBe(200);
    expect(String(changed.res.body)).toContain('export const apply = () => 999999;');
    expect(changed.res.headers.etag).not.toBe(etag);
    expect(changed.res.headers['x-combo-rev']).not.toBe(first.res.headers['x-combo-rev']);
  });

  it('拒绝非法 items 与非回环 Host', async () => {
    const badItems = makeProps({ query: { items: 'not-base64-json' } });
    await pluginClientCombo(badItems.props);
    expect(badItems.res.statusCode).toBe(400);

    const badHost = makeProps({ query: { items: 'x' }, headers: { host: 'evil.example' } });
    await pluginClientCombo(badHost.props);
    expect(badHost.res.statusCode).toBe(403);
  });

  it('组合响应采用 no-cache 协商，寻址 rev 不一致拒绝服务新字节', async () => {
    const pluginA = path.join(userRoot, 'plugin-a');
    const a = writePlugin(pluginA);
    const currentRev = readEntryFileState(a.script).state.rev;
    expect(currentRev).toBeTruthy();
    const encode = (rev: string): string => {
      const raw = Buffer.from(
        JSON.stringify([{ key: 'a', installDir: pluginA, path: 'dist/client.js', rev }]),
        'utf8',
      ).toString('base64url');
      return raw;
    };
    const matched = makeProps({ query: { items: encode(currentRev!) } });
    await pluginClientCombo(matched.props);
    expect(matched.res.statusCode).toBe(200);
    expect(matched.res.headers['cache-control']).toBe('no-cache');
    expect(matched.res.headers['x-combo-rev']).toMatch(/^[0-9a-f]{12}$/);

    const stale = makeProps({ query: { items: encode('deadbeef0000') } });
    await pluginClientCombo(stale.props);
    expect(stale.res.statusCode).toBe(409);
    expect(stale.res.body).toEqual({ ok: false, error: 'rev-mismatch: a' });
  });
});
