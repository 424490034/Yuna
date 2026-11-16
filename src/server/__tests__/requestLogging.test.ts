/**
 * @jest-environment node
 */
import http from 'node:http';
import { setLogSink } from '../logger';
import { startHarness } from './helpers/serverHarness';

/** 捕获的日志行 */
let lines: string[] = [];

/**
 * 发起请求并读取状态与响应头
 * @param port 服务端口
 * @param route 请求路径
 * @param headers 请求头
 * @returns 状态码与响应头
 */
const requestHeaders = (
  port: number,
  route: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; headers: http.IncomingHttpHeaders }> => {
  return new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port, path: route, headers }, (res) => {
        res.resume();
        res.on('end', () => {
          resolve({ status: res.statusCode ?? 0, headers: res.headers });
        });
      })
      .on('error', reject);
  });
};

beforeEach(() => {
  lines = [];
  setLogSink((line) => {
    lines.push(line);
  });
});

afterEach(() => {
  setLogSink(null);
});

describe('请求日志与请求 ID', () => {
  it('复用客户端合法请求 ID 并写入响应头', async () => {
    const harness = await startHarness();
    try {
      const response = await requestHeaders(harness.port, '/api/health', {
        'x-request-id': 'req-12345678',
      });
      expect(response.status).toBe(200);
      expect(response.headers['x-request-id']).toBe('req-12345678');
      await new Promise<void>((resolve) => setTimeout(resolve, 10));
      const entry = JSON.parse(lines[0]) as Record<string, unknown>;
      expect(entry.msg).toBe('request');
      expect(entry.requestId).toBe('req-12345678');
      expect(entry.method).toBe('GET');
      expect(entry.path).toBe('/api/health');
      expect(entry.status).toBe(200);
      expect(typeof entry.durationMs).toBe('number');
    } finally {
      await new Promise<void>((resolve) =>
        harness.server.close(() => resolve()),
      );
    }
  });

  it('非法请求 ID 重新生成并记录日志', async () => {
    const harness = await startHarness();
    try {
      const response = await requestHeaders(harness.port, '/api/health', {
        'x-request-id': 'bad id!',
      });
      expect(response.status).toBe(200);
      const requestId = String(response.headers['x-request-id']);
      expect(requestId).not.toBe('bad id!');
      expect(requestId).toMatch(/^[A-Za-z0-9._-]{8,128}$/);
      await new Promise<void>((resolve) => setTimeout(resolve, 10));
      const entry = JSON.parse(lines[0]) as Record<string, unknown>;
      expect(entry.requestId).toBe(requestId);
    } finally {
      await new Promise<void>((resolve) =>
        harness.server.close(() => resolve()),
      );
    }
  });

  it('只记录脱敏路径，不记录查询参数与请求体', async () => {
    const harness = await startHarness();
    try {
      await requestHeaders(
        harness.port,
        '/api/health?access_token=secret-token&cookie=session-cookie',
      );
      await new Promise<void>((resolve) => setTimeout(resolve, 10));
      expect(lines[0]).not.toContain('secret-token');
      expect(lines[0]).not.toContain('session-cookie');
      expect(lines[0]).not.toContain('access_token');
      expect(lines[0]).not.toContain('?');
      const entry = JSON.parse(lines[0]) as Record<string, unknown>;
      expect(entry.path).toBe('/api/health');
    } finally {
      await new Promise<void>((resolve) =>
        harness.server.close(() => resolve()),
      );
    }
  });
});
