/**
 * @jest-environment node
 */
import { createHash } from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ExternalPluginManager } from '../../external/manager';
import type {
  DownloadPluginInstallRecord,
  DownloadPluginInstalledState,
} from '../../external/externalTypes';
import type { ExternalPluginRecordStore } from '../../external/recordStore';
import type { DownloadPluginRegistry } from '../../registryTypes';
import { MarketplaceIndexClient } from '../indexClient';
import { RemoteMarketplaceOrchestrator } from '../orchestrator';
import type { MarketplaceIndexEntry } from '../types';
import { publicResolveHost } from './helpers/fakeDns';

/** 索引地址 */
const INDEX_URL = 'https://registry.example.com/index.json';

/** 创建远程条目 */
const createEntry = (
  overrides: Partial<MarketplaceIndexEntry> = {},
): MarketplaceIndexEntry => ({
  id: 'yuna.remote-test',
  name: '远程测试插件',
  version: '1.0.0',
  description: '远程市场测试',
  author: 'Yuna',
  tags: [],
  package: {
    url: 'https://cdn.example.com/plugin.zip',
    sha256: '',
    size: 0,
  },
  channel: 'stable',
  origin: 'community',
  ...overrides,
});

/** 写入市场源 */
const writeSource = async (baseDir: string): Promise<void> => {
  await fsp.writeFile(
    path.join(baseDir, 'marketplace-source.json'),
    JSON.stringify({ url: INDEX_URL, channel: 'stable' }),
    'utf8',
  );
};

/** 创建安装记录 */
const createRecord = (
  overrides: Partial<DownloadPluginInstallRecord> = {},
): DownloadPluginInstallRecord => ({
  id: 'yuna.remote-test',
  version: '1.0.0',
  sourceType: 'zip',
  sourcePath: 'remote',
  packageDir: 'packages/yuna.remote-test',
  digest: 'd'.repeat(64),
  installedAt: 1,
  updatedAt: 1,
  ...overrides,
});

/** 创建内存安装记录存储 */
const createRecordStore = (
  state: DownloadPluginInstalledState,
): ExternalPluginRecordStore => ({
  load: () => state,
  save: jest.fn(),
});

/** 创建权限预览 */
const createPreview = (): Awaited<ReturnType<ExternalPluginManager['inspectInstall']>> => ({
  manifest: {
    id: 'yuna.remote-test',
    name: '远程测试插件',
    version: '1.0.0',
    description: '',
    author: 'Yuna',
  },
  diff: {
    permissionsAdded: [],
    optionalPermissionsAdded: [],
    commandsAdded: [],
    hooksAdded: [],
    scriptEntryChanged: null,
    hostPermissionsAdded: [],
    hostPermissionsRemoved: [],
    hostPermissionRiskChanged: { from: 'low', to: 'low' },
  },
  grants: {},
  requiresConfirmation: false,
});

/** 创建管理器 */
const createManager = (): ExternalPluginManager => {
  const preview = createPreview();
  return {
    sync: jest.fn(),
    inspectInstall: jest.fn().mockResolvedValue(preview),
    inspectUpdate: jest.fn().mockResolvedValue(preview),
    install: jest.fn().mockResolvedValue({ plugin: {}, record: createRecord() }),
    update: jest.fn().mockResolvedValue({ plugin: {}, record: createRecord() }),
    uninstall: jest.fn(),
    getDiagnostics: jest.fn(),
  } as unknown as ExternalPluginManager;
};

/** 创建按地址返回索引或包的 fetch */
const createFetch = (entry: MarketplaceIndexEntry): typeof fetch =>
  jest.fn((input: RequestInfo | URL) => {
    if (String(input) === INDEX_URL) {
      return Promise.resolve(
        new Response(
          JSON.stringify({ schemaVersion: 1, plugins: [entry] }),
          { status: 200 },
        ),
      );
    }
    return Promise.resolve(new Response(bytes, { status: 200 }));
  }) as unknown as typeof fetch;

/** 判断是否请求过插件包 */
const requestedPackage = (fetchImpl: typeof fetch): boolean =>
  (fetchImpl as unknown as jest.Mock).mock.calls.some((call) =>
    String(call[0]).includes('plugin.zip'),
  );

const bytes = Buffer.from('remote-package');
const sha256 = createHash('sha256').update(bytes).digest('hex');

describe('RemoteMarketplaceOrchestrator 门禁', () => {
  let tempRoot = '';

  beforeEach(async () => {
    tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-remote-gate-'));
    await writeSource(tempRoot);
  });

  afterEach(async () => {
    await fsp.rm(tempRoot, { recursive: true, force: true });
  });

  /** 创建编排器 */
  const createOrchestrator = (
    entry: MarketplaceIndexEntry,
    options: {
      state?: DownloadPluginInstalledState;
      manager?: ExternalPluginManager;
      registry?: DownloadPluginRegistry;
      securityPolicy?: ConstructorParameters<
        typeof RemoteMarketplaceOrchestrator
      >[0]['securityPolicy'];
    } = {},
  ): { orchestrator: RemoteMarketplaceOrchestrator; fetchImpl: typeof fetch } => {
    const fetchImpl = createFetch(entry);
    const orchestrator = new RemoteMarketplaceOrchestrator({
      registry: options.registry ?? ({} as DownloadPluginRegistry),
      baseDir: tempRoot,
      resolveHost: publicResolveHost,
      client: new MarketplaceIndexClient({
        baseDir: tempRoot,
        fetchImpl,
        resolveHost: publicResolveHost,
        allowUnsignedIndex: true,
      }),
      createManager: () => options.manager ?? createManager(),
      recordStore: createRecordStore(
        options.state ?? { version: 1, plugins: {} },
      ),
      fetchImpl,
      securityPolicy: options.securityPolicy,
    });
    return { orchestrator, fetchImpl };
  };

  it('引擎不兼容时阻止安装且不下载包', async () => {
    const entry = createEntry({
      package: { url: 'https://cdn.example.com/plugin.zip', sha256, size: bytes.byteLength },
      engines: { yuna: '^3.0.0' },
    });
    const { orchestrator, fetchImpl } = createOrchestrator(entry);

    await expect(orchestrator.install('yuna.remote-test')).rejects.toThrow(
      '不兼容当前宿主版本',
    );
    expect(requestedPackage(fetchImpl)).toBe(false);
  });

  it('网络作用域非法时阻止安装', async () => {
    const entry = createEntry({
      package: { url: 'https://cdn.example.com/plugin.zip', sha256, size: bytes.byteLength },
      hostPermissions: ['file:///etc/*'],
    });
    const { orchestrator, fetchImpl } = createOrchestrator(entry);

    await expect(orchestrator.install('yuna.remote-test')).rejects.toThrow(
      '不兼容',
    );
    expect(requestedPackage(fetchImpl)).toBe(false);
  });

  it('安全公告命中时阻止安装', async () => {
    const entry = createEntry({
      package: { url: 'https://cdn.example.com/plugin.zip', sha256, size: bytes.byteLength },
    });
    const { orchestrator, fetchImpl } = createOrchestrator(entry, {
      securityPolicy: {
        schemaVersion: 1,
        advisories: [
          {
            id: 'ADV-1',
            status: 'active',
            reason: 'malware',
            affected: [{ type: 'id', id: 'yuna.remote-test' }],
          },
        ],
      },
    });

    await expect(orchestrator.install('yuna.remote-test')).rejects.toThrow(
      '安全公告阻断',
    );
    expect(requestedPackage(fetchImpl)).toBe(false);
  });

  it('签名者变化时阻止更新', async () => {
    const entry = createEntry({
      version: '1.1.0',
      signerKeyId: 'key-b',
      package: { url: 'https://cdn.example.com/plugin.zip', sha256, size: bytes.byteLength },
    });
    const { orchestrator, fetchImpl } = createOrchestrator(entry, {
      state: {
        version: 1,
        plugins: {
          'yuna.remote-test': createRecord({ signatureKeyId: 'key-a' }),
        },
      },
    });

    await expect(orchestrator.update('yuna.remote-test')).rejects.toThrow(
      '签名者已变更',
    );
    expect(requestedPackage(fetchImpl)).toBe(false);
  });

  it('注册表高风险作用域合并进权限确认', async () => {
    const entry = createEntry({
      hostPermissions: ['<all_urls>'],
      package: { url: 'https://cdn.example.com/plugin.zip', sha256, size: bytes.byteLength },
    });
    const { orchestrator } = createOrchestrator(entry);

    const outcome = await orchestrator.install('yuna.remote-test');
    expect(outcome.status).toBe('consent-required');
    if (outcome.status === 'consent-required') {
      expect(outcome.preview.requiresConfirmation).toBe(true);
      expect(outcome.preview.marketplace?.hostPermissionRisk).toBe('high');
    }
  });

  it('列表标记不兼容与可安装状态', async () => {
    const entry = createEntry({
      engines: { yuna: '^3.0.0' },
      package: { url: 'https://cdn.example.com/plugin.zip', sha256, size: bytes.byteLength },
    });
    const { orchestrator } = createOrchestrator(entry);

    const result = await orchestrator.list();
    expect(result.items[0].blocked).toBe(true);
    expect(result.items[0].installable).toBe(false);
    expect(result.items[0].blockReasons.join()).toContain('不兼容');
  });

  it('扫描外部与内置更新且不自动安装', async () => {
    const external = createEntry({
      version: '1.1.0',
      package: { url: 'https://cdn.example.com/plugin.zip', sha256, size: bytes.byteLength },
    });
    const builtin = createEntry({
      id: 'yuna.builtin',
      version: '2.0.0',
      origin: 'builtin',
      package: {
        url: 'https://cdn.example.com/builtin.zip',
        sha256,
        size: bytes.byteLength,
      },
    });
    const fetchImpl = jest.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({ schemaVersion: 1, plugins: [external, builtin] }),
          { status: 200 },
        ),
      ),
    ) as unknown as typeof fetch;
    const registry = {
      list: () => [
        {
          manifest: {
            id: 'yuna.builtin',
            version: '1.0.0',
            builtin: true,
          },
        },
      ],
    } as unknown as DownloadPluginRegistry;
    const manager = createManager();
    const orchestrator = new RemoteMarketplaceOrchestrator({
      registry,
      baseDir: tempRoot,
      resolveHost: publicResolveHost,
      client: new MarketplaceIndexClient({
        baseDir: tempRoot,
        fetchImpl,
        resolveHost: publicResolveHost,
        allowUnsignedIndex: true,
      }),
      createManager: () => manager,
      recordStore: createRecordStore({
        version: 1,
        plugins: { 'yuna.remote-test': createRecord() },
      }),
      fetchImpl,
    });

    const result = await orchestrator.scanUpdates();
    expect(result.updates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'yuna.remote-test', channel: 'community' }),
        expect.objectContaining({ id: 'yuna.builtin', channel: 'builtin' }),
      ]),
    );
    expect(manager.install).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
  });
});
