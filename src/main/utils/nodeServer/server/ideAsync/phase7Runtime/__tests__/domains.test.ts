/**
 * phase7Runtime 域处理器测试 — 每个域 status/health 与安全真实操作。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { dispatchPhase7Runtime } from '../core';
import { PHASE7_RUNTIME_DOMAINS, type Phase7RuntimeDomain } from '../types';

/** 临时工作区根目录（真实 spotlight 查询用） */
let workspaceRoot = '';

/** 临时下载根目录（真实下载服务状态用） */
let downloadRoot = '';

/** 临时小模型缓存根目录（真实模型列表用） */
let tinyCacheRoot = '';

/** 读取域状态数据 */
async function readDomainData(
  domain: Phase7RuntimeDomain,
  action = 'status',
  payload?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const response = await dispatchPhase7Runtime({ domain, action, payload });
  expect(response.ok).toBe(true);
  if (!response.ok) {
    throw new Error(response.error);
  }
  return response.data as Record<string, unknown>;
}

beforeAll(() => {
  workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'phase7-spotlight-'));
  downloadRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'phase7-downloads-'));
  tinyCacheRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'phase7-tiny-'));
  fs.writeFileSync(path.join(workspaceRoot, 'hello-world.txt'), 'hello');
});

afterAll(() => {
  fs.rmSync(workspaceRoot, { recursive: true, force: true });
  fs.rmSync(downloadRoot, { recursive: true, force: true });
  fs.rmSync(tinyCacheRoot, { recursive: true, force: true });
});

describe('每个域均支持 status 与 health', () => {
  it.each(PHASE7_RUNTIME_DOMAINS)('%s 域 status/health 返回成功', async (domain) => {
    const status = await readDomainData(domain as Phase7RuntimeDomain);
    const health = await readDomainData(domain as Phase7RuntimeDomain, 'health');
    expect(status).toBeDefined();
    expect(health).toBeDefined();
  });
});

describe('eval 域', () => {
  it('默认关闭并返回归一化设置', async () => {
    const data = await readDomainData('eval');
    expect(data.domain).toBe('eval');
    expect(data.enabled).toBe(false);
    expect(data.language).toBe('js');
    expect(typeof data.perCellTimeoutMs).toBe('number');
  });
});

describe('webkit 域', () => {
  it('探测不存在的宿主时返回 missing', async () => {
    const missingPath = path.join(os.tmpdir(), `phase7-missing-webkit-${Date.now()}`);
    const data = await readDomainData('webkit', 'status', { configuredPath: missingPath });
    expect(data.domain).toBe('webkit');
    expect(data.available).toBe(false);
    expect(data.failure).toBe('missing');
  });
});

describe('proTools 域', () => {
  it('默认全部工具关闭且可执行文件未配置', async () => {
    const data = await readDomainData('proTools');
    const tools = data.tools as Array<{ enabled: boolean; available: boolean }>;
    expect(data.domain).toBe('proTools');
    expect(Array.isArray(tools)).toBe(true);
    expect(tools.length).toBeGreaterThan(0);
    expect(tools.every((tool) => tool.enabled === false)).toBe(true);
  });
});

describe('downloads 域', () => {
  it('返回真实服务状态与空队列', async () => {
    const data = await readDomainData('downloads', 'status', { rootDir: downloadRoot });
    expect(data.domain).toBe('downloads');
    expect(data.rootDir).toBe(path.resolve(downloadRoot));
    expect(data.activeCount).toBe(0);
    expect(data.historyCount).toBe(0);
  });
});

describe('launch 域', () => {
  it('返回空进程注册表', async () => {
    const data = await readDomainData('launch');
    expect(data.domain).toBe('launch');
    expect(data.activeCount).toBe(0);
    expect(data.processes).toEqual([]);
  });
});

describe('ovnfs 域', () => {
  it('默认选择 worktree 后端且 OVNFS 关闭', async () => {
    const data = await readDomainData('ovnfs');
    expect(data.domain).toBe('ovnfs');
    expect(data.backend).toBe('worktree');
    expect(data.ovnfsEnabled).toBe(false);
    expect(data.reason).toBe('ovnfs_disabled');
  });
});

describe('predict 域', () => {
  it('默认停止且策略关闭', async () => {
    const data = await readDomainData('predict');
    expect(data.domain).toBe('predict');
    expect(data.running).toBe(false);
    expect(data.mode).toBe('stopped');
    expect(data.enabled).toBe(false);
  });
});

describe('tiny 域', () => {
  it('list 返回真实缓存目录扫描结果', async () => {
    const data = await readDomainData('tiny', 'list', { cacheRoot: tinyCacheRoot });
    expect(data.domain).toBe('tiny');
    expect(data.cacheRoot).toBe(path.resolve(tinyCacheRoot));
    expect(data.entries).toEqual([]);
    expect(data.readyCount).toBe(0);
  });
});

describe('spotlight 域', () => {
  it('默认关闭时不扫描文件系统', async () => {
    const data = await readDomainData('spotlight', 'query', {
      root: workspaceRoot,
      query: 'hello',
    });
    expect(data.reason).toBe('disabled');
    expect(data.scanned).toBe(0);
  });

  it('显式启用后执行真实查询', async () => {
    const data = await readDomainData('spotlight', 'query', {
      root: workspaceRoot,
      query: 'hello',
      policy: { enabled: true },
    });
    expect(data.reason).toBe('ok');
    expect(data.matched).toBeGreaterThan(0);
    const items = data.items as Array<{ candidate: { name?: string } }>;
    expect(items[0]?.candidate.name).toBe('hello-world.txt');
  });

  it('缺少查询根目录时映射为 invalid-payload', async () => {
    const response = await dispatchPhase7Runtime({
      domain: 'spotlight',
      action: 'query',
      payload: { query: 'hello' },
    });
    expect(response).toMatchObject({ ok: false, code: 'invalid-payload' });
  });
});
