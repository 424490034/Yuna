import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDownloadPluginRegistry } from '../../registry';
import { createMemoryDownloadPluginStore } from '../../__tests__/helpers/memoryStore';
import { createExternalPluginManager } from '../manager';

/** 创建临时目录 */
const createTempDir = (): Promise<string> =>
  fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-dplugin-integrity-'));

/** 写入插件目录 */
const writePlugin = async ({
  root,
  id,
  host,
}: {
  root: string;
  id: string;
  host: string;
}): Promise<string> => {
  const directory = path.join(root, `${id}-source`);
  await fsp.mkdir(directory, { recursive: true });
  await fsp.writeFile(
    path.join(directory, 'plugin.json'),
    JSON.stringify({
      apiVersion: 2,
      id,
      name: id,
      version: '1.0.0',
      hooks: ['beforeCreate'],
      permissions: ['log'],
      config: [],
      rules: [
        {
          id: 'mirror',
          type: 'urlRewrite',
          match: { type: 'host', value: host },
          replacement: 'https://mirror.example.net',
        },
      ],
    }),
    'utf8',
  );
  return directory;
};

/** 创建测试注册表 */
const createRegistry = () =>
  createDownloadPluginRegistry({
    store: createMemoryDownloadPluginStore(),
    definitions: [],
    now: () => 1700000000000,
  });

/** 已安装记录文件结构 */
interface InstalledRecordFile {
  /** 安装记录集合 */
  plugins: Record<string, { lastError?: string }>;
}

describe('external plugin package integrity', () => {
  it('篡改包被拒绝加载，其他插件仍加载并记录 lastError', async () => {
    const root = await createTempDir();
    const baseDir = path.join(root, 'data');
    const goodSource = await writePlugin({
      root,
      id: 'example.good',
      host: 'good.example.com',
    });
    const tamperedSource = await writePlugin({
      root,
      id: 'example.tampered',
      host: 'tampered.example.com',
    });
    const manager = createExternalPluginManager({
      registry: createRegistry(),
      baseDir,
      allowUnsigned: true,
    });
    await manager.install(goodSource);
    await manager.install(tamperedSource);

    const tamperedDir = path.join(
      baseDir,
      'packages',
      'example.tampered',
      '1.0.0',
    );
    await fsp.appendFile(path.join(tamperedDir, 'plugin.json'), '\n', 'utf8');

    const registry = createRegistry();
    const nextManager = createExternalPluginManager({
      registry,
      baseDir,
      allowUnsigned: true,
    });
    const sync = await nextManager.sync();

    expect(sync.loaded).toEqual(['example.good']);
    expect(sync.failed).toHaveLength(1);
    expect(sync.failed[0]?.id).toBe('example.tampered');
    expect(sync.failed[0]?.error).toContain('插件包完整性校验失败');
    expect(registry.has('example.good')).toBe(true);
    expect(registry.has('example.tampered')).toBe(false);

    const stored = JSON.parse(
      await fsp.readFile(path.join(baseDir, 'installed.json'), 'utf8'),
    ) as InstalledRecordFile;
    expect(stored.plugins['example.tampered']?.lastError).toContain(
      '插件包完整性校验失败',
    );

    const diagnostics = nextManager.getDiagnostics();
    const good = diagnostics.plugins.find((item) => item.id === 'example.good');
    const tampered = diagnostics.plugins.find(
      (item) => item.id === 'example.tampered',
    );
    expect(good?.integrity).toBe('ok');
    expect(tampered?.integrity).toBe('mismatch');
    expect(tampered?.actualDigest).toMatch(/^[a-f0-9]{64}$/);

    await fsp.rm(root, { recursive: true, force: true });
  });

  it('包目录缺失时同步失败但诊断不抛错', async () => {
    const root = await createTempDir();
    const baseDir = path.join(root, 'data');
    const source = await writePlugin({
      root,
      id: 'example.missing',
      host: 'missing.example.com',
    });
    const manager = createExternalPluginManager({
      registry: createRegistry(),
      baseDir,
      allowUnsigned: true,
    });
    await manager.install(source);
    await fsp.rm(path.join(baseDir, 'packages', 'example.missing', '1.0.0'), {
      recursive: true,
      force: true,
    });

    const registry = createRegistry();
    const nextManager = createExternalPluginManager({
      registry,
      baseDir,
      allowUnsigned: true,
    });
    const sync = await nextManager.sync();
    expect(sync.failed[0]?.error).toContain('插件包完整性校验失败');
    expect(registry.has('example.missing')).toBe(false);

    const diagnostics = nextManager.getDiagnostics();
    const item = diagnostics.plugins.find(
      (plugin) => plugin.id === 'example.missing',
    );
    expect(item?.integrity).toBe('missing');
    expect(item?.loadError).toContain('插件包完整性校验失败');

    await fsp.rm(root, { recursive: true, force: true });
  });
});
