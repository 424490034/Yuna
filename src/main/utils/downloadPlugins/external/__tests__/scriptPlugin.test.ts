import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDownloadPluginRegistry } from '../../registry';
import { createMemoryDownloadPluginStore } from '../../__tests__/helpers/memoryStore';
import type {
  BeforeCreatePluginRequest,
  DownloadPluginApi,
  DownloadPluginManifest,
  TerminalHookContext,
} from '../../types';
import type { PluginSandbox, SandboxHookRequest } from '../../sandbox/sandboxTypes';
import { createScriptPluginDefinition } from '../scriptPlugin';

/** 创建清单 */
const createManifest = (): DownloadPluginManifest => ({
  id: 'example.script',
  name: '脚本插件',
  version: '1.0.0',
  description: '',
  author: 'test',
  builtin: false,
  enabled: true,
  hooks: ['beforeCreate', 'beforeFinalize', 'afterComplete'],
  permissions: ['log'],
  config: [],
  main: 'main.js',
  commands: [{ id: 'refresh', title: '刷新' }],
});

/** 创建插件接口 */
const createApi = (): DownloadPluginApi => ({
  pluginId: 'example.script',
  config: {},
  capabilities: {},
});

/** 创建终止态上下文 */
const createTerminalContext = (): TerminalHookContext => ({
  task: {
    gid: 'g1',
    name: 'file',
    status: 'complete',
    dir: 'C:/downloads',
    filePath: 'C:/downloads/file.bin',
    infoHash: '',
    totalLength: 1,
    completedLength: 1,
    errorCode: '',
    errorMessage: '',
    createdAt: 0,
  },
  filePath: 'C:/downloads/file.bin',
});

describe('script plugin definition', () => {
  it('按钩子调用沙箱并归一化结果', async () => {
    const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-script-'));
    await fsp.writeFile(path.join(root, 'main.js'), '/* fake */', 'utf8');
    const registry = createDownloadPluginRegistry({
      store: createMemoryDownloadPluginStore(),
      definitions: [],
    });
    const calls: SandboxHookRequest[] = [];
    const sandbox: PluginSandbox = {
      async runHook(request) {
        calls.push(request);
        if (request.hook === 'beforeCreate') {
          return { uris: ['https://mirror.example.com/file.bin'] };
        }
        if (request.hook === 'beforeFinalize') {
          return { filePath: 'C:/downloads/done.bin' };
        }
        return null;
      },
      async runCommand() {
        return { refreshed: true };
      },
    };
    const definition = createScriptPluginDefinition({
      manifest: createManifest(),
      packageDir: root,
      registry,
      sandbox,
      notify: jest.fn(),
    });
    registry.register(definition);

    const request: BeforeCreatePluginRequest = {
      taskType: 'uri',
      uris: ['https://example.com/file.bin'],
      saveDir: 'C:/downloads',
    };
    const createEffects = await definition.beforeCreate?.(request, createApi());
    expect(createEffects).toEqual({
      uris: ['https://mirror.example.com/file.bin'],
    });
    const finalizeEffects = await definition.beforeFinalize?.(
      createTerminalContext(),
      createApi(),
    );
    expect(finalizeEffects).toEqual({ filePath: 'C:/downloads/done.bin' });
    await definition.afterComplete?.(createTerminalContext(), createApi());
    expect(calls.map((call) => call.hook)).toEqual([
      'beforeCreate',
      'beforeFinalize',
      'afterComplete',
    ]);
    const commandResult = await definition.commands?.refresh?.({}, createApi());
    expect(commandResult).toEqual({ refreshed: true });
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('拒绝完成前钩子的非法字段与路径', async () => {
    const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-script-'));
    await fsp.writeFile(path.join(root, 'main.js'), '/* fake */', 'utf8');
    const registry = createDownloadPluginRegistry({
      store: createMemoryDownloadPluginStore(),
      definitions: [],
    });
    const sandbox = (result: unknown): PluginSandbox => ({
      async runHook() {
        return result;
      },
      async runCommand() {
        return result;
      },
    });
    const definition = createScriptPluginDefinition({
      manifest: createManifest(),
      packageDir: root,
      registry,
      sandbox: sandbox({ unknown: true }),
      notify: jest.fn(),
    });
    registry.register(definition);
    await expect(
      definition.beforeFinalize?.(createTerminalContext(), createApi()),
    ).rejects.toThrow('不允许的字段');
    const invalid = createScriptPluginDefinition({
      manifest: createManifest(),
      packageDir: root,
      registry,
      sandbox: sandbox({ filePath: 'bad\u0000path' }),
      notify: jest.fn(),
    });
    await expect(
      invalid.beforeFinalize?.(createTerminalContext(), createApi()),
    ).rejects.toThrow('文件路径不合法');
    await fsp.rm(root, { recursive: true, force: true });
  });
});
