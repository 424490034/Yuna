import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** 脚手架模板 */
export type ScaffoldTemplate = 'minimal' | 'declarative' | 'command';

/** 脚手架选项 */
export interface InitOptions {
  /** 目标目录 */
  directory: string;
  /** 插件标识 */
  id?: string;
  /** 模板 */
  template?: ScaffoldTemplate;
}

/** 规范化插件标识 */
const normalizeId = (value: string): string => {
  const id = value
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(id)) {
    throw new Error('插件标识必须为 3-64 位小写字母、数字、点、下划线或连字符');
  }
  return id;
};

/**
 * 生成插件脚手架
 * @param options 脚手架选项
 * @returns 插件标识
 */
export const initPlugin = (options: InitOptions): string => {
  const directory = path.resolve(options.directory);
  const template = options.template ?? 'minimal';
  const id = normalizeId(options.id ?? path.basename(directory));
  const manifest = {
    apiVersion: 2,
    id,
    name: id,
    version: '0.1.0',
    description: `${id} Yuna 下载插件`,
    enabled: true,
    hooks: ['beforeCreate'],
    permissions: ['log'],
    engines: { yuna: '>=0.0.3' },
    ...(template === 'declarative'
      ? {
          rules: [
            {
              id: 'demo-filename',
              type: 'filenameTemplate',
              template: '{name}{ext}',
              match: { type: 'host', value: 'example.com' },
            },
          ],
        }
      : { main: 'main.js' }),
    ...(template === 'command'
      ? {
          commands: [
            {
              id: 'hello',
              title: 'Hello',
              public: false,
            },
          ],
        }
      : {}),
  };
  const main =
    template === 'declarative'
      ? ''
      : template === 'command'
        ? `globalThis.yuna.commands.register('hello', function (payload) {\n  globalThis.yuna.log.info('hello from ${id}');\n  return { ok: true, payload: payload };\n});\n\nglobalThis.yuna.registerHook('beforeCreate', function (request) {\n  return request;\n});\n`
        : `globalThis.yuna.registerHook('beforeCreate', function (request) {\n  globalThis.yuna.log.info('beforeCreate from ${id}');\n  return request;\n});\n`;
  const packageJson = {
    name: id,
    version: '0.1.0',
    private: true,
    scripts: {
      validate: 'yuna-plugin validate .',
      package: 'yuna-plugin package .',
      sign: 'yuna-plugin sign . --key private-key.pem --key-id local-dev',
    },
  };
  mkdirSync(directory, { recursive: true });
  writeFileSync(
    path.join(directory, 'plugin.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8',
  );
  if (main) {
    writeFileSync(path.join(directory, 'main.js'), main, 'utf8');
  }
  writeFileSync(
    path.join(directory, 'package.json'),
    `${JSON.stringify(packageJson, null, 2)}\n`,
    'utf8',
  );
  writeFileSync(
    path.join(directory, '.gitignore'),
    ['private-key.pem', 'trusted-keys.json', '*.yunaext', '*.zip', ''].join(
      '\n',
    ),
    'utf8',
  );
  writeFileSync(
    path.join(directory, 'README.md'),
    [
      `# ${id}`,
      '',
      'Yuna 下载插件脚手架。',
      '',
      '```bash',
      'yuna-plugin validate .',
      'yuna-plugin package .',
      '```',
      '',
      '签名前先生成开发密钥：',
      '',
      '```bash',
      'yuna-plugin keygen --out . --key-id local-dev',
      'yuna-plugin sign . --key private-key.pem --key-id local-dev',
      '```',
      '',
      '`main.js` 必须是单文件脚本，不能使用 `require`/`import`/`eval`。',
      '',
    ].join('\n'),
    'utf8',
  );
  return id;
};
