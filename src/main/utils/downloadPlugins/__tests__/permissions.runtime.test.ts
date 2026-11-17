/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createSandboxHostCall } from '../sandbox/hostBridge';
import { createScriptPluginDefinition } from '../external/scriptPlugin';
import { createDownloadPluginRegistry } from '../registry';
import { createMemoryDownloadPluginStore } from './helpers/memoryStore';
import type { DownloadPluginCapabilityName, DownloadPluginManifest } from '../types';
import type { PluginSandbox, SandboxHookRequest } from '../sandbox/sandboxTypes';

/** 创建清单 */
const createManifest = (): DownloadPluginManifest => ({
  id: 'example.runtime',
  name: '运行时授权示例',
  version: '1.0.0',
  description: '',
  author: 'test',
  builtin: false,
  enabled: true,
  hooks: ['beforeCreate'],
  permissions: ['log'],
  optionalPermissions: ['notify'],
  config: [],
  main: 'main.js',
});

describe('运行时权限授权', () => {
  it('每次执行都重新解析生效权限', async () => {
    const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-perm-run-'));
    await fsp.writeFile(path.join(root, 'main.js'), '// fake', 'utf8');
    const registry = createDownloadPluginRegistry({
      store: createMemoryDownloadPluginStore(),
      definitions: [],
    });
    const calls: SandboxHookRequest[] = [];
    const sandbox: PluginSandbox = {
      async runHook(request) {
        calls.push(request);
        return null;
      },
      async runCommand() {
        return null;
      },
    };
    let granted: DownloadPluginCapabilityName[] = ['log'];
    const definition = createScriptPluginDefinition({
      manifest: createManifest(),
      packageDir: root,
      registry,
      sandbox,
      resolvePermissions: () => granted,
    });
    registry.register(definition);

    await definition.beforeCreate?.(
      { taskType: 'uri', uris: ['https://example.com/a'], saveDir: '/tmp' },
      { pluginId: 'example.runtime', config: {}, capabilities: {} },
    );
    granted = ['log', 'notify'];
    await definition.beforeCreate?.(
      { taskType: 'uri', uris: ['https://example.com/a'], saveDir: '/tmp' },
      { pluginId: 'example.runtime', config: {}, capabilities: {} },
    );

    expect(calls[0].permissions).toEqual(['log']);
    expect(calls[1].permissions).toEqual(['log', 'notify']);
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('未授权的宿主能力调用被阻止', async () => {
    const hostCall = createSandboxHostCall({
      pluginId: 'example.runtime',
      permissions: new Set<DownloadPluginCapabilityName>(),
      writableMetadata: false,
      dependencies: {
        appendLog: jest.fn(),
        getConfig: () => ({}),
        getStorage: () => ({}),
        setStorageItem: jest.fn(),
        deleteStorageItem: jest.fn(),
        getMetadata: () => ({}),
        setMetadataItem: jest.fn(),
        deleteMetadataItem: jest.fn(),
        notify: jest.fn(),
        appInfo: {
          name: 'Yuna',
          version: '0.0.0',
          platform: 'test',
          locale: 'zh-CN',
        },
        translate: (key) => key,
        http: jest.fn(),
      },
    });

    await expect(
      hostCall(
        'notify',
        JSON.stringify({ title: '标题', body: '内容' }),
      ),
    ).rejects.toThrow('未声明该能力');
  });
});
