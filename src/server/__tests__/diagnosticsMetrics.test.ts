/**
 * @jest-environment node
 */
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import {
  authHeaders,
  request,
  startHarness,
} from './helpers/serverHarness';

/** 诊断包响应体结构 */
interface DiagnosticsBody {
  app?: string;
  version?: string;
  uptimeSeconds?: number;
  health?: { status?: string; live?: boolean; ready?: boolean };
  config?: { aria2?: { secretConfigured?: boolean } };
  metrics?: {
    tasks?: { active?: number; waiting?: number; stopped?: number } | null;
    notifications?: { total?: number; unread?: number } | null;
    memory?: { rssBytes?: number };
  };
  logs?: { file?: string | null; tail?: string[] };
}

/** 指标响应体结构 */
interface MetricsBody {
  metrics?: {
    uptimeSeconds?: number;
    memory?: { rssBytes?: number };
    tasks?: { active?: number; waiting?: number; stopped?: number } | null;
    notifications?: { total?: number; unread?: number } | null;
  };
}

describe('Headless 诊断包与指标接口', () => {
  let server: http.Server | null = null;
  let port = 0;
  let directory = '';
  let logFile = '';

  beforeAll(() => {
    directory = mkdtempSync(path.join(os.tmpdir(), 'yuna-diagnostics-'));
    logFile = path.join(directory, 'logs', 'server.log');
    mkdirSync(path.dirname(logFile), { recursive: true });
    writeFileSync(
      logFile,
      [
        JSON.stringify({ msg: 'startup token=super-secret' }),
        JSON.stringify({ msg: 'session yuna_session=cookie-value' }),
      ].join('\n') + '\n',
      'utf8',
    );
  });

  beforeEach(async () => {
    const harness = await startHarness({
      logFile,
      logMaxBytes: 4096,
      logMaxFiles: 2,
    });
    server = harness.server;
    port = harness.port;
  });

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server?.close(() => resolve()));
      server = null;
    }
  });

  afterAll(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('诊断包仅管理员可访问并返回可下载脱敏 JSON', async () => {
    const unauthorized = await request(port, '/api/diagnostics');
    expect(unauthorized.status).toBe(401);

    const response = await request(port, '/api/diagnostics', {
      headers: authHeaders,
    });
    expect(response.status).toBe(200);
    expect(String(response.headers['content-disposition'])).toContain(
      'attachment',
    );
    expect(String(response.headers['content-disposition'])).toContain(
      'yuna-diagnostics-',
    );
    const body = response.body as unknown as DiagnosticsBody;
    expect(body.app).toBe('yuna-headless-server');
    expect(typeof body.version).toBe('string');
    expect(body.version?.length).toBeGreaterThan(0);
    expect(body.uptimeSeconds).toBeGreaterThanOrEqual(0);
    expect(body.health?.status).toBe('ok');
    expect(body.health?.live).toBe(true);
    expect(body.config?.aria2?.secretConfigured).toBe(true);
    expect(body.metrics?.tasks).toEqual({
      active: 2,
      waiting: 3,
      stopped: 4,
      stoppedTotal: 5,
      downloadSpeed: 1024,
      uploadSpeed: 32,
    });
    expect(body.metrics?.notifications?.total).toBe(0);
    expect(body.logs?.file).toBe(logFile);
    expect(body.logs?.tail?.length).toBeGreaterThan(0);
    expect(body.logs?.tail?.join('\n')).toContain('[REDACTED]');

    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toContain('secret-token');
    expect(serialized).not.toContain('rpc-secret');
    expect(serialized).not.toContain('cookie-value');
    expect(serialized).not.toContain('super-secret');
  });

  it('指标接口返回运行时长、内存与任务/通知计数', async () => {
    const unauthorized = await request(port, '/api/metrics');
    expect(unauthorized.status).toBe(401);

    const response = await request(port, '/api/metrics', {
      headers: authHeaders,
    });
    expect(response.status).toBe(200);
    const metrics = (response.body as unknown as MetricsBody).metrics;
    expect(metrics?.uptimeSeconds).toBeGreaterThanOrEqual(0);
    expect(metrics?.memory?.rssBytes).toBeGreaterThan(0);
    expect(metrics?.tasks).toEqual({
      active: 2,
      waiting: 3,
      stopped: 4,
      stoppedTotal: 5,
      downloadSpeed: 1024,
      uploadSpeed: 32,
    });
    expect(metrics?.notifications?.total).toBe(0);
    expect(metrics?.notifications?.unread).toBe(0);
  });
});
