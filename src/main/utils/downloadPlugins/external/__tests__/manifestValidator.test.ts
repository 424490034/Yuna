import {
  assertSafeRegex,
  parseExternalManifest,
  PLUGIN_ENGINE_UNSUPPORTED,
  PluginEngineUnsupportedError,
} from '../manifestValidator';

/** 创建合法清单 */
const createManifest = (
  overrides: Record<string, unknown> = {},
): Record<string, unknown> => ({
  apiVersion: 2,
  id: 'example.mirror',
  name: '镜像规则',
  version: '1.0.0',
  description: 'demo',
  author: 'tester',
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
  ],
  ...overrides,
});

describe('external plugin manifest validator', () => {
  it('解析合法声明式清单', () => {
    const manifest = parseExternalManifest(createManifest());
    expect(manifest.id).toBe('example.mirror');
    expect(manifest.builtin).toBe(false);
    expect(manifest.rules).toHaveLength(1);
  });

  it('拒绝未知字段与错误版本', () => {
    expect(() =>
      parseExternalManifest(createManifest({ unknown: true })),
    ).toThrow('未知字段');
    expect(() =>
      parseExternalManifest(createManifest({ apiVersion: 1 })),
    ).toThrow('apiVersion');
    expect(() =>
      parseExternalManifest(createManifest({ version: 'latest' })),
    ).toThrow('版本');
  });

  it('拒绝内置标识与内置声明', () => {
    expect(() =>
      parseExternalManifest(createManifest({ id: 'builtin.evil' })),
    ).toThrow('内置前缀');
    expect(() =>
      parseExternalManifest(createManifest({ builtin: true })),
    ).toThrow('builtin');
  });

  it('拒绝危险正则与非法模板变量', () => {
    expect(() => assertSafeRegex('(a+)+$')).toThrow('嵌套量词');
    expect(() => assertSafeRegex('(.*)*')).toThrow('嵌套量词');
    expect(() => assertSafeRegex('(?<=a)b')).toThrow('后向断言');
    expect(() =>
      parseExternalManifest(
        createManifest({
          rules: [
            {
              id: 'bad-template',
              type: 'filenameTemplate',
              template: '{unknown}',
            },
          ],
        }),
      ),
    ).toThrow('模板变量');
  });

  it('解析脚本插件清单并允许扩展钩子与能力', () => {
    const manifest = parseExternalManifest(
      createManifest({
        hooks: ['beforeFinalize', 'afterComplete', 'onError'],
        permissions: [
          'log',
          'storage',
          'metadata',
          'notify',
          'http',
          'crypto',
          'fs.storage.read',
          'fs.storage.write',
          'secret.read',
          'secret.write',
        ],
        main: 'main.js',
        rules: undefined,
      }),
    );
    expect(manifest.main).toBe('main.js');
    expect(manifest.rules).toEqual([]);
    expect(manifest.hooks).toEqual(['beforeFinalize', 'afterComplete', 'onError']);
    expect(manifest.permissions).toContain('fs.storage.read');
    expect(manifest.permissions).toContain('secret.write');
  });

  it('拒绝未拆分的存储权限名', () => {
    expect(() =>
      parseExternalManifest(
        createManifest({
          main: 'main.js',
          rules: undefined,
          permissions: ['fs.storage'],
        }),
      ),
    ).toThrow('能力不受支持');
  });

  it('解析插件命令并拒绝重复标识', () => {
    const manifest = parseExternalManifest(
      createManifest({
        main: 'main.js',
        rules: undefined,
        commands: [
          { id: 'refresh', title: '刷新', description: '重新加载规则' },
        ],
      }),
    );
    expect(manifest.commands).toEqual([
      { id: 'refresh', title: '刷新', description: '重新加载规则' },
    ]);
    expect(() =>
      parseExternalManifest(
        createManifest({
          main: 'main.js',
          rules: undefined,
          commands: [
            { id: 'refresh', title: '刷新' },
            { id: 'refresh', title: '重复' },
          ],
        }),
      ),
    ).toThrow('命令标识重复');
  });

  it('解析任务操作并校验命令引用与状态', () => {
    const manifest = parseExternalManifest(
      createManifest({
        commands: [{ id: 'inspect', title: '检查任务' }],
        operations: [
          {
            id: 'inspect-task',
            title: '检查任务',
            command: 'inspect',
            statuses: ['active', 'complete'],
            params: {
              type: 'object',
              properties: {
                note: { type: 'string', maxLength: 120 },
                retries: { type: 'integer', minimum: 0, maximum: 5 },
                dryRun: { type: 'boolean' },
              },
              required: ['note'],
              additionalProperties: false,
            },
          },
        ],
      }),
    );
    expect(manifest.operations?.[0].command).toBe('inspect');
    expect(manifest.operations?.[0].statuses).toEqual(['active', 'complete']);
    expect(manifest.operations?.[0].params?.required).toEqual(['note']);
    expect(() =>
      parseExternalManifest(
        createManifest({
          commands: [{ id: 'inspect', title: '检查任务' }],
          operations: [
            { id: 'inspect-task', title: '检查任务', command: 'missing' },
          ],
        }),
      ),
    ).toThrow('命令不存在');
    expect(() =>
      parseExternalManifest(
        createManifest({
          commands: [{ id: 'inspect', title: '检查任务' }],
          operations: [
            { id: 'inspect-task', title: '检查任务', command: 'inspect' },
            { id: 'inspect-task', title: '重复', command: 'inspect' },
          ],
        }),
      ),
    ).toThrow('操作标识重复');
    expect(() =>
      parseExternalManifest(
        createManifest({
          commands: [{ id: 'inspect', title: '检查任务' }],
          operations: [
            {
              id: 'inspect-task',
              title: '检查任务',
              command: 'inspect',
              statuses: ['unknown'],
            },
          ],
        }),
      ),
    ).toThrow('任务状态');
  });

  it('拒绝非法任务操作参数 schema', () => {
    expect(() =>
      parseExternalManifest(
        createManifest({
          commands: [{ id: 'inspect', title: '检查任务' }],
          operations: [
            {
              id: 'inspect-task',
              title: '检查任务',
              command: 'inspect',
              params: { type: 'object', properties: {} },
            },
          ],
        }),
      ),
    ).toThrow('至少包含一个字段');
    expect(() =>
      parseExternalManifest(
        createManifest({
          commands: [{ id: 'inspect', title: '检查任务' }],
          operations: [
            {
              id: 'inspect-task',
              title: '检查任务',
              command: 'inspect',
              params: {
                type: 'object',
                properties: { nested: { type: 'object' } },
              },
            },
          ],
        }),
      ),
    ).toThrow('type 不受支持');
  });

  it('拒绝非法脚本入口', () => {
    expect(() =>
      parseExternalManifest(createManifest({ main: '../evil.js' })),
    ).toThrow('路径穿越');
    expect(() =>
      parseExternalManifest(createManifest({ main: 'main.mjs' })),
    ).toThrow('.js');
    expect(() =>
      parseExternalManifest(createManifest({ main: '/abs/main.js' })),
    ).toThrow('绝对路径');
  });

  it('拒绝超出规则数量上限', () => {
    const rules = Array.from({ length: 33 }, (_item, index) => ({
      id: `rule-${index}`,
      type: 'filenameTemplate',
      template: '{name}',
    }));
    expect(() => parseExternalManifest(createManifest({ rules }))).toThrow(
      '规则数量',
    );
  });

  it('解析引擎约束与网络作用域', () => {
    const manifest = parseExternalManifest(
      createManifest({
        engines: { yuna: '>=0.0.0 <99.0.0' },
        hostPermissions: ['https://example.com/api/*', '<all_urls>'],
      }),
    );
    expect(manifest.engines).toEqual({ yuna: '>=0.0.0 <99.0.0' });
    expect(manifest.hostPermissions).toEqual([
      'https://example.com/api/*',
      '<all_urls>',
    ]);
  });

  it('拒绝非法引擎约束与网络作用域', () => {
    expect(() =>
      parseExternalManifest(
        createManifest({ engines: { yuna: 'latest' } }),
      ),
    ).toThrow('semver');
    expect(() =>
      parseExternalManifest(
        createManifest({ hostPermissions: ['example.com/*'] }),
      ),
    ).toThrow('网络作用域');
    expect(() =>
      parseExternalManifest(
        createManifest({ hostPermissions: 'https://example.com/*' }),
      ),
    ).toThrow('必须为数组');
  });

  it('拒绝非 Yuna 引擎并返回专用错误码', () => {
    expect(() =>
      parseExternalManifest(
        createManifest({ engines: { host: '>=18' } }),
      ),
    ).toThrow('仅支持 Yuna 自有生态');
    expect(() =>
      parseExternalManifest(
        createManifest({ engines: { yuna: '>=18', host: '>=18' } }),
      ),
    ).toThrow('仅支持 Yuna 自有生态');
    expect(() =>
      parseExternalManifest(createManifest({ engines: {} })),
    ).toThrow('必须声明 yuna');

    try {
      parseExternalManifest(
        createManifest({ engines: { host: '>=18' } }),
      );
    } catch (error) {
      expect(error).toBeInstanceOf(PluginEngineUnsupportedError);
      expect((error as PluginEngineUnsupportedError).code).toBe(
        PLUGIN_ENGINE_UNSUPPORTED,
      );
    }
  });
});
