import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDownloadPluginRegistry } from '../../registry';
import { createMemoryDownloadPluginStore } from '../../__tests__/helpers/memoryStore';
import type {
  BeforeCreatePluginRequest,
  DownloadPluginManifest,
} from '../../types';
import type { PluginSandbox } from '../../sandbox/sandboxTypes';
import { buildExternalPluginDefinition } from '../definition';

/** 创建混合插件清单 */
const createManifest = (): DownloadPluginManifest => ({
  id: 'example.mixed',
  name: '混合插件',
  version: '1.0.0',
  description: '',
  author: 'test',
  builtin: false,
  enabled: true,
  hooks: ['beforeCreate'],
  permissions: ['log'],
  config: [],
  main: 'main.js',
  rules: [
    {
      id: 'mirror',
      type: 'urlRewrite',
      match: { type: 'host', value: 'example.com' },
      replacement: 'https://mirror.example.net',
    },
  ],
});

describe('external plugin definition', () => {
  it('声明式规则与脚本在创建前钩子中共存', async () => {
    const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-mixed-'));
    await fsp.writeFile(path.join(root, 'main.js'), '/* fake */', 'utf8');
    const registry = createDownloadPluginRegistry({
      store: createMemoryDownloadPluginStore(),
      definitions: [],
    });
    let scriptCalls = 0;
    const sandbox: PluginSandbox = {
      async runHook() {
        scriptCalls += 1;
        return null;
      },
      async runCommand() {
        return null;
      },
    };
    const definition = buildExternalPluginDefinition(createManifest(), {
      registry,
      packageDir: root,
      sandbox,
      notify: jest.fn(),
    });
    registry.register(definition);

    const request: BeforeCreatePluginRequest = {
      taskType: 'uri',
      uris: ['https://example.com/file.bin'],
      saveDir: 'C:/downloads',
    };
    const effects = await definition.beforeCreate?.(request, {
      pluginId: 'example.mixed',
      config: {},
      capabilities: {},
    });

    expect(effects?.uris).toEqual([
      'https://mirror.example.net/file.bin',
    ]);
    expect(scriptCalls).toBe(1);
    await fsp.rm(root, { recursive: true, force: true });
  });
});
