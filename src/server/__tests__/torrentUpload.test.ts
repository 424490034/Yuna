/**
 * @jest-environment node
 */
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import type http from 'node:http';
import { createHeadlessAuthRuntime } from '../auth/runtime';
import { MIN_TORRENT_UPLOAD_BYTES, loadServerConfig } from '../config';
import type { ServerConfig } from '../core/types';
import { buildSyntheticTorrent } from '../../main/utils/aria2/utils/__tests__/helpers/torrentFactory';
import {
  authHeaders,
  request,
  startHarness,
} from './helpers/serverHarness';

/** 合成种子文件 */
const torrent = buildSyntheticTorrent({
  name: 'demo.bin',
  pieceLength: 16384,
  multiFile: false,
  files: [{ path: ['demo.bin'], data: Buffer.from('hello world') }],
}).torrent;

/** 当前测试服务 */
let server: http.Server | null = null;
/** 当前测试端口 */
let port = 0;
/** 临时目录 */
let tempDir = '';

describe('原始种子上传通道', () => {
  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server?.close(() => resolve()));
      server = null;
    }
    if (tempDir) {
      rmSync(tempDir, { recursive: true, force: true });
      tempDir = '';
    }
  });

  /**
   * 启动测试服务
   * @param overrides 配置覆盖
   * @returns 测试句柄
   */
  const start = async (overrides: Partial<ServerConfig> = {}) => {
    const harness = await startHarness(overrides);
    server = harness.server;
    port = harness.port;
    return harness;
  };

  it('以原始二进制提交种子并透传查询元数据', async () => {
    const fake = await start();
    const response = await request(
      port,
      '/api/tasks/torrent?dir=/downloads&paused=true&options=%7B%22max-tries%22%3A%223%22%7D&name=demo.bin',
      {
        method: 'POST',
        headers: {
          ...authHeaders,
          'content-type': 'application/x-bittorrent; charset=binary',
        },
        rawBody: torrent,
      },
    );

    expect(response.status).toBe(201);
    expect(response.body?.mode).toBe('torrent');
    expect(fake.addTorrentBuffer).toHaveBeenCalledTimes(1);
    expect(fake.addTorrentBuffer).toHaveBeenCalledWith({
      torrent,
      dir: '/downloads',
      uris: undefined,
      options: { 'max-tries': '3', pause: 'true' },
      duplicatePolicy: undefined,
      name: 'demo.bin',
    });
  });

  it('拒绝不支持的内容类型', async () => {
    await start();
    const response = await request(port, '/api/tasks/torrent', {
      method: 'POST',
      headers: { ...authHeaders, 'content-type': 'application/json' },
      rawBody: torrent,
    });
    expect(response.status).toBe(415);
    expect(
      (response.body?.error as { code?: string } | undefined)?.code,
    ).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('超过配置上限时返回明确的 413', async () => {
    await start({ maxTorrentUploadBytes: MIN_TORRENT_UPLOAD_BYTES });
    const response = await request(port, '/api/tasks/torrent', {
      method: 'POST',
      headers: {
        ...authHeaders,
        'content-type': 'application/octet-stream',
      },
      rawBody: Buffer.alloc(MIN_TORRENT_UPLOAD_BYTES + 1, 1),
    });
    expect(response.status).toBe(413);
    const error = response.body?.error as
      | { code?: string; message?: string }
      | undefined;
    expect(error?.code).toBe('PAYLOAD_TOO_LARGE');
    expect(error?.message).toContain(String(MIN_TORRENT_UPLOAD_BYTES));
  });

  it('拒绝非法 options 查询参数', async () => {
    await start();
    const malformed = await request(
      port,
      '/api/tasks/torrent?options=not-json',
      {
        method: 'POST',
        headers: {
          ...authHeaders,
          'content-type': 'application/octet-stream',
        },
        rawBody: torrent,
      },
    );
    expect(malformed.status).toBe(400);
    expect(
      (malformed.body?.error as { code?: string } | undefined)?.code,
    ).toBe('INVALID_OPTIONS');

    const array = await request(port, '/api/tasks/torrent?options=%5B1%5D', {
      method: 'POST',
      headers: {
        ...authHeaders,
        'content-type': 'application/octet-stream',
      },
      rawBody: torrent,
    });
    expect(array.status).toBe(400);
  });

  it('相同 Idempotency-Key 重放不重复创建，不同内容返回冲突', async () => {
    const fake = await start();
    const headers = {
      ...authHeaders,
      'content-type': 'application/x-bittorrent',
      'Idempotency-Key': 'torrent-upload-1',
    };
    const route = '/api/tasks/torrent?dir=/downloads';
    const first = await request(port, route, {
      method: 'POST',
      headers,
      rawBody: torrent,
    });
    const replay = await request(port, route, {
      method: 'POST',
      headers,
      rawBody: torrent,
    });
    expect(first.status).toBe(201);
    expect(replay.status).toBe(201);
    expect(replay.body).toEqual(first.body);
    expect(fake.addTorrentBuffer).toHaveBeenCalledTimes(1);

    const conflict = await request(port, route, {
      method: 'POST',
      headers,
      rawBody: Buffer.from('different'),
    });
    expect(conflict.status).toBe(409);
    expect(
      (conflict.body?.error as { code?: string } | undefined)?.code,
    ).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('缺少认证时拒绝上传', async () => {
    await start();
    const response = await request(port, '/api/tasks/torrent', {
      method: 'POST',
      headers: { 'content-type': 'application/x-bittorrent' },
      rawBody: torrent,
    });
    expect(response.status).toBe(401);
  });

  it('记录任务归属', async () => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'yuna-torrent-upload-'));
    const config = loadServerConfig({
      env: {
        YUNA_DATA_DIR: tempDir,
        YUNA_AUTH_TOKEN: 'secret-token',
      },
      cwd: tempDir,
    });
    const runtime = createHeadlessAuthRuntime(config.auth);
    const harness = await startHarness(
      { authToken: 'secret-token', dataDir: tempDir },
      undefined,
      undefined,
      runtime,
    );
    server = harness.server;
    port = harness.port;

    const response = await request(port, '/api/tasks/torrent', {
      method: 'POST',
      headers: {
        ...authHeaders,
        'content-type': 'application/x-bittorrent',
      },
      rawBody: torrent,
    });
    expect(response.status).toBe(201);
    expect(runtime.ownership.get('0123456789abcdef')?.ownerId).toBe(
      'operator',
    );
  });
});
