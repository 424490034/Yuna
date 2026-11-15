import { buildDeclarativeDefinition } from '../declarative';
import { parseExternalManifest } from '../manifestValidator';
import type {
  BeforeCreatePluginRequest,
  DownloadPluginApi,
  DownloadPluginManifest,
} from '../../types';

/** 创建请求 */
const createRequest = (
  overrides: Partial<BeforeCreatePluginRequest> = {},
): BeforeCreatePluginRequest => ({
  taskType: 'uri',
  uris: ['https://example.com/files/archive.zip'],
  saveDir: 'C:/downloads',
  ...overrides,
});

/** 创建插件接口 */
const createApi = (manifest: DownloadPluginManifest): DownloadPluginApi => ({
  pluginId: manifest.id,
  config: {},
  capabilities: {
    log: {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    },
  },
});

describe('declarative external plugin rules', () => {
  it('按域名重写 URL 并生成文件名', () => {
    const manifest = parseExternalManifest({
      apiVersion: 2,
      id: 'example.rules',
      name: '规则',
      version: '1.0.0',
      hooks: ['beforeCreate'],
      permissions: ['log'],
      config: [],
      rules: [
        {
          id: 'mirror',
          type: 'urlRewrite',
          match: { type: 'host', value: 'example.com' },
          replacement: 'https://mirror.example.net',
        },
        {
          id: 'name',
          type: 'filenameTemplate',
          match: { type: 'host', value: 'mirror.example.net' },
          template: '{host}-{name}.{ext}',
        },
      ],
    });
    const definition = buildDeclarativeDefinition(manifest);
    const effects = definition.beforeCreate?.(
      createRequest(),
      createApi(manifest),
    ) as { uris?: string[]; outs?: string[] } | undefined;

    expect(effects?.uris).toEqual([
      'https://mirror.example.net/files/archive.zip',
    ]);
    expect(effects?.outs).toEqual([
      'mirror.example.net-archive.zip',
    ]);
  });

  it('支持正则捕获替换并跳过非 HTTP 链接', () => {
    const manifest = parseExternalManifest({
      apiVersion: 2,
      id: 'example.regex',
      name: '正则规则',
      version: '1.0.0',
      hooks: ['beforeCreate'],
      permissions: [],
      config: [],
      rules: [
        {
          id: 'cdn',
          type: 'urlRewrite',
          match: {
            type: 'regex',
            value: '^https://cdn\\.example\\.com/(.+)$',
          },
          replacement: 'https://mirror.example.net/$1',
        },
      ],
    });
    const definition = buildDeclarativeDefinition(manifest);
    const effects = definition.beforeCreate?.(
      createRequest({
        uris: [
          'https://cdn.example.com/a.zip',
          'magnet:?xt=urn:btih:abcdef',
        ],
      }),
      createApi(manifest),
    ) as { uris?: string[] } | undefined;

    expect(effects?.uris).toEqual([
      'https://mirror.example.net/a.zip',
      'magnet:?xt=urn:btih:abcdef',
    ]);
  });

  it('规则未命中时返回空效果', () => {
    const manifest = parseExternalManifest({
      apiVersion: 2,
      id: 'example.nomatch',
      name: '未命中',
      version: '1.0.0',
      hooks: ['beforeCreate'],
      permissions: [],
      config: [],
      rules: [
        {
          id: 'mirror',
          type: 'urlRewrite',
          match: { type: 'prefix', value: 'https://other.example/' },
          replacement: 'https://mirror.example.net/',
        },
      ],
    });
    const definition = buildDeclarativeDefinition(manifest);
    const effects = definition.beforeCreate?.(
      createRequest(),
      createApi(manifest),
    );
    expect(effects).toBeUndefined();
  });
});
