/**
 * @jest-environment node
 */
import {
  markShuttingDown,
  resetShutdownState,
} from '../lifecycle';
import { request, startHarness } from './helpers/serverHarness';

beforeEach(() => {
  resetShutdownState();
});

describe('健康检查与就绪状态', () => {
  it('/api/health 保留现有字段并新增 live、ready', async () => {
    const harness = await startHarness();
    try {
      const response = await request(harness.port, '/api/health');
      expect(response.status).toBe(200);
      expect(response.body?.status).toBe('ok');
      expect(response.body?.app).toBe('yuna-headless-server');
      expect(typeof response.body?.uptimeSeconds).toBe('number');
      expect(response.body?.live).toBe(true);
      expect(response.body?.ready).toBe(true);
      const engine = response.body?.engine as {
        reachable: boolean;
        version?: string;
      };
      expect(engine.reachable).toBe(true);
      expect(engine.version).toBe('1.37.0');
    } finally {
      await new Promise<void>((resolve) =>
        harness.server.close(() => resolve()),
      );
    }
  });

  it('/api/health/live 在引擎不可达时仍返回 200', async () => {
    const harness = await startHarness();
    harness.engineInfo.mockResolvedValueOnce({
      reachable: false,
      version: '',
      error: 'http://user:pass@internal/rpc unavailable',
    });
    try {
      const response = await request(harness.port, '/api/health/live');
      expect(response.status).toBe(200);
      expect(response.body?.live).toBe(true);
      expect(JSON.stringify(response.body)).not.toContain('internal');
    } finally {
      await new Promise<void>((resolve) =>
        harness.server.close(() => resolve()),
      );
    }
  });

  it('/api/health/ready 在引擎可达且未关闭时返回 200', async () => {
    const harness = await startHarness();
    try {
      const response = await request(harness.port, '/api/health/ready');
      expect(response.status).toBe(200);
      expect(response.body?.status).toBe('ready');
      expect(response.body?.ready).toBe(true);
      expect(response.body?.shuttingDown).toBe(false);
      const engine = response.body?.engine as Record<string, unknown>;
      expect(engine).not.toHaveProperty('error');
      expect(engine).not.toHaveProperty('version');
    } finally {
      await new Promise<void>((resolve) =>
        harness.server.close(() => resolve()),
      );
    }
  });

  it('/api/health/ready 在引擎不可达或关闭中返回 503 且不泄漏错误', async () => {
    const harness = await startHarness();
    try {
      harness.engineInfo.mockResolvedValueOnce({
        reachable: false,
        version: '',
        error: 'Bearer secret-token',
      });
      const degraded = await request(harness.port, '/api/health/ready');
      expect(degraded.status).toBe(503);
      expect(degraded.body?.status).toBe('not_ready');
      expect(JSON.stringify(degraded.body)).not.toContain('secret-token');

      markShuttingDown();
      const closing = await request(harness.port, '/api/health/ready');
      expect(closing.status).toBe(503);
      expect(closing.body?.shuttingDown).toBe(true);
    } finally {
      await new Promise<void>((resolve) =>
        harness.server.close(() => resolve()),
      );
    }
  });

  it('/api/health/ready 在引擎探测异常时返回 503', async () => {
    const harness = await startHarness();
    harness.engineInfo.mockRejectedValueOnce(new Error('secret-token'));
    try {
      const response = await request(harness.port, '/api/health/ready');
      expect(response.status).toBe(503);
      expect(JSON.stringify(response.body)).not.toContain('secret-token');
    } finally {
      await new Promise<void>((resolve) =>
        harness.server.close(() => resolve()),
      );
    }
  });
});
