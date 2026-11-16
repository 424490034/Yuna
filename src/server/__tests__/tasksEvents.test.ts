/**
 * @jest-environment node
 */
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHeadlessAuthRuntime } from '../auth/runtime';
import { loadServerConfig } from '../config';
import type { TaskDto, TaskQuery } from '../core/types';
import { request, startHarness } from './helpers/serverHarness';

/** 构建任务 */
const buildTask = (gid: string, name: string): TaskDto => ({
  gid,
  status: 'active',
  name,
  dir: '/downloads',
  totalLength: 100,
  completedLength: 50,
  downloadSpeed: 10,
  uploadSpeed: 0,
  progress: 50,
  connections: 2,
  isBt: false,
  errorCode: '',
  errorMessage: '',
  files: [],
});

/** SSE 读取结果 */
interface SseReadResult {
  /** 状态码 */
  status: number;
  /** 响应头 */
  headers: http.IncomingHttpHeaders;
  /** 事件数据 */
  data: Record<string, unknown>;
}

/**
 * 读取首个指定 SSE 事件
 * @param port 端口
 * @param route 路径
 * @param headers 请求头
 * @param targetEvent 事件名
 * @returns SSE 响应
 */
const readSseEvent = (
  port: number,
  route: string,
  headers: Record<string, string>,
  targetEvent: string,
): Promise<SseReadResult> => {
  return new Promise((resolve, reject) => {
    let settled = false;
    let buffer = '';
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: route,
        method: 'GET',
        headers,
      },
      (res) => {
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          if (settled) {
            return;
          }
          buffer += chunk;
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            let eventName = 'message';
            const dataLines: string[] = [];
            for (const line of frame.split('\n')) {
              if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trimStart());
              }
            }
            if (eventName !== targetEvent || dataLines.length === 0) {
              continue;
            }
            settled = true;
            const data = JSON.parse(dataLines.join('\n')) as Record<
              string,
              unknown
            >;
            res.destroy();
            req.destroy();
            resolve({
              status: res.statusCode ?? 0,
              headers: res.headers,
              data,
            });
            return;
          }
        });
      },
    );
    req.setTimeout(5000, () => {
      if (!settled) {
        settled = true;
        req.destroy(new Error('SSE 读取超时'));
      }
    });
    req.on('error', (error) => {
      if (!settled) {
        settled = true;
        reject(error);
      }
    });
    req.end();
  });
};

describe('任务分页与事件流', () => {
  let tempDir = '';
  let server: http.Server | null = null;
  let port = 0;
  let aliceHeaders: Record<string, string> = {};
  let harness: Awaited<ReturnType<typeof startHarness>> | null = null;
  const taskA = buildTask('aaaaaaaaaaaaaaaa', 'alice.zip');
  const taskB = buildTask('bbbbbbbbbbbbbbbb', 'bob.zip');
  const taskLegacy = buildTask('cccccccccccccccc', 'legacy.zip');

  beforeEach(async () => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'yuna-tasks-events-'));
    const config = loadServerConfig({
      env: {
        YUNA_DATA_DIR: tempDir,
        YUNA_AUTH_TOKEN: 'secret-token',
        YUNA_AUTH_DOWNLOADER_GROUPS: 'developers',
      },
      cwd: tempDir,
    });
    const runtime = createHeadlessAuthRuntime(config.auth);
    const aliceSession = runtime.issueSession({
      provider: 'ldap',
      subject: 'alice',
      username: 'alice',
      displayName: 'Alice',
      email: 'alice@example.com',
      groups: ['developers'],
    });
    const bobSession = runtime.issueSession({
      provider: 'ldap',
      subject: 'bob',
      username: 'bob',
      displayName: 'Bob',
      email: '',
      groups: [],
    });
    aliceHeaders = {
      cookie: `${config.auth.cookie.name}=${aliceSession.token}`,
    };
    runtime.ownership.claim(taskA.gid, aliceSession.principal);
    runtime.ownership.claim(taskB.gid, bobSession.principal);

    harness = await startHarness({}, undefined, undefined, runtime);
    server = harness.server;
    port = harness.port;
    harness.listTasks.mockImplementation(async (_query: TaskQuery) => [
      taskA,
      taskB,
      taskLegacy,
    ]);
    harness.getStats.mockImplementation(async () => ({
      downloadSpeed: 0,
      uploadSpeed: 0,
      numActive: 4,
      numWaiting: 5,
      numStopped: 6,
      numStoppedTotal: 7,
    }));
  });

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server?.close(() => resolve()));
      server = null;
    }
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('受限身份按可见任务计算总数', async () => {
    const first = await request(port, '/api/tasks?offset=0&limit=1', {
      headers: aliceHeaders,
    });
    expect(first.status).toBe(200);
    expect((first.body?.tasks as TaskDto[]).map((item) => item.gid)).toEqual([
      taskA.gid,
    ]);
    expect(first.body?.total).toBe(1);
    expect(first.body?.query).toEqual({
      status: 'all',
      offset: 0,
      limit: 1,
    });

    const second = await request(port, '/api/tasks?offset=1&limit=1', {
      headers: aliceHeaders,
    });
    expect(second.status).toBe(200);
    expect(second.body?.tasks).toEqual([]);
    expect(second.body?.total).toBe(1);
  });

  it('未受限身份按状态统计返回总数', async () => {
    const response = await request(
      port,
      '/api/tasks?status=all&offset=0&limit=20',
      { headers: { authorization: 'Bearer secret-token' } },
    );
    expect(response.status).toBe(200);
    expect(response.body?.total).toBe(15);
    expect(response.body?.query).toEqual({
      status: 'all',
      offset: 0,
      limit: 20,
    });
  });

  it('任务事件流鉴权并拒绝非法参数', async () => {
    const unauthorized = await request(port, '/api/tasks/events');
    expect(unauthorized.status).toBe(401);

    const invalid = await request(port, '/api/tasks/events?limit=999', {
      headers: aliceHeaders,
    });
    expect(invalid.status).toBe(400);
    expect(
      (invalid.body?.error as { code?: string } | undefined)?.code,
    ).toBe('INVALID_QUERY');
  });

  it('任务事件流推送归属过滤后的分页结果', async () => {
    const result = await readSseEvent(
      port,
      '/api/tasks/events?status=all&offset=0&limit=20',
      aliceHeaders,
      'tasks',
    );
    expect(result.status).toBe(200);
    expect(String(result.headers['content-type'])).toContain(
      'text/event-stream',
    );
    const payload = result.data as {
      tasks: TaskDto[];
      total: number;
      query: TaskQuery;
    };
    expect(payload.tasks.map((item) => item.gid)).toEqual([taskA.gid]);
    expect(payload.total).toBe(1);
    expect(payload.query).toEqual({
      status: 'all',
      offset: 0,
      limit: 20,
    });
  });
});
