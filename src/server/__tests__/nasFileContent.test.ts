/**
 * @jest-environment node
 */
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import type { IncomingHttpHeaders } from 'node:http';
import type { TaskDto } from '../core/types';
import { request, task } from './helpers/serverHarness';
import { startNasHarness, type NasHarness } from './helpers/nasHarness';

/** 原始响应 */
interface RawResponse {
  /** 状态码 */
  status: number;
  /** 响应头 */
  headers: IncomingHttpHeaders;
  /** 响应体 */
  body: Buffer;
}

/** 原始请求选项 */
interface RawRequestOptions {
  /** 请求方法 */
  method?: string;
  /** 请求头 */
  headers?: Record<string, string>;
}

/**
 * 构造 NAS 请求头
 * @param user 测试用户
 * @returns 请求头
 */
const nasHeaders = (user: string): Record<string, string> => ({
  'x-test-nas-user': user,
});

/**
 * 发送原始 HTTP 请求
 * @param port 端口
 * @param route 路径
 * @param options 请求选项
 * @returns 状态码、响应头与原始响应体
 */
const rawRequest = (
  port: number,
  route: string,
  options: RawRequestOptions = {},
): Promise<RawResponse> =>
  new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: route,
        method: options.method ?? 'GET',
        headers: options.headers ?? {},
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });

/**
 * 发送请求并在收到首个数据块后断开
 * @param port 端口
 * @param route 路径
 * @param headers 请求头
 * @returns 断开完成
 */
const abortAfterFirstChunk = (
  port: number,
  route: string,
  headers: Record<string, string>,
): Promise<void> =>
  new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: route, method: 'GET', headers },
      (res) => {
        res.once('data', () => {
          req.destroy();
          res.destroy();
          resolve();
        });
      },
    );
    req.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ECONNRESET') {
        resolve();
        return;
      }
      reject(error);
    });
    req.end();
  });

/**
 * 构造任务文件
 * @param index 文件序号
 * @param filePath 文件路径
 * @param length 文件大小
 * @returns 任务文件
 */
const taskFile = (index: number, filePath: string, length: number) => ({
  index,
  path: filePath,
  length,
  completedLength: length,
  selected: true,
  uris: [],
});

describe('NAS 任务文件下载与打开', () => {
  let harness: NasHarness;

  beforeAll(async () => {
    harness = await startNasHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  beforeEach(() => {
    harness.core.getTask.mockResolvedValue(task);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  /**
   * 创建并归属一个任务
   * @param files 任务文件
   * @param dir 下载目录
   * @returns 任务 GID
   */
  const createOwnedTask = async (
    files: TaskDto['files'],
    dir = harness.root,
  ): Promise<string> => {
    const created = await request(harness.port, '/api/tasks', {
      method: 'POST',
      headers: nasHeaders('alice'),
      body: {
        uris: ['https://example.com/file.zip'],
        dir: harness.root,
      },
    });
    expect(created.status).toBe(201);
    const gid = String((created.body as { gids: string[] }).gids[0]);
    harness.core.getTask.mockResolvedValue({
      ...task,
      gid,
      dir,
      files,
    });
    return gid;
  };

  it('GET 流式返回文件并设置安全响应头', async () => {
    const file = path.join(harness.root, 'note.txt');
    await writeFile(file, 'hello');
    const gid = await createOwnedTask([taskFile(1, file, 5)]);
    const spy = jest.spyOn(harness.files, 'authorizeExisting');
    const response = await rawRequest(
      harness.port,
      `/api/nas/tasks/${gid}/files/1/content`,
      { headers: nasHeaders('alice') },
    );
    expect(response.status).toBe(200);
    expect(response.body.toString('utf8')).toBe('hello');
    expect(response.headers['content-type']).toBe('text/plain');
    expect(response.headers['content-length']).toBe('5');
    expect(response.headers['accept-ranges']).toBe('bytes');
    expect(response.headers['content-disposition']).toContain('attachment');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['content-security-policy']).toContain('sandbox');
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ username: 'alice' }),
      file,
      'readable',
    );
  });

  it('HEAD 返回与 GET 一致的头部且不返回响应体', async () => {
    const file = path.join(harness.root, 'note.txt');
    await writeFile(file, 'hello');
    const gid = await createOwnedTask([taskFile(1, file, 5)]);
    const response = await rawRequest(
      harness.port,
      `/api/nas/tasks/${gid}/files/1/content`,
      { method: 'HEAD', headers: nasHeaders('alice') },
    );
    expect(response.status).toBe(200);
    expect(response.body.length).toBe(0);
    expect(response.headers['content-length']).toBe('5');
    expect(response.headers['content-disposition']).toContain('attachment');
  });

  it('内联仅用于安全类型，HTML 自动降级为附件', async () => {
    const text = path.join(harness.root, 'note.txt');
    const html = path.join(harness.root, 'page.html');
    await writeFile(text, 'hello');
    await writeFile(html, '<script>alert(1)</script>');
    const gid = await createOwnedTask([
      taskFile(1, text, 5),
      taskFile(2, html, 25),
    ]);
    const inlineText = await rawRequest(
      harness.port,
      `/api/nas/tasks/${gid}/files/1/content?disposition=inline`,
      { headers: nasHeaders('alice') },
    );
    expect(inlineText.headers['content-disposition']).toContain('inline');
    const inlineHtml = await rawRequest(
      harness.port,
      `/api/nas/tasks/${gid}/files/2/content?disposition=inline`,
      { headers: nasHeaders('alice') },
    );
    expect(inlineHtml.headers['content-disposition']).toContain('attachment');
  });

  it('单段 Range 返回 206 与 Content-Range', async () => {
    const file = path.join(harness.root, 'note.txt');
    await writeFile(file, 'hello');
    const gid = await createOwnedTask([taskFile(1, file, 5)]);
    const response = await rawRequest(
      harness.port,
      `/api/nas/tasks/${gid}/files/1/content`,
      { headers: { ...nasHeaders('alice'), range: 'bytes=1-3' } },
    );
    expect(response.status).toBe(206);
    expect(response.body.toString('utf8')).toBe('ell');
    expect(response.headers['content-range']).toBe('bytes 1-3/5');
    expect(response.headers['content-length']).toBe('3');
  });

  it('多段、越界与未知范围返回 416', async () => {
    const file = path.join(harness.root, 'note.txt');
    await writeFile(file, 'hello');
    const gid = await createOwnedTask([taskFile(1, file, 5)]);
    for (const range of ['bytes=0-1,3-4', 'bytes=10-', 'bytes=0-999']) {
      const response = await rawRequest(
        harness.port,
        `/api/nas/tasks/${gid}/files/1/content`,
        { headers: { ...nasHeaders('alice'), range } },
      );
      expect(response.status).toBe(416);
      expect(response.headers['content-range']).toBe('bytes */5');
    }
  });

  it('目录返回 NAS_NOT_A_FILE', async () => {
    const directory = path.join(harness.root, 'folder');
    await mkdir(directory);
    const gid = await createOwnedTask([taskFile(1, directory, 0)]);
    const response = await rawRequest(
      harness.port,
      `/api/nas/tasks/${gid}/files/1/content`,
      { headers: nasHeaders('alice') },
    );
    expect(response.status).toBe(400);
    expect(response.body.toString('utf8')).toContain('NAS_NOT_A_FILE');
  });

  it('缺失文件返回 NAS_PATH_NOT_FOUND', async () => {
    const file = path.join(harness.root, 'missing.txt');
    const gid = await createOwnedTask([taskFile(1, file, 0)]);
    const response = await rawRequest(
      harness.port,
      `/api/nas/tasks/${gid}/files/1/content`,
      { headers: nasHeaders('alice') },
    );
    expect(response.status).toBe(404);
    expect(response.body.toString('utf8')).toContain('NAS_PATH_NOT_FOUND');
  });

  it('符号链接穿越授权根目录时拒绝', async () => {
    const outside = path.join(path.dirname(harness.root), 'outside');
    await mkdir(outside, { recursive: true });
    await writeFile(path.join(outside, 'secret.txt'), 'secret');
    await symlink(outside, path.join(harness.root, 'jump'), 'junction');
    const file = path.join(harness.root, 'jump', 'secret.txt');
    const gid = await createOwnedTask([taskFile(1, file, 6)]);
    const response = await rawRequest(
      harness.port,
      `/api/nas/tasks/${gid}/files/1/content`,
      { headers: nasHeaders('alice') },
    );
    expect(response.status).toBe(400);
    expect(response.body.toString('utf8')).toContain('NAS_SYMLINK_NOT_ALLOWED');
  });

  it('路径穿越授权根目录时拒绝', async () => {
    const outside = path.join(path.dirname(harness.root), 'outside');
    await mkdir(outside, { recursive: true });
    const file = path.join(outside, 'secret.txt');
    await writeFile(file, 'secret');
    const gid = await createOwnedTask([taskFile(1, file, 6)]);
    const response = await rawRequest(
      harness.port,
      `/api/nas/tasks/${gid}/files/1/content`,
      { headers: nasHeaders('alice') },
    );
    expect(response.status).toBe(403);
    expect(response.body.toString('utf8')).toContain('NAS_PATH_OUTSIDE_ROOTS');
  });

  it('非归属账号与未知文件序号被拒绝', async () => {
    const file = path.join(harness.root, 'note.txt');
    await writeFile(file, 'hello');
    const gid = await createOwnedTask([taskFile(1, file, 5)]);
    const denied = await rawRequest(
      harness.port,
      `/api/nas/tasks/${gid}/files/1/content`,
      { headers: nasHeaders('bob') },
    );
    expect(denied.status).toBe(403);
    expect(denied.body.toString('utf8')).toContain('PERMISSION_DENIED');
    const missing = await rawRequest(
      harness.port,
      `/api/nas/tasks/${gid}/files/9/content`,
      { headers: nasHeaders('alice') },
    );
    expect(missing.status).toBe(404);
    expect(missing.body.toString('utf8')).toContain('TASK_FILE_NOT_FOUND');
    const anonymous = await rawRequest(
      harness.port,
      `/api/nas/tasks/${gid}/files/1/content`,
    );
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.toString('utf8')).toContain('NAS_IDENTITY_REJECTED');
  });

  it('客户端中断流式读取后服务保持可用', async () => {
    const file = path.join(harness.root, 'large.bin');
    await writeFile(file, Buffer.alloc(8 * 1024 * 1024, 0x61));
    const gid = await createOwnedTask([taskFile(1, file, 8 * 1024 * 1024)]);
    await abortAfterFirstChunk(
      harness.port,
      `/api/nas/tasks/${gid}/files/1/content`,
      nasHeaders('alice'),
    );
    const probe = await rawRequest(
      harness.port,
      `/api/nas/tasks/${gid}/files/1/content`,
      { method: 'HEAD', headers: nasHeaders('alice') },
    );
    expect(probe.status).toBe(200);
    expect(probe.headers['content-length']).toBe(String(8 * 1024 * 1024));
  });
});
