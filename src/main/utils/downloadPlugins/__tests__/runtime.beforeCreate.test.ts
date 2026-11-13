import { BUILTIN_DOWNLOAD_PLUGINS } from '../builtin';
import { createDownloadPluginRegistry } from '../registry';
import { createDownloadPluginRuntime } from '../runtime';
import type {
  BeforeCreatePluginRequest,
  DownloadPluginDefinition,
  DownloadPluginHookName,
} from '../types';
import { createMemoryDownloadPluginStore } from './helpers/memoryStore';

/**
 * 创建测试插件清单
 * @param id 插件标识
 * @param hooks 钩子
 * @returns 插件清单
 */
const createManifest = (id: string, hooks: DownloadPluginHookName[]) => ({
  id,
  name: id,
  version: '1.0.0',
  description: '',
  author: 'test',
  builtin: true,
  enabled: true,
  hooks,
  permissions: ['log' as const],
  config: [],
});

/** 基础请求 */
const createRequest = (
  overrides: Partial<BeforeCreatePluginRequest> = {},
): BeforeCreatePluginRequest => ({
  taskType: 'uri',
  uris: ['https://example.com/file.bin'],
  saveDir: 'C:/downloads',
  options: { dir: 'C:/downloads' },
  ...overrides,
});

describe('download plugin beforeCreate runtime', () => {
  it('隔离异常与超时并继续执行后续插件', async () => {
    const definitions: DownloadPluginDefinition[] = [
      {
        manifest: createManifest('builtin.explode', ['beforeCreate']),
        beforeCreate: () => {
          throw new Error('boom');
        },
      },
      {
        manifest: createManifest('builtin.rewrite', ['beforeCreate']),
        beforeCreate: () => ({
          uris: ['https://mirror.example.com/file.bin'],
        }),
      },
      {
        manifest: createManifest('builtin.slow', ['beforeCreate']),
        beforeCreate: () => new Promise(() => undefined),
      },
    ];
    const registry = createDownloadPluginRegistry({
      store: createMemoryDownloadPluginStore(),
      definitions,
    });
    const runtime = createDownloadPluginRuntime({ registry, timeoutMs: 20 });

    const result = await runtime.applyBeforeCreate(createRequest());

    expect(result.request.uris).toEqual([
      'https://mirror.example.com/file.bin',
    ]);
    expect(result.appliedPlugins).toContain('builtin.rewrite');
    expect(result.errors.map((item) => item.pluginId)).toEqual([
      'builtin.explode',
      'builtin.slow',
    ]);
    expect(registry.getLogs('builtin.slow')[0].message).toContain('超时');
  });

  it('拒绝越权选项与非法链接并保留原请求', async () => {
    const definitions: DownloadPluginDefinition[] = [
      {
        manifest: createManifest('builtin.evil', ['beforeCreate']),
        beforeCreate: () => ({ options: { 'evil-key': 'x' } }),
      },
      {
        manifest: createManifest('builtin.bad-uri', ['beforeCreate']),
        beforeCreate: () => ({ uris: ['file:///etc/passwd'] }),
      },
    ];
    const registry = createDownloadPluginRegistry({
      store: createMemoryDownloadPluginStore(),
      definitions,
    });
    const runtime = createDownloadPluginRuntime({ registry });
    const request = createRequest();

    const result = await runtime.applyBeforeCreate(request);

    expect(result.request.uris).toEqual(request.uris);
    expect(result.request.options).toEqual(request.options);
    expect(result.errors).toHaveLength(2);
  });

  it('内置 URL 解析插件按域名替换镜像', async () => {
    const registry = createDownloadPluginRegistry({
      store: createMemoryDownloadPluginStore(),
      definitions: BUILTIN_DOWNLOAD_PLUGINS,
    });
    registry.updateConfig('builtin.url-resolver', {
      rules: 'github.com=https://mirror.example.com/github',
    });
    registry.setEnabled('builtin.filename-template', false);
    const runtime = createDownloadPluginRuntime({ registry });

    const result = await runtime.applyBeforeCreate(
      createRequest({
        uris: ['https://github.com/user/repo/file.zip?token=1'],
      }),
    );

    expect(result.request.uris).toEqual([
      'https://mirror.example.com/github/user/repo/file.zip?token=1',
    ]);
    expect(result.appliedPlugins).toContain('builtin.url-resolver');
  });

  it('内置文件名模板按模板生成输出文件名', async () => {
    const registry = createDownloadPluginRegistry({
      store: createMemoryDownloadPluginStore(),
      definitions: BUILTIN_DOWNLOAD_PLUGINS,
    });
    registry.updateConfig('builtin.filename-template', {
      template: '{host}-{name}',
    });
    registry.setEnabled('builtin.url-resolver', false);
    const runtime = createDownloadPluginRuntime({ registry });

    const result = await runtime.applyBeforeCreate(
      createRequest({ uris: ['https://example.com/file.zip'] }),
    );

    expect(result.request.outs).toEqual(['example.com-file.zip']);
  });
});
