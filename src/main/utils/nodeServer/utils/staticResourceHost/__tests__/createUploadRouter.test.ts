/**
 * @jest-environment node
 */
// info 上传路由测试：上传到当前子目录、根目录兼容与越界拒绝

import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

import express from 'express';

jest.mock('../../../../ElectronNotification', () => ({
  sendNotification: jest.fn(),
}));

import { createUploadRouter } from '../createUploadRouter';

/** 启动测试服务并返回上传地址 */
async function startUploadServer(root: string): Promise<{
  url: string;
  close: () => Promise<void>;
}> {
  const app = express();
  app.use(
    '/abc-upload',
    createUploadRouter({
      targetDirectory: root,
      routePrefix: '/abc-upload',
      hostPort: 0,
      showNotification: false,
    }),
  );
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}/abc-upload`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** 构造表单并上传 */
async function uploadFile(
  url: string,
  fileName: string,
  content: string,
): Promise<Response> {
  const form = new FormData();
  form.append('file', new Blob([content], { type: 'text/plain' }), fileName);
  return fetch(url, { method: 'POST', body: form });
}

describe('createUploadRouter 子目录上传', () => {
  let root = '';
  let server: Awaited<ReturnType<typeof startUploadServer>> | null = null;

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'yuna-upload-router-'));
    await mkdir(path.join(root, 'sub'), { recursive: true });
    server = await startUploadServer(root);
  });

  afterEach(async () => {
    await server?.close();
    server = null;
    await rm(root, { recursive: true, force: true });
  });

  it('baseUrl 指向子目录时写入子目录', async () => {
    const response = await uploadFile(
      `${server?.url}?baseUrl=${encodeURIComponent('/abc/sub')}`,
      'nested.txt',
      'nested-content',
    );

    expect(response.status).toBe(201);
    expect(
      await readFile(path.join(root, 'sub', 'nested.txt'), 'utf8'),
    ).toBe('nested-content');
    expect(existsSync(path.join(root, 'nested.txt'))).toBe(false);
  });

  it('未传 baseUrl 时保持写入共享根目录', async () => {
    const response = await uploadFile(server?.url ?? '', 'root.txt', 'root-content');

    expect(response.status).toBe(201);
    expect(await readFile(path.join(root, 'root.txt'), 'utf8')).toBe(
      'root-content',
    );
  });

  it('拒绝共享根目录之外的 baseUrl', async () => {
    const response = await uploadFile(
      `${server?.url}?baseUrl=${encodeURIComponent('/other')}`,
      'outside.txt',
      'blocked',
    );

    expect(response.status).toBe(403);
    expect(existsSync(path.join(root, 'outside.txt'))).toBe(false);
  });
});
