/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDownloadPluginRuntime } from '../runtime';
import { createDownloadPluginRegistry } from '../registry';
import type {
  BeforeCreatePluginRequest,
  DownloadPluginApi,
  DownloadPluginDefinition,
} from '../types';
import { createMemoryDownloadPluginStore } from './helpers/memoryStore';

/** 创建临时目录 */
const createTempDir = (): Promise<string> =>
  fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-runtime-storage-'));

describe('内置插件存储能力接线', () => {
  it('任务钩子可按插件根目录使用文件与密钥存储', async () => {
    const root = await createTempDir();
    try {
      const definition: DownloadPluginDefinition = {
        manifest: {
          id: 'builtin.storage-test',
          name: '存储测试',
          version: '1.0.0',
          description: '',
          author: 'test',
          builtin: true,
          enabled: true,
          hooks: ['beforeCreate'],
          permissions: ['fs.storage.write', 'secret.write'],
          config: [],
        },
        beforeCreate: async (
          _request: BeforeCreatePluginRequest,
          api: DownloadPluginApi,
        ) => {
          await api.capabilities.fsStorage?.write('state/a.txt', 'value');
          await api.capabilities.secret?.set('token', 'secret-value');
        },
      };
      const registry = createDownloadPluginRegistry({
        store: createMemoryDownloadPluginStore(),
        definitions: [definition],
      });
      const runtime = createDownloadPluginRuntime({
        registry,
        pluginBaseDir: root,
      });

      const result = await runtime.applyBeforeCreate({
        taskType: 'uri',
        uris: ['https://example.com/a'],
        saveDir: '/tmp',
      });
      expect(result.errors).toEqual([]);
      const fsRoot = path.join(root, 'data', 'builtin.storage-test', 'fs');
      await expect(
        fsp.readFile(path.join(fsRoot, 'state', 'a.txt'), 'utf8'),
      ).resolves.toBe('value');
      const secretFile = await fsp.readFile(
        path.join(
          root,
          'data',
          'builtin.storage-test',
          'secrets',
          'secrets.json',
        ),
        'utf8',
      );
      expect(secretFile).not.toContain('secret-value');
      runtime.dispose();
    } finally {
      await fsp.rm(root, { recursive: true, force: true });
    }
  });
});
