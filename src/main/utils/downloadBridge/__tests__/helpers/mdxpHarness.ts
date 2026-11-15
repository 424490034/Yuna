import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DownloadBridgeServer } from '../../bridgeServer';
import type { DownloadSubmitter } from '../../downloadSubmit';
import type { BridgeTaskController } from '../../bridgeTasks';
import type { MdxpEngineStatus } from '../../mdxpTypes';
import { PairingService } from '../../pairingService';
import { TrustedClientStore } from '../../tokenStore';
import type { BridgeTaskDetail, BridgeTaskStatus } from '../../types';

/** 扩展 ID */
export const EXT_ID = 'a'.repeat(32);

/** 扩展来源 */
export const ORIGIN = `chrome-extension://${EXT_ID}`;

/** 媒体任务 UUID */
export const MEDIA_ID = '6f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f';

/** aria2 任务 GID */
export const ARIA2_ID = 'aaa1';

/** HTTP 结果 */
export interface HttpResult {
  /** 状态码 */
  status: number;
  /** JSON 响应体 */
  body: Record<string, unknown> | null;
}

/** 任务控制器桩 */
export interface TaskControllerMock {
  list: jest.Mock;
  details: jest.Mock;
  detail: jest.Mock;
  pause: jest.Mock;
  resume: jest.Mock;
  remove: jest.Mock;
}

/** 测试桥接环境 */
export interface MdxpHarness {
  server: DownloadBridgeServer;
  port: number;
  token: string;
  submitMock: jest.Mock;
  tasksMock: TaskControllerMock;
  engineStatusMock: jest.Mock;
  cleanup: () => Promise<void>;
}

/** 构造任务详情 */
export const makeDetail = (
  overrides: Partial<BridgeTaskDetail> & { id: string; status: BridgeTaskStatus },
): BridgeTaskDetail => ({
  type: 'http',
  name: `${overrides.id}.bin`,
  bytesDone: 250,
  bytesTotal: 1000,
  speedBps: 512,
  progress: 0.25,
  dir: 'C:/downloads',
  error: null,
  errorCode: null,
  etaSec: 2,
  createdAt: 1,
  finishedAt: 0,
  finalPath: null,
  infoHash: null,
  ...overrides,
});

/** 发起 HTTP 请求 */
const request = (
  port: number,
  route: string,
  options: {
    method?: string;
    body?: unknown;
    rawBody?: string;
    headers?: Record<string, string>;
  } = {},
): Promise<HttpResult> =>
  new Promise((resolve, reject) => {
    const payload =
      options.rawBody !== undefined
        ? options.rawBody
        : options.body === undefined
          ? undefined
          : JSON.stringify(options.body);
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: route,
        method: options.method ?? 'POST',
        headers: {
          'content-type': 'application/json',
          ...(payload ? { 'content-length': Buffer.byteLength(payload) } : {}),
          ...(options.headers ?? {}),
        },
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          raw += chunk;
        });
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            body: raw ? (JSON.parse(raw) as Record<string, unknown>) : null,
          });
        });
      },
    );
    req.on('error', reject);
    if (payload) {
      req.write(payload);
    }
    req.end();
  });

/** 发起 JSON-RPC 请求 */
export const rpc = (
  port: number,
  token: string | undefined,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<HttpResult> =>
  request(port, '/mdxp', {
    body,
    headers: {
      origin: ORIGIN,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
  });

/** 发起原始请求 */
export const rawPost = (
  port: number,
  token: string,
  rawBody: string,
): Promise<HttpResult> =>
  request(port, '/mdxp', {
    rawBody,
    headers: { origin: ORIGIN, authorization: `Bearer ${token}` },
  });

/** 发起 GET 请求 */
export const get = (
  port: number,
  route: string,
  headers: Record<string, string> = {},
): Promise<HttpResult> =>
  request(port, route, { method: 'GET', headers: { origin: ORIGIN, ...headers } });

/**
 * 创建测试桥接环境
 * @returns 测试环境
 */
export const createMdxpHarness = async (): Promise<MdxpHarness> => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mdxp-facade-'));
  const store = new TrustedClientStore({
    filePath: path.join(tempDir, 'clients.json'),
  });
  const pairing = new PairingService({ store });
  const submitMock = jest.fn(async () => ({
    taskId: ARIA2_ID,
    duplicate: false,
  }));
  const tasksMock: TaskControllerMock = {
    list: jest.fn(async () => ({ tasks: [] })),
    details: jest.fn(async () => []),
    detail: jest.fn(async () => null),
    pause: jest.fn(async () => undefined),
    resume: jest.fn(async () => undefined),
    remove: jest.fn(async () => undefined),
  };
  const engineStatusMock = jest.fn(
    (): MdxpEngineStatus => ({
      state: 'ready',
      version: '1.2.3',
      error: null,
    }),
  );
  const server = new DownloadBridgeServer({
    store,
    pairing,
    submitter: { submit: submitMock } as unknown as DownloadSubmitter,
    tasks: tasksMock as unknown as BridgeTaskController,
    ports: [],
    getEngineStatus: engineStatusMock,
  });
  await server.start();
  const added = await store.add({
    browser: 'chromium',
    extensionId: EXT_ID,
    installationId: 'install-0001',
    origin: ORIGIN,
  });

  return {
    server,
    port: server.getHealth().port as number,
    token: added.token,
    submitMock,
    tasksMock,
    engineStatusMock,
    cleanup: async () => {
      await server.stop();
      await fs.rm(tempDir, { recursive: true, force: true });
    },
  };
};
