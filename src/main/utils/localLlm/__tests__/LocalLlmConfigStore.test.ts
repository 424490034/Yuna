/**
 * 本地 LLM 配置存储测试：损坏恢复、原子写入、并发串行与无效输入保护。
 *
 * @jest-environment node
 */

import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  LOCAL_LLM_FAULT_CODES,
  createLocalLlmFault,
  type LocalLlmModuleManifest,
  type LocalLlmResult,
  type ResolvedLocalLlmModule,
} from '../../../../shared/localLlm/contracts';
import {
  createDefaultLocalLlmConfig,
  LocalLlmConfigStore,
  type LocalLlmConfigData,
  type LocalLlmConfigStoreOptions,
  type LocalLlmRecordDownloadedVersionInput,
} from '../LocalLlmConfigStore';
import { getTestHostProfile, sha256Hex } from './helpers/moduleFixture';

// 固定时钟，便于断言下载时间
const FIXED_NOW = new Date('2026-12-19T10:00:00.000Z');

// 每个用例创建的临时目录
const tempRoots: string[] = [];

// 创建一个独立临时目录
async function makeTempRoot(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'local-llm-config-'));
  tempRoots.push(root);
  return root;
}

// 构造一份通过结构校验的解析成功值
function buildResolvedModule(
  overrides: Partial<ResolvedLocalLlmModule> = {},
): ResolvedLocalLlmModule {
  const host = getTestHostProfile();
  const moduleRoot = path.join(tmpdir(), 'local-llm-config-fixture-module');
  const manifest: LocalLlmModuleManifest = {
    kind: 'yuna-local-llm-module',
    schemaVersion: 1,
    moduleId: 'test.local-llm',
    moduleVersion: '1.0.0',
    hostProtocol: { min: 1, max: 1 },
    platform: host.platform,
    arch: host.arch,
    entrypoint: 'bin/engine.exe',
    files: [
      {
        path: 'bin/engine.exe',
        sha256: sha256Hex(Buffer.from('test-local-llm-engine-binary')),
      },
    ],
    dataLayout: { modelsDir: 'models', logsDir: 'logs' },
  };
  return {
    selection: { kind: 'folder', path: moduleRoot },
    moduleRoot,
    manifestPath: path.join(moduleRoot, 'local-llm-module.json'),
    manifestSha256: 'a'.repeat(64),
    manifest,
    entrypointPath: path.join(moduleRoot, 'bin', 'engine.exe'),
    keyId: 'test-key',
    ...overrides,
  };
}

// 创建使用独立配置文件的存储实例
async function createStore(
  overrides: Partial<LocalLlmConfigStoreOptions> = {},
): Promise<{ store: LocalLlmConfigStore; configPath: string; root: string }> {
  const root = await makeTempRoot();
  const configPath = path.join(root, 'config', 'local-llm-config.json');
  const store = new LocalLlmConfigStore({
    filePath: configPath,
    now: () => FIXED_NOW,
    ...overrides,
  });
  return { store, configPath, root };
}

afterEach(async () => {
  for (const root of tempRoots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

describe('LocalLlmConfigStore', () => {
  it('配置文件不存在时返回默认未配置值', async () => {
    const { store } = await createStore();
    expect(await store.load()).toEqual(createDefaultLocalLlmConfig());
  });

  it('保存最后成功模块、后端与已下载版本并可在新实例中读取', async () => {
    const { store, configPath } = await createStore();
    const resolved = buildResolvedModule();
    const saved = await store.saveActiveModule({ resolved });
    expect(saved.ok).toBe(true);
    expect((await store.setBackend('cuda')).ok).toBe(true);
    const downloaded = await store.recordDownloadedVersion({
      moduleId: 'test.local-llm',
      moduleVersion: '1.2.3',
      manifestSha256: 'c'.repeat(64),
    });
    expect(downloaded.ok).toBe(true);

    const reloaded = await new LocalLlmConfigStore({
      filePath: configPath,
    }).load();
    expect(reloaded.version).toBe(1);
    expect(reloaded.backend).toBe('cuda');
    expect(reloaded.activeModule).toEqual({
      selection: resolved.selection,
      moduleRoot: resolved.moduleRoot,
      manifestPath: resolved.manifestPath,
      entrypointPath: resolved.entrypointPath,
      manifestSha256: resolved.manifestSha256,
      moduleId: 'test.local-llm',
      moduleVersion: '1.0.0',
      keyId: 'test-key',
    });
    expect(reloaded.downloadedVersion).toEqual({
      moduleId: 'test.local-llm',
      moduleVersion: '1.2.3',
      manifestSha256: 'c'.repeat(64),
      downloadedAt: FIXED_NOW.toISOString(),
    });
    const rawConfig = JSON.parse(await readFile(configPath, 'utf8')) as unknown;
    expect(rawConfig).toMatchObject({ version: 1, backend: 'cuda' });
  });

  it('清除最后成功模块时保留后端与已下载版本', async () => {
    const { store } = await createStore();
    await store.saveActiveModule({ resolved: buildResolvedModule() });
    await store.setBackend('cuda');
    await store.recordDownloadedVersion({
      moduleId: 'test.local-llm',
      moduleVersion: '1.2.3',
      manifestSha256: 'c'.repeat(64),
      downloadedAt: '2026-12-18T00:00:00.000Z',
    });
    const cleared = await store.clearActiveModule();
    expect(cleared.ok).toBe(true);
    const loaded = await store.load();
    expect(loaded.activeModule).toBeNull();
    expect(loaded.backend).toBe('cuda');
    expect(loaded.downloadedVersion?.moduleVersion).toBe('1.2.3');
  });

  it.each([
    { name: '非 JSON 文本', content: 'not-json' },
    { name: '缺少字段的空对象', content: '{}' },
    {
      name: '不支持的配置版本',
      content: JSON.stringify({ ...createDefaultLocalLlmConfig(), version: 2 }),
    },
    {
      name: '后端取值非法',
      content: JSON.stringify({
        ...createDefaultLocalLlmConfig(),
        backend: 'vulkan',
      }),
    },
    {
      name: '最后模块路径为相对路径',
      content: JSON.stringify({
        ...createDefaultLocalLlmConfig(),
        activeModule: {
          ...buildResolvedModule(),
          selection: { kind: 'folder', path: 'relative/module' },
        },
      }),
    },
    {
      name: '下载记录哈希非法',
      content: JSON.stringify({
        ...createDefaultLocalLlmConfig(),
        downloadedVersion: {
          moduleId: 'test.local-llm',
          moduleVersion: '1.0.0',
          manifestSha256: 'bad',
          downloadedAt: FIXED_NOW.toISOString(),
        },
      }),
    },
  ])('配置损坏（$name）时按未配置处理且不抛出', async ({ content }) => {
    const { store, configPath } = await createStore();
    await mkdir(path.dirname(configPath), { recursive: true });
    await writeFile(configPath, content, 'utf8');
    await expect(store.load()).resolves.toEqual(createDefaultLocalLlmConfig());
  });

  it('并发写入被串行化，最终配置完整且不残留临时文件', async () => {
    const { store, configPath } = await createStore();
    const writeTasks: Array<Promise<LocalLlmResult<LocalLlmConfigData>>> = [];
    for (let index = 0; index < 12; index += 1) {
      writeTasks.push(
        store.recordDownloadedVersion({
          moduleId: 'test.local-llm',
          moduleVersion: `1.0.${index}`,
          manifestSha256: 'd'.repeat(64),
        }),
      );
    }
    const results = await Promise.all(writeTasks);
    expect(results.every((result) => result.ok)).toBe(true);
    const loaded = await store.load();
    expect(loaded.downloadedVersion?.moduleVersion).toBe('1.0.11');
    const parsed = JSON.parse(
      await readFile(configPath, 'utf8'),
    ) as LocalLlmConfigData;
    expect(parsed.downloadedVersion?.moduleVersion).toBe('1.0.11');
    const configDirEntries = await readdir(path.dirname(configPath));
    expect(configDirEntries).toEqual(['local-llm-config.json']);
  });

  it('并发混合写入按调用顺序落盘且不损坏配置', async () => {
    const { store, configPath } = await createStore();
    const resolved = buildResolvedModule();
    const results = await Promise.all([
      store.setBackend('cuda'),
      store.recordDownloadedVersion({
        moduleId: 'test.local-llm',
        moduleVersion: '2.0.0',
        manifestSha256: 'e'.repeat(64),
      }),
      store.saveActiveModule({ resolved }),
      store.setBackend('cpu'),
    ]);
    expect(results.every((result) => result.ok)).toBe(true);
    const loaded = await store.load();
    expect(loaded.backend).toBe('cpu');
    expect(loaded.downloadedVersion?.moduleVersion).toBe('2.0.0');
    expect(loaded.activeModule?.moduleVersion).toBe('1.0.0');
    expect(
      (JSON.parse(await readFile(configPath, 'utf8')) as LocalLlmConfigData)
        .version,
    ).toBe(1);
  });

  it('无效选择不会覆盖最后有效配置', async () => {
    const { store, configPath } = await createStore();
    const original = buildResolvedModule();
    const saved = await store.saveActiveModule({ resolved: original });
    expect(saved.ok).toBe(true);
    const beforeFailure = await readFile(configPath, 'utf8');

    // 情况一：选择路径不是宿主机绝对路径
    const relativeSelection = buildResolvedModule({
      selection: { kind: 'folder', path: 'relative/module' },
    });
    const relativeResult = await store.saveActiveModule({
      resolved: relativeSelection,
    });
    expect(relativeResult.ok).toBe(false);
    if (!relativeResult.ok) {
      expect(relativeResult.fault.code).toBe(
        LOCAL_LLM_FAULT_CODES.moduleSelectionInvalid,
      );
    }

    // 情况二：清单结构校验失败
    const invalidManifest = buildResolvedModule({
      manifest: {
        ...original.manifest,
        entrypoint: 'bin/not-listed.exe',
      },
    });
    const manifestResult = await store.saveActiveModule({
      resolved: invalidManifest,
    });
    expect(manifestResult.ok).toBe(false);

    // 情况三：注入的完整校验器拒绝新的候选模块
    const rejectingStore = new LocalLlmConfigStore({
      filePath: configPath,
      validateActiveModule: () => ({
        ok: false,
        fault: createLocalLlmFault({
          code: LOCAL_LLM_FAULT_CODES.platformUnsupported,
        }),
      }),
    });
    const rejectedCandidate = buildResolvedModule({
      manifest: { ...original.manifest, moduleVersion: '9.9.9' },
    });
    const rejectedResult = await rejectingStore.saveActiveModule({
      resolved: rejectedCandidate,
    });
    expect(rejectedResult.ok).toBe(false);
    if (!rejectedResult.ok) {
      expect(rejectedResult.fault.code).toBe(
        LOCAL_LLM_FAULT_CODES.platformUnsupported,
      );
    }

    expect(await readFile(configPath, 'utf8')).toBe(beforeFailure);
    expect((await store.load()).activeModule?.moduleVersion).toBe('1.0.0');
  });

  it('无效后端或无效下载记录不会覆盖已有配置', async () => {
    const { store, configPath } = await createStore();
    await store.setBackend('cuda');
    const before = await readFile(configPath, 'utf8');
    const badBackend = await store.setBackend('vulkan' as unknown as 'cpu');
    expect(badBackend.ok).toBe(false);
    if (!badBackend.ok) {
      expect(badBackend.fault.code).toBe(LOCAL_LLM_FAULT_CODES.configInvalid);
    }
    const badDownload = await store.recordDownloadedVersion({
      moduleId: 'test.local-llm',
      moduleVersion: 'not-semver',
      manifestSha256: 'e'.repeat(64),
    });
    expect(badDownload.ok).toBe(false);
    if (!badDownload.ok) {
      expect(badDownload.fault.code).toBe(LOCAL_LLM_FAULT_CODES.configInvalid);
    }
    expect(await readFile(configPath, 'utf8')).toBe(before);
    expect((await store.load()).backend).toBe('cuda');
  });

  it('写入令牌不会进入配置文件', async () => {
    const { store, configPath } = await createStore();
    const secret = 'local-llm-secret-token-9f2b7c';
    const resolved = buildResolvedModule();
    const resolvedWithSecret = {
      ...resolved,
      token: secret,
      selection: { ...resolved.selection, accessToken: secret },
    } as unknown as ResolvedLocalLlmModule;
    const saved = await store.saveActiveModule({
      resolved: resolvedWithSecret,
    });
    expect(saved.ok).toBe(true);
    const downloadedWithSecret = {
      moduleId: 'test.local-llm',
      moduleVersion: '1.2.3',
      manifestSha256: 'c'.repeat(64),
      token: secret,
    } as unknown as LocalLlmRecordDownloadedVersionInput;
    const recorded = await store.recordDownloadedVersion(downloadedWithSecret);
    expect(recorded.ok).toBe(true);
    const rawText = await readFile(configPath, 'utf8');
    expect(rawText).not.toContain(secret);
    expect(rawText).not.toMatch(/token|secret|password|authorization/i);
    const raw = JSON.parse(rawText) as Record<string, unknown>;
    expect(Object.keys(raw)).toEqual([
      'version',
      'activeModule',
      'backend',
      'downloadedVersion',
    ]);
  });

  it('写入失败返回 config_write_failed 且不抛出异常', async () => {
    const root = await makeTempRoot();
    const blocker = path.join(root, 'blocker');
    await writeFile(blocker, 'file-instead-of-directory', 'utf8');
    const store = new LocalLlmConfigStore({
      filePath: path.join(blocker, 'config.json'),
    });
    const result = await store.saveActiveModule({
      resolved: buildResolvedModule(),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fault.code).toBe(LOCAL_LLM_FAULT_CODES.configWriteFailed);
    }
    await expect(store.load()).resolves.toEqual(createDefaultLocalLlmConfig());
  });
});
