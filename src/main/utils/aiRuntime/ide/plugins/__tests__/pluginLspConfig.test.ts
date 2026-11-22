/**
 * @jest-environment node
 */
// info LSP 子系统单元测试：路径穿越防护、.lsp.json/清单声明加载、占位符展开、settings 迁移、四层合并
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  addPluginScopeToLspServers,
  discoverPluginSubdirs,
  loadPluginLspFromDirectory,
  loadScopedServersForPluginDir,
  scopedServersFromSettingsLsp,
  validatePathWithinPlugin,
} from '../loadPluginLspConfig';
import { getAllLspServers } from '../getAllLspServers';
import { writeJsonAtomic } from '../pluginFs';

// info 临时根
let tmpRoot: string;
let pluginDir: string;

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-lsp-'));
  pluginDir = path.join(tmpRoot, 'plugins', 'demo');
  fs.mkdirSync(pluginDir, { recursive: true });
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('validatePathWithinPlugin（路径穿越防护）', () => {
  test('合法相对路径返回绝对路径', () => {
    expect(validatePathWithinPlugin(pluginDir, 'lsp.json')).toBe(path.join(pluginDir, 'lsp.json'));
  });

  test('穿越路径返回 null', () => {
    expect(validatePathWithinPlugin(pluginDir, '../outside.json')).toBeNull();
    expect(validatePathWithinPlugin(pluginDir, 'a/../../outside.json')).toBeNull();
  });
});

describe('.lsp.json 与清单 lspServers 加载', () => {
  test('.lsp.json 根位置加载 + 服务校验', async () => {
    writeJsonAtomic(path.join(pluginDir, '.lsp.json'), {
      pyright: {
        command: 'pyright-langserver',
        args: ['--stdio'],
        extensionToLanguage: { '.py': 'python', 'py': 'python' },
      },
      invalid: { command: '' },
    });
    const servers = await loadPluginLspFromDirectory(pluginDir, 'demo');
    expect(servers.pyright).toBeDefined();
    expect(servers.pyright.extensionToLanguage).toEqual({ '.py': 'python' });
    expect(servers.invalid).toBeUndefined();
  });

  test('清单内联 lspServers 对象声明', async () => {
    writeJsonAtomic(path.join(pluginDir, 'plugin.json'), {
      name: 'demo',
      lspServers: { golop: { command: 'gopls', extensionToLanguage: { '.go': 'go' } } },
    });
    const servers = await loadPluginLspFromDirectory(pluginDir, 'demo');
    expect(servers.golop?.command).toBe('gopls');
  });

  test('rootMarkers 接受非空字符串并过滤空值', async () => {
    writeJsonAtomic(path.join(pluginDir, '.lsp.json'), {
      'xyz-ls': {
        command: 'xyz-ls',
        extensionToLanguage: { '.xyz': 'xyz' },
        rootMarkers: ['xyz.project', '  ', 42],
      },
    });
    const servers = await loadPluginLspFromDirectory(pluginDir, 'demo');
    expect(servers['xyz-ls']?.rootMarkers).toEqual(['xyz.project']);
  });

  test('清单字符串 lspServers 声明（穿越路径被拒绝）', async () => {
    writeJsonAtomic(path.join(pluginDir, 'plugin.json'), {
      name: 'demo',
      lspServers: '../evil/.lsp.json',
    });
    const servers = await loadPluginLspFromDirectory(pluginDir, 'demo');
    expect(Object.keys(servers)).toHaveLength(0);
  });
});

describe('loadScopedServersForPluginDir（占位符展开 + 停用过滤）', () => {
  test('${YUNA_PLUGIN_ROOT} 与 ${CLAUDE_PLUGIN_ROOT} 双品牌占位符展开', async () => {
    writeJsonAtomic(path.join(pluginDir, 'plugin.json'), {
      name: 'demo',
      lspServers: {
        ts: {
          command: '${YUNA_PLUGIN_ROOT}/bin/start.sh',
          args: ['--root=${CLAUDE_PLUGIN_ROOT}'],
          extensionToLanguage: { '.ts': 'typescript' },
          env: { PLUGIN_DIR: '${YUNA_PLUGIN_ROOT}' },
        },
      },
    });
    const scoped = await loadScopedServersForPluginDir(pluginDir);
    const server = scoped['plugin:demo:ts'];
    expect(server).toBeDefined();
    // info 清单内正斜杠保留原样展开（不做规范化）
    expect(path.normalize(server.command)).toBe(path.normalize(path.resolve(pluginDir, 'bin', 'start.sh')));
    expect(path.normalize(server.args?.[0] ?? '')).toBe(path.normalize(`--root=${path.resolve(pluginDir)}`));
    expect(path.normalize(server.env?.PLUGIN_DIR ?? '')).toBe(path.normalize(path.resolve(pluginDir)));
    expect(server.scope).toBe('dynamic');
    expect(server.source).toBe('demo');
  });

  test('meta.disabled 插件不产生 LSP 配置', async () => {
    writeJsonAtomic(path.join(pluginDir, '.lsp.json'), { x: { command: 'x', extensionToLanguage: { '.x': 'x' } } });
    writeJsonAtomic(path.join(pluginDir, '.yuna-plugin.json'), { disabled: true });
    const scoped = await loadScopedServersForPluginDir(pluginDir);
    expect(scoped).toEqual({});
  });

  test('addPluginScopeToLspServers 与 discoverPluginSubdirs', async () => {
    const scoped = addPluginScopeToLspServers({ a: { command: 'a', extensionToLanguage: { '.a': 'a' } } }, 'demo');
    expect(scoped['plugin:demo:a']).toBeDefined();
    // info 仅 .lsp.json 的目录也会被发现
    writeJsonAtomic(path.join(pluginDir, '.lsp.json'), {});
    const dirs = await discoverPluginSubdirs(path.join(tmpRoot, 'plugins'));
    expect(dirs).toContain(pluginDir);
  });
});

describe('scopedServersFromSettingsLsp（settings 迁移兼容）', () => {
  test('extensions 推断语言映射', () => {
    const scoped = scopedServersFromSettingsLsp([
      { id: 'tsls', command: 'node', args: ['cli.mjs'], extensions: ['ts', '.js'] },
    ]);
    const server = scoped['plugin:settings:tsls'];
    expect(server).toBeDefined();
    expect(server.extensionToLanguage).toEqual({ '.ts': 'typescript', '.js': 'javascript' });
    expect(server.scope).toBe('settings');
  });

  test('空输入返回空表', () => {
    expect(scopedServersFromSettingsLsp(undefined)).toEqual({});
  });
});

describe('getAllLspServers 四层合并（builtin → 用户插件 → settings → 工作区插件）', () => {
  test('builtin TSLS 探测 + 用户/工作区插件覆盖（后者覆盖前者）', async () => {
    // info 构造 builtin 探测命中（appPath 下含 typescript-language-server）
    const appPath = path.join(tmpRoot, 'app');
    fs.mkdirSync(path.join(appPath, 'node_modules', 'typescript-language-server', 'lib'), { recursive: true });
    fs.writeFileSync(path.join(appPath, 'node_modules', 'typescript-language-server', 'lib', 'cli.mjs'), 'export {}', 'utf8');

    // info 用户插件目录声明 lsp（command 为 usr）
    writeJsonAtomic(path.join(pluginDir, '.lsp.json'), {
      shared: { command: 'usr-cmd', extensionToLanguage: { '.ts': 'typescript' } },
    });
    // info 工作区插件目录与用户层同名插件（同名清单名 → 同一 scoped 键，验证后者覆盖前者）
    const wsPlugin = path.join(tmpRoot, 'ws', '.yuna', 'plugins', 'demo');
    fs.mkdirSync(wsPlugin, { recursive: true });
    writeJsonAtomic(path.join(wsPlugin, 'plugin.json'), { name: 'demo' });
    writeJsonAtomic(path.join(wsPlugin, '.lsp.json'), {
      shared: { command: 'ws-cmd', extensionToLanguage: { '.ts': 'typescript' } },
    });

    const merged = await getAllLspServers({
      workspaceRoot: path.join(tmpRoot, 'ws'),
      appPath,
      userPluginsRoot: path.join(tmpRoot, 'plugins'),
    });

    // info builtin 命中
    expect(merged['plugin:yuna-builtin:typescript']).toMatchObject({ scope: 'builtin', source: 'yuna-builtin' });
    // info 工作区插件覆盖用户插件同名 server
    expect(merged['plugin:demo:shared']).toMatchObject({ command: 'ws-cmd', scope: 'dynamic' });
  });

  test('无 builtin 探测命中时 builtin 层为空', async () => {
    const merged = await getAllLspServers({
      workspaceRoot: '',
      appPath: path.join(tmpRoot, 'no-app'),
      userPluginsRoot: path.join(tmpRoot, 'no-plugins'),
    });
    expect(merged['plugin:yuna-builtin:typescript']).toBeUndefined();
  });
});
