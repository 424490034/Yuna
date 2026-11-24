/**
 * DAP 复用策略配置单测：默认值、配置段、环境变量、程序化覆盖与非法值
 *
 * @jest-environment node
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  DAP_REUSE_CAPABILITY_TTL_MS,
  DAP_REUSE_DEFAULT_POLICY,
  loadDapReusePolicy,
  resolveDapReusePolicy,
} from '../dapReusePolicy';

describe('resolveDapReusePolicy', () => {
  it('无配置时返回默认策略', () => {
    expect(resolveDapReusePolicy({ env: {} })).toEqual({
      enabled: true,
      capabilityCacheTtlMs: DAP_REUSE_CAPABILITY_TTL_MS,
      capabilityCacheMax: DAP_REUSE_DEFAULT_POLICY.capabilityCacheMax,
    });
  });

  it('配置段覆盖默认值，非法值被忽略', () => {
    const policy = resolveDapReusePolicy({
      env: {},
      sections: [
        { reuse: { enabled: false, capabilityCacheTtlMs: 5_000, capabilityCacheMax: 4 } },
        { reuse: { capabilityCacheMax: -1, capabilityCacheTtlMs: 'bad' } },
      ],
    });
    expect(policy.enabled).toBe(false);
    expect(policy.capabilityCacheTtlMs).toBe(5_000);
    expect(policy.capabilityCacheMax).toBe(4);
  });

  it('环境变量覆盖配置段', () => {
    const policy = resolveDapReusePolicy({
      sections: [{ reuse: { enabled: true, capabilityCacheTtlMs: 5_000, capabilityCacheMax: 4 } }],
      env: {
        YUNA_DAP_REUSE_ENABLED: '0',
        YUNA_DAP_REUSE_CACHE_TTL_MS: '9000',
        YUNA_DAP_REUSE_CACHE_MAX: '8',
      },
    });
    expect(policy.enabled).toBe(false);
    expect(policy.capabilityCacheTtlMs).toBe(9_000);
    expect(policy.capabilityCacheMax).toBe(8);
  });

  it('程序化覆盖优先级最高', () => {
    const policy = resolveDapReusePolicy({
      sections: [{ reuse: { enabled: false } }],
      env: { YUNA_DAP_REUSE_ENABLED: '0' },
      overrides: { enabled: true, capabilityCacheMax: 2 },
    });
    expect(policy.enabled).toBe(true);
    expect(policy.capabilityCacheMax).toBe(2);
  });

  it('容量取整且下限为 1，TTL 允许 0 表示不过期', () => {
    const policy = resolveDapReusePolicy({
      env: {},
      sections: [{ reuse: { capabilityCacheTtlMs: 0, capabilityCacheMax: 2.8 } }],
    });
    expect(policy.capabilityCacheTtlMs).toBe(0);
    expect(policy.capabilityCacheMax).toBe(2);
    expect(resolveDapReusePolicy({ env: {}, sections: [{ reuse: { capabilityCacheMax: 0 } }] })
      .capabilityCacheMax).toBe(DAP_REUSE_DEFAULT_POLICY.capabilityCacheMax);
  });
});

describe('loadDapReusePolicy', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'dap-reuse-policy-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it('从工作区 dap.json 读取 reuse 段', () => {
    writeFileSync(
      path.join(dir, 'dap.json'),
      JSON.stringify({
        adapters: {},
        reuse: { enabled: false, capabilityCacheTtlMs: 1234, capabilityCacheMax: 3 },
      }),
      'utf8',
    );
    const policy = loadDapReusePolicy({ cwd: dir, env: {} });
    expect(policy).toEqual({
      enabled: false,
      capabilityCacheTtlMs: 1_234,
      capabilityCacheMax: 3,
    });
  });

  it('配置文件损坏时回退默认策略', () => {
    writeFileSync(path.join(dir, 'dap.json'), '{ 不是合法 JSON', 'utf8');
    const policy = loadDapReusePolicy({ cwd: dir, env: {} });
    expect(policy.enabled).toBe(true);
    expect(policy.capabilityCacheTtlMs).toBe(DAP_REUSE_CAPABILITY_TTL_MS);
  });
});
