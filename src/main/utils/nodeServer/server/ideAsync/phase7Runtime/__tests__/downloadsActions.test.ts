/**
 * @jest-environment node
 */
/**
 * 下载域动作测试 — 真实启动、取消、URL/路径安全与字节上限。
 */

import fs from 'node:fs';
import path from 'node:path';

import {
  startTestHttpServer,
  type TestHttpServer,
} from '../../../../../aiRuntime/ide/downloads/__tests__/helpers/httpTestServer';
import {
  callFailure,
  callOk,
  makeTempDir,
  removeTempDir,
  waitFor,
} from './helpers/rpcTestUtils';

/** 任务快照最小形状 */
interface TaskSnapshot {
  /** 任务标识 */
  id: string;
  /** 任务状态 */
  status: string;
  /** 目标路径 */
  destPath: string;
  /** 失败信息 */
  failure?: { code: string };
}

/** 从响应数据中读取任务快照 */
function readTask(data: Record<string, unknown>): TaskSnapshot {
  return data.task as TaskSnapshot;
}

/** 查询任务快照 */
async function readTaskStatus(rootDir: string, taskId: string): Promise<TaskSnapshot> {
  /** 状态数据 */
  const data = await callOk('downloads', 'status', { rootDir, taskId });
  return readTask(data);
}

describe('downloads 域动作', () => {
  jest.setTimeout(20_000);

  it('缺少 URL 或目标路径时返回 invalid-payload', async () => {
    /** 临时根目录 */
    const root = makeTempDir('phase7-downloads-missing-');
    try {
      await callFailure('downloads', 'start', { rootDir: root, destPath: 'a.bin' }, 'invalid-payload');
      await callFailure(
        'downloads',
        'start',
        { rootDir: root, url: 'http://127.0.0.1:1/a.bin' },
        'invalid-payload',
      );
      await callFailure('downloads', 'cancel', { rootDir: root }, 'invalid-payload');
    } finally {
      removeTempDir(root);
    }
  });

  it('拒绝非 HTTP(S) URL', async () => {
    /** 临时根目录 */
    const root = makeTempDir('phase7-downloads-url-');
    try {
      await callFailure(
        'downloads',
        'start',
        { rootDir: root, url: 'file:///etc/passwd', destPath: 'a.bin' },
        'unsafe-input',
      );
    } finally {
      removeTempDir(root);
    }
  });

  it('拒绝越出根目录的目标路径', async () => {
    /** 临时根目录 */
    const root = makeTempDir('phase7-downloads-path-');
    try {
      await callFailure(
        'downloads',
        'start',
        { rootDir: root, url: 'http://127.0.0.1:1/a.bin', destPath: '../escape.bin' },
        'unsafe-input',
      );
      await callFailure(
        'downloads',
        'start',
        {
          rootDir: root,
          url: 'http://127.0.0.1:1/a.bin',
          destPath: path.join(path.dirname(root), 'outside.bin'),
        },
        'unsafe-input',
      );
    } finally {
      removeTempDir(root);
    }
  });

  it('从本地服务器真实下载并写入目标文件', async () => {
    /** 响应内容 */
    const body = 'phase7-download-body';
    /** 本地服务器 */
    const server: TestHttpServer = await startTestHttpServer((_request, response) => {
      response.writeHead(200, { 'content-length': Buffer.byteLength(body) });
      response.end(body);
    });
    /** 临时根目录 */
    const root = makeTempDir('phase7-downloads-real-');
    try {
      /** 启动数据 */
      const started = await callOk('downloads', 'start', {
        rootDir: root,
        id: 'real',
        url: `${server.url}/file.bin`,
        destPath: 'nested/file.bin',
        timeoutMs: 3_000,
      });
      /** 初始任务 */
      const initial = readTask(started);
      expect(['queued', 'downloading']).toContain(initial.status);

      await waitFor(async () => (await readTaskStatus(root, 'real')).status === 'completed');
      /** 最终任务 */
      const finished = await readTaskStatus(root, 'real');
      /** 目标文件 */
      const target = path.join(root, 'nested', 'file.bin');
      expect(finished.status).toBe('completed');
      expect(finished.destPath).toBe(target);
      expect(fs.readFileSync(target, 'utf8')).toBe(body);
    } finally {
      await server.close();
      removeTempDir(root);
    }
  });

  it('重复任务标识被拒绝且可取消进行中的任务', async () => {
    /** 本地服务器（延迟响应以便取消） */
    const server = await startTestHttpServer((_request, response) => {
      setTimeout(() => {
        if (!response.writableEnded) {
          response.writeHead(200, { 'content-length': '2' });
          response.end('ok');
        }
      }, 1_000);
    });
    /** 临时根目录 */
    const root = makeTempDir('phase7-downloads-cancel-');
    try {
      await callOk('downloads', 'start', {
        rootDir: root,
        id: 'slow',
        url: `${server.url}/slow.bin`,
        destPath: 'slow.bin',
        timeoutMs: 5_000,
      });
      await callFailure(
        'downloads',
        'start',
        {
          rootDir: root,
          id: 'slow',
          url: `${server.url}/other.bin`,
          destPath: 'other.bin',
        },
        'denied',
      );
      /** 取消数据 */
      const cancelled = await callOk('downloads', 'cancel', { rootDir: root, id: 'slow' });
      expect(cancelled.cancelled).toBe(true);
      await waitFor(async () => (await readTaskStatus(root, 'slow')).status === 'cancelled');
    } finally {
      await server.close();
      removeTempDir(root);
    }
  });

  it('超过字节上限时任务失败并清理分片', async () => {
    /** 响应内容 */
    const body = '0123456789';
    /** 本地服务器 */
    const server = await startTestHttpServer((_request, response) => {
      response.writeHead(200, { 'content-length': Buffer.byteLength(body) });
      response.end(body);
    });
    /** 临时根目录 */
    const root = makeTempDir('phase7-downloads-limit-');
    try {
      await callOk('downloads', 'start', {
        rootDir: root,
        id: 'cap',
        url: `${server.url}/big.bin`,
        destPath: 'big.bin',
        maxBytes: 4,
        timeoutMs: 3_000,
      });
      await waitFor(async () => (await readTaskStatus(root, 'cap')).status === 'failed');
      /** 失败任务 */
      const failed = await readTaskStatus(root, 'cap');
      expect(failed.failure?.code).toBe('size-limit');
      expect(fs.existsSync(path.join(root, 'big.bin'))).toBe(false);
      expect(fs.existsSync(path.join(root, 'big.bin.part'))).toBe(false);
    } finally {
      await server.close();
      removeTempDir(root);
    }
  });
});
