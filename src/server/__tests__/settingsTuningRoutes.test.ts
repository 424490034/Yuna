/**
 * @jest-environment node
 */
import type http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDefaultSettings } from '../core/settings';
import { DEFAULT_TUNING_SETTINGS } from '../core/tuning';
import type { ServerConfig } from '../core/types';
import {
  authHeaders,
  request,
  startHarness,
} from './helpers/serverHarness';

/** 当前测试服务 */
let server: http.Server | null = null;
/** 当前测试端口 */
let port = 0;
/** 当前临时目录 */
let workDir = '';

describe('settings tuning routes', () => {
  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server?.close(() => resolve()));
      server = null;
    }
    if (workDir) {
      await rm(workDir, { recursive: true, force: true });
      workDir = '';
    }
  });

  /**
   * 创建临时工作目录
   * @returns 临时目录路径
   */
  const createWorkDir = async () => {
    workDir = await mkdtemp(path.join(os.tmpdir(), 'yuna-tuning-routes-'));
    return workDir;
  };

  /**
   * 启动服务并记录实例
   * @param overrides 配置覆盖
   * @returns 测试句柄
   */
  const start = async (overrides: Partial<ServerConfig> = {}) => {
    const harness = await startHarness(overrides);
    server = harness.server;
    port = harness.port;
    return harness;
  };

  it('调优接口强制鉴权', async () => {
    await start();
    const routes: Array<{ method: string; path: string }> = [
      { method: 'GET', path: '/api/settings/tuning' },
      { method: 'PUT', path: '/api/settings/tuning' },
      { method: 'GET', path: '/api/settings/tuning/recommendation' },
    ];
    for (const route of routes) {
      const response = await request(port, route.path, {
        method: route.method,
      });
      expect(response.status).toBe(401);
    }
  });

  it('读取默认调优参数', async () => {
    await start();
    const response = await request(port, '/api/settings/tuning', {
      headers: authHeaders,
    });
    expect(response.status).toBe(200);
    expect(response.body?.tuning).toEqual(DEFAULT_TUNING_SETTINGS);
  });

  it('更新调优参数并回填未提交字段', async () => {
    const fake = await start();
    const response = await request(port, '/api/settings/tuning', {
      method: 'PUT',
      headers: authHeaders,
      body: { tuning: { maxConcurrentDownloads: 10, seedRatio: 2.5 } },
    });
    expect(response.status).toBe(200);
    expect(response.body?.tuning).toMatchObject({
      maxConcurrentDownloads: 10,
      seedRatio: 2.5,
      split: DEFAULT_TUNING_SETTINGS.split,
    });
    expect(fake.updateSettings).toHaveBeenCalledWith({
      tuning: { maxConcurrentDownloads: 10, seedRatio: 2.5 },
    });
  });

  it('兼容 PUT /api/settings 提交调优参数', async () => {
    const fake = await start();
    const response = await request(port, '/api/settings', {
      method: 'PUT',
      headers: authHeaders,
      body: { tuning: { diskCache: 0 } },
    });
    expect(response.status).toBe(200);
    expect(response.body?.settings).toEqual({
      ...createDefaultSettings(),
      tuning: { ...DEFAULT_TUNING_SETTINGS, diskCache: 0 },
    });
    expect(fake.updateSettings).toHaveBeenCalledWith({
      tuning: { diskCache: 0 },
    });
  });

  it('拒绝非法调优参数', async () => {
    const fake = await start();
    const cases = [
      { split: 0 },
      { maxConcurrentDownloads: 1.5 },
      { fileAllocation: 'copy' },
      { diskCache: '16' },
    ];
    for (const tuning of cases) {
      const response = await request(port, '/api/settings/tuning', {
        method: 'PUT',
        headers: authHeaders,
        body: { tuning },
      });
      expect(response.status).toBe(400);
      expect(
        (response.body?.error as { code?: string } | undefined)?.code,
      ).toBe('INVALID_TUNING');
    }
    expect(fake.updateSettings).not.toHaveBeenCalled();
  });

  it('基于引擎统计返回调优建议', async () => {
    const dir = await createWorkDir();
    await start({ downloadDir: dir, allowedDirs: [dir] });
    const response = await request(
      port,
      '/api/settings/tuning/recommendation',
      { headers: authHeaders },
    );
    expect(response.status).toBe(200);
    expect(response.body?.stats).toMatchObject({
      numActive: 2,
      numWaiting: 3,
    });
    const disk = response.body?.disk as {
      path: string;
      totalBytes: number;
      freeBytes: number;
      freeRatio: number;
    } | null;
    expect(disk?.path).toBe(dir);
    expect(disk?.totalBytes).toBeGreaterThan(0);
    expect(disk?.freeBytes).toBeGreaterThanOrEqual(0);
    expect(disk?.freeRatio).toBeGreaterThanOrEqual(0);
    expect(disk?.freeRatio).toBeLessThanOrEqual(1);
    const recommendations = response.body?.recommendations as Array<{
      field: string;
      reason: string;
    }>;
    const fields = recommendations.map((item) => item.field);
    expect(fields).toContain('maxConnectionPerServer');
    expect(fields).toContain('diskCache');
    expect(fields).toContain('btMaxPeers');
    for (const item of recommendations) {
      expect(item.reason.length).toBeGreaterThan(0);
    }
  });

  it('引擎统计不可用时仍返回设置建议', async () => {
    const fake = await start();
    fake.getStats.mockRejectedValueOnce(new Error('engine down'));
    const response = await request(
      port,
      '/api/settings/tuning/recommendation',
      { headers: authHeaders },
    );
    expect(response.status).toBe(200);
    expect(response.body?.stats).toBeNull();
    const fields = (
      response.body?.recommendations as Array<{ field: string }>
    ).map((item) => item.field);
    expect(fields).not.toContain('diskCache');
    expect(fields).toContain('maxConnectionPerServer');
  });

  it('磁盘探测失败时 disk 为 null 且建议仍可用', async () => {
    const dir = await createWorkDir();
    await start({
      downloadDir: path.join(dir, 'missing'),
      allowedDirs: [dir],
    });
    const response = await request(
      port,
      '/api/settings/tuning/recommendation',
      { headers: authHeaders },
    );
    expect(response.status).toBe(200);
    expect(response.body?.disk).toBeNull();
    const fields = (
      response.body?.recommendations as Array<{ field: string }>
    ).map((item) => item.field);
    expect(fields).toContain('maxConnectionPerServer');
    expect(fields).toContain('diskCache');
  });
});
