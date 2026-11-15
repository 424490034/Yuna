/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  createPluginFsStorage,
  createPluginSecretStore,
} from '../dataPaths';
import { createScriptPluginDefinition } from '../external/scriptPlugin';
import { createDownloadPluginRegistry } from '../registry';
import type { PluginSandbox, SandboxHostCall } from '../sandbox/sandboxTypes';
import type { DownloadPluginManifest } from '../types';
import { createMemoryDownloadPluginStore } from './helpers/memoryStore';

/** 创建临时目录 */
const createTempDir = (): Promise<string> =>
  fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-script-storage-'));

/** 创建清单 */
const createManifest = (
  permissions: DownloadPluginManifest['permissions'],
): DownloadPluginManifest => ({
  id: 'example.script-storage',
  name: '脚本存储示例',
  version: '1.0.0',
  description: '',
  author: 'test',
  builtin: false,
  enabled: true,
  hooks: ['beforeCreate'],
  permissions,
  config: [],
  main: 'main.js',
});

/** 创建执行宿主调用的沙箱 */
const createSandbox = (
  operations: Array<{ operation: string; payload: string }>,
): PluginSandbox => {
  const run = async (host: SandboxHostCall): Promise<unknown> => {
    for (const item of operations) {
      await host(item.operation, item.payload);
    }
    return null;
  };
  return {
    runHook: (_request, host) => run(host),
    runCommand: (_request, host) => run(host),
  };
};

describe('脚本插件存储接线', () => {
  it('按插件根目录读写文件与密钥', async () => {
    const root = await createTempDir();
    try {
      await fsp.writeFile(path.join(root, 'main.js'), '// plugin', 'utf8');
      const registry = createDownloadPluginRegistry({
        store: createMemoryDownloadPluginStore(),
        definitions: [],
      });
      const definition = createScriptPluginDefinition({
        manifest: createManifest(['fs.storage.write', 'secret.write']),
        packageDir: root,
        baseDir: root,
        registry,
        sandbox: createSandbox([
          {
            operation: 'fsStorage.write',
            payload: JSON.stringify({ path: 'cache/a.txt', data: 'hello' }),
          },
          {
            operation: 'secret.set',
            payload: JSON.stringify({ key: 'token', value: 'secret-value' }),
          },
        ]),
      });
      registry.register(definition);

      await definition.beforeCreate?.(
        { taskType: 'uri', uris: ['https://example.com/a'], saveDir: '/tmp' },
        { pluginId: 'example.script-storage', config: {}, capabilities: {} },
      );

      const fsStorage = createPluginFsStorage(root, 'example.script-storage');
      await expect(fsStorage.read('cache/a.txt')).resolves.toBe('hello');
      const secretStore = createPluginSecretStore(
        root,
        'example.script-storage',
      );
      await expect(secretStore.get('token')).resolves.toBe('secret-value');
      const secretFile = await fsp.readFile(
        path.join(
          root,
          'data',
          'example.script-storage',
          'secrets',
          'secrets.json',
        ),
        'utf8',
      );
      expect(secretFile).not.toContain('secret-value');
    } finally {
      await fsp.rm(root, { recursive: true, force: true });
    }
  });

  it('未授权时拒绝文件与密钥操作', async () => {
    const root = await createTempDir();
    try {
      await fsp.writeFile(path.join(root, 'main.js'), '// plugin', 'utf8');
      const registry = createDownloadPluginRegistry({
        store: createMemoryDownloadPluginStore(),
        definitions: [],
      });
      const definition = createScriptPluginDefinition({
        manifest: createManifest(['log']),
        packageDir: root,
        baseDir: root,
        registry,
        sandbox: createSandbox([
          {
            operation: 'fsStorage.write',
            payload: JSON.stringify({ path: 'a.txt', data: 'x' }),
          },
        ]),
      });
      registry.register(definition);

      await expect(
        definition.beforeCreate?.(
          { taskType: 'uri', uris: ['https://example.com/a'], saveDir: '/tmp' },
          { pluginId: 'example.script-storage', config: {}, capabilities: {} },
        ),
      ).rejects.toThrow('未声明该能力');
    } finally {
      await fsp.rm(root, { recursive: true, force: true });
    }
  });
});
