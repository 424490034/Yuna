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

/** 创建索引条目 */
const createEntry = (
  version: string,
  sha256: string,
  size: number,
): MarketplaceIndexEntry => ({
  id: 'yuna.remote-test',
  name: '远程测试插件',
  version,
  description: '远程市场测试',
  author: 'Yuna',
  tags: [],
  package: {
    url: 'https://cdn.example.com/plugin.zip',
    sha256,
    size,
  },
  channel: 'stable',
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
const createRecord = (version: string): DownloadPluginInstallRecord => ({
  id: 'yuna.remote-test',
  version,
  sourceType: 'zip',
  sourcePath: 'remote',
  packageDir: 'packages/yuna.remote-test',
  digest: 'd'.repeat(64),
  installedAt: 1,
  updatedAt: 1,
});

/** 创建内存安装记录存储 */
const createRecordStore = (
  state: DownloadPluginInstalledState,
): ExternalPluginRecordStore => ({
  load: () => state,
  save: jest.fn(),
});

/** 创建管理器 */
const createManager = (): ExternalPluginManager => {
  const preview = {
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
    },
    grants: {},
    requiresConfirmation: false,
  };
  return {
    sync: jest.fn(),
    inspectInstall: jest.fn().mockResolvedValue(preview),
    inspectUpdate: jest.fn().mockResolvedValue(preview),
    install: jest.fn().mockResolvedValue({ plugin: {}, record: {} }),
    update: jest.fn().mockResolvedValue({ plugin: {}, record: {} }),
    uninstall: jest.fn(),
    getDiagnostics: jest.fn(),
  } as unknown as ExternalPluginManager;
};

describe('RemoteMarketplaceOrchestrator', () => {
  let tempRoot = '';
  const bytes = Buffer.from('remote-package');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const registry = {} as unknown as DownloadPluginRegistry;

  beforeEach(async () => {
    tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-remote-orch-'));
    await writeSource(tempRoot);
  });

  afterEach(async () => {
    await fsp.rm(tempRoot, { recursive: true, force: true });
  });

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
  const requestedPackage = (fetchImpl: typeof fetch): boolean => {
    const calls = (fetchImpl as unknown as jest.Mock).mock.calls;
    return calls.some((call) => String(call[0]).includes('plugin.zip'));
  };

  it('已安装插件拒绝重复安装且不下载包', async () => {
    const entry = createEntry('1.0.0', sha256, bytes.byteLength);
    const fetchImpl = createFetch(entry);
    const orchestrator = new RemoteMarketplaceOrchestrator({
      registry,
      baseDir: tempRoot,
      resolveHost: publicResolveHost,
      client: new MarketplaceIndexClient({
          baseDir: tempRoot,
          resolveHost: publicResolveHost,
          fetchImpl,
          allowUnsignedIndex: true,
        }),
      createManager,
      recordStore: createRecordStore({
        version: 1,
        plugins: { 'yuna.remote-test': createRecord('1.0.0') },
      }),
      fetchImpl,
    });

    await expect(orchestrator.install('yuna.remote-test')).rejects.toThrow(
      '插件已安装',
    );
    expect(requestedPackage(fetchImpl)).toBe(false);
  });

  it('更新版本必须高于已安装版本', async () => {
    const entry = createEntry('1.0.0', sha256, bytes.byteLength);
    const fetchImpl = createFetch(entry);
    const orchestrator = new RemoteMarketplaceOrchestrator({
      registry,
      baseDir: tempRoot,
      resolveHost: publicResolveHost,
      client: new MarketplaceIndexClient({
          baseDir: tempRoot,
          resolveHost: publicResolveHost,
          fetchImpl,
          allowUnsignedIndex: true,
        }),
      createManager,
      recordStore: createRecordStore({
        version: 1,
        plugins: { 'yuna.remote-test': createRecord('2.0.0') },
      }),
      fetchImpl,
    });

    await expect(orchestrator.update('yuna.remote-test')).rejects.toThrow(
      '更新版本必须高于已安装版本',
    );
    expect(requestedPackage(fetchImpl)).toBe(false);
  });

  it('安装成功后调用管理器并删除临时文件', async () => {
    const entry = createEntry('1.0.0', sha256, bytes.byteLength);
    const manager = createManager();
    const fetchImpl = createFetch(entry);
    const orchestrator = new RemoteMarketplaceOrchestrator({
      registry,
      baseDir: tempRoot,
      resolveHost: publicResolveHost,
      client: new MarketplaceIndexClient({
          baseDir: tempRoot,
          resolveHost: publicResolveHost,
          fetchImpl,
          allowUnsignedIndex: true,
        }),
      createManager: () => manager,
      recordStore: createRecordStore({ version: 1, plugins: {} }),
      fetchImpl,
    });

    await orchestrator.install('yuna.remote-test');

    expect(manager.install).toHaveBeenCalledTimes(1);
    const calls = (manager.install as unknown as jest.Mock).mock.calls;
    const filePath = calls[0][0] as string;
    expect(filePath).toContain(path.join('.staging', 'downloads'));
    await expect(fsp.access(filePath)).rejects.toBeDefined();
  });

  it('更新成功后调用管理器写入新版本', async () => {
    const entry = createEntry('1.1.0', sha256, bytes.byteLength);
    const manager = createManager();
    const fetchImpl = createFetch(entry);
    const orchestrator = new RemoteMarketplaceOrchestrator({
      registry,
      baseDir: tempRoot,
      resolveHost: publicResolveHost,
      client: new MarketplaceIndexClient({
          baseDir: tempRoot,
          resolveHost: publicResolveHost,
          fetchImpl,
          allowUnsignedIndex: true,
        }),
      createManager: () => manager,
      recordStore: createRecordStore({
        version: 1,
        plugins: { 'yuna.remote-test': createRecord('1.0.0') },
      }),
      fetchImpl,
    });

    await orchestrator.update('yuna.remote-test');

    expect(manager.update).toHaveBeenCalledWith(
      'yuna.remote-test',
      expect.stringContaining(path.join('.staging', 'downloads')),
      expect.objectContaining({ requireConsent: true, confirm: true }),
    );
  });
});
