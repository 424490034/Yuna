/**
 * @jest-environment node
 */
// info Edge AI 配置映射测试：持久化合并、非法配置诚实失败、默认值还原与启动重放

/** 权威 Chrome UA（会话默认值） */
const DEFAULT_UA = 'Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36';

/** 磁盘文件内存副本（path → 内容） */
const mockDisk = new Map<string, string>();

/** 是否模拟落盘失败（用例内覆盖） */
let mockWriteFails = false;

jest.mock('node:fs', () => ({
  readFileSync: (target: string) => {
    if (!mockDisk.has(target)) {
      throw new Error('ENOENT');
    }
    return mockDisk.get(target) as string;
  },
  writeFileSync: (target: string, content: string) => {
    if (mockWriteFails) {
      throw new Error('EACCES');
    }
    mockDisk.set(target, content);
  },
  mkdirSync: () => undefined,
}));

/** 最近一次应用到会话的运行时配置 */
let mockAppliedConfig: Record<string, unknown> = {};
/** applyRuntimeConfig 的返回（用例内覆盖以模拟校验失败） */
let mockApplyResult: { ok: true } | { ok: false; error: string } = { ok: true };

/** 受控 Edge 会话配置对象 */
const mockEdgeSession = {
  applyRuntimeConfig: async (
    patch: Record<string, unknown>,
  ): Promise<{ ok: true } | { ok: false; error: string }> => {
    mockAppliedConfig = { ...mockAppliedConfig, ...patch };
    return mockApplyResult;
  },
  getRuntimeConfig: (): Record<string, unknown> => ({
    ...mockAppliedConfig,
    defaultUserAgent: DEFAULT_UA,
  }),
};

/** 会话分区实例（仅作为 ensureEdgeSessionConfigured 入参标识） */
const mockSessionPartition = { id: 'partition' };

jest.mock('electron', () => ({
  app: { getPath: (): string => '/tmp/edge-ai-test' },
  session: { fromPartition: (): unknown => mockSessionPartition },
}));

jest.mock('../../../agents/edge/edgePlaywright/edgePlaywrightWire', () => ({
  ensureEdgeSessionConfigured: (): unknown => mockEdgeSession,
}));

import path from 'node:path';

import {
  applyEdgeBrowserConfigPatch,
  readEdgeBrowserAiConfig,
  replayPersistedEdgeBrowserConfig,
  resetEdgeBrowserAiConfig,
} from '../edgeBrowserConfig';

/** 配置文件绝对路径（与实现约定的 userData 布局一致） */
const CONFIG_PATH = path.join(
  '/tmp/edge-ai-test',
  'edge-browser-ai-config.json',
);

beforeEach(() => {
  mockDisk.clear();
  mockAppliedConfig = {};
  mockApplyResult = { ok: true };
  mockWriteFails = false;
});

describe('读取配置', () => {
  it('无持久化文件时返回默认值', () => {
    const config = readEdgeBrowserAiConfig();
    expect(config.userAgent).toBe('');
    expect(config.blockTrackers).toBe(false);
    expect(config.proxyMode).toBe('system');
    expect(config.effectiveUserAgent).toBe(DEFAULT_UA);
  });

  it('持久化文件损坏时回退默认值', () => {
    mockDisk.set(CONFIG_PATH, '{not-json');
    const config = readEdgeBrowserAiConfig();
    expect(config.userAgent).toBe('');
    expect(config.defaultUserAgent).toBe(DEFAULT_UA);
  });

  it('回显已持久化配置并计算生效 UA', () => {
    mockDisk.set(
      CONFIG_PATH,
      JSON.stringify({ userAgent: 'CustomUA/1.0', blockTrackers: true }),
    );
    const config = readEdgeBrowserAiConfig();
    expect(config.userAgent).toBe('CustomUA/1.0');
    expect(config.effectiveUserAgent).toBe('CustomUA/1.0');
    expect(config.blockTrackers).toBe(true);
  });

  it('指纹能力边界明确列出不支持项', () => {
    const config = readEdgeBrowserAiConfig();
    expect(config.fingerprintCapability.supported).toEqual(['userAgent']);
    expect(config.fingerprintCapability.unsupported).toContain('webglVendor');
    expect(config.fingerprintCapability.unsupported).toContain('screenWidth');
  });
});

describe('应用配置', () => {
  it('增量合并并落盘', async () => {
    const result = await applyEdgeBrowserConfigPatch({
      userAgent: 'Agent/2.0',
      acceptLanguage: 'zh-CN',
    });
    expect(result.ok).toBe(true);
    expect(mockAppliedConfig.userAgent).toBe('Agent/2.0');
    expect(mockAppliedConfig.acceptLanguage).toBe('zh-CN');
    const persisted = JSON.parse(mockDisk.get(CONFIG_PATH) ?? '{}') as Record<
      string,
      unknown
    >;
    expect(persisted.userAgent).toBe('Agent/2.0');
  });

  it('保留未提交字段（与磁盘配置合并）', async () => {
    mockDisk.set(CONFIG_PATH, JSON.stringify({ blockTrackers: true }));
    await applyEdgeBrowserConfigPatch({ userAgent: 'Agent/3.0' });
    const persisted = JSON.parse(mockDisk.get(CONFIG_PATH) ?? '{}') as Record<
      string,
      unknown
    >;
    expect(persisted.blockTrackers).toBe(true);
    expect(persisted.userAgent).toBe('Agent/3.0');
  });

  it('请求头格式非法时诚实失败且不落盘', async () => {
    mockApplyResult = { ok: false, error: 'invalid-header-line' };
    const result = await applyEdgeBrowserConfigPatch({
      extraHeadersText: 'bad-line-without-colon',
    });
    expect(result).toEqual({ ok: false, error: 'invalid-header-line' });
    expect(mockDisk.has(CONFIG_PATH)).toBe(false);
  });

  it('自定义代理缺少规则时诚实失败', async () => {
    mockApplyResult = { ok: false, error: 'proxy-rules-required' };
    const result = await applyEdgeBrowserConfigPatch({ proxyMode: 'custom' });
    expect(result).toEqual({ ok: false, error: 'proxy-rules-required' });
  });

  it('落盘失败时回滚运行时配置并诚实失败', async () => {
    mockAppliedConfig = { userAgent: 'Old/1.0' };
    mockWriteFails = true;
    const result = await applyEdgeBrowserConfigPatch({
      userAgent: 'New/2.0',
    });
    expect(result).toEqual({ ok: false, error: 'config-persist-failed' });
    expect(mockAppliedConfig.userAgent).toBe('Old/1.0');
    expect(mockDisk.has(CONFIG_PATH)).toBe(false);
  });
});

describe('还原与重放', () => {
  it('还原默认值并落盘', async () => {
    mockDisk.set(CONFIG_PATH, JSON.stringify({ userAgent: 'Old/1.0' }));
    const result = await resetEdgeBrowserAiConfig();
    expect(result.ok).toBe(true);
    expect(mockAppliedConfig.userAgent).toBe('');
    const persisted = JSON.parse(mockDisk.get(CONFIG_PATH) ?? '{}') as Record<
      string,
      unknown
    >;
    expect(persisted.userAgent).toBe('');
  });

  it('启动重放已持久化配置', async () => {
    mockDisk.set(CONFIG_PATH, JSON.stringify({ acceptLanguage: 'en-US' }));
    await replayPersistedEdgeBrowserConfig();
    expect(mockAppliedConfig.acceptLanguage).toBe('en-US');
  });

  it('还原默认值时落盘失败同样回滚运行时', async () => {
    mockDisk.set(CONFIG_PATH, JSON.stringify({ userAgent: 'Kept/1.0' }));
    mockAppliedConfig = { userAgent: 'Kept/1.0' };
    mockWriteFails = true;
    const result = await resetEdgeBrowserAiConfig();
    expect(result).toEqual({ ok: false, error: 'config-persist-failed' });
    expect(mockAppliedConfig.userAgent).toBe('Kept/1.0');
  });
});
