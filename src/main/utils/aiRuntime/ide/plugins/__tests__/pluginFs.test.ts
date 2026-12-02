/**
 * @jest-environment node
 */
// info pluginFs 单元测试：清单三形态识别 + 安装元数据 + 市场清单定位 + 元数据合成
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  isRecognizedPluginDirectorySync,
  pluginContentRootFromManifestPath,
  readYunaPluginInstallMetaSync,
  resolveClaudePluginManifestPathSync,
  resolveCodexPluginManifestPathSync,
  resolveMarketplaceManifestPathSync,
  resolvePluginLspConfigPathSync,
  resolvePluginManifestPathSync,
  resolveCordisPackageEntrySync,
  writeJsonAtomic,
  YUNA_PLUGIN_META_FILE,
} from '../pluginFs';
import {
  canSynthesizePluginMetadata,
  ensurePluginMetadataForInstall,
  marketplacePluginInstalls,
  normalizePluginSourceKind,
  pluginViewFromEntry,
} from '../pluginInstall';

// info 临时插件根
let tmpRoot: string;

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-plugin-fs-'));
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

/** 在插件根下创建插件目录并写清单 */
function makePluginDir(name: string, manifestRel: string, manifest: Record<string, unknown>): string {
  const dir = path.join(tmpRoot, name);
  fs.mkdirSync(path.dirname(path.join(dir, manifestRel)), { recursive: true });
  writeJsonAtomic(path.join(dir, manifestRel), manifest);
  return dir;
}

describe('清单多形态识别（三位置双生态 + 自有格式兼容）', () => {
  test('根位置 plugin.json', () => {
    const dir = makePluginDir('p1', 'plugin.json', { name: 'p1' });
    expect(resolvePluginManifestPathSync(dir)).toBe(path.join(dir, 'plugin.json'));
    expect(isRecognizedPluginDirectorySync(dir)).toBe(true);
  });

  test('.claude-plugin/plugin.json', () => {
    const dir = makePluginDir('p2', '.claude-plugin/plugin.json', { name: 'p2' });
    expect(resolveClaudePluginManifestPathSync(dir)).toBe(path.join(dir, '.claude-plugin', 'plugin.json'));
    expect(resolvePluginManifestPathSync(dir)).toBe(path.join(dir, '.claude-plugin', 'plugin.json'));
  });

  test('.codex-plugin/plugin.json', () => {
    const dir = makePluginDir('p3', '.codex-plugin/plugin.json', { name: 'p3' });
    expect(resolveCodexPluginManifestPathSync(dir)).toBe(path.join(dir, '.codex-plugin', 'plugin.json'));
    expect(resolvePluginManifestPathSync(dir)).toBe(path.join(dir, '.codex-plugin', 'plugin.json'));
  });

  test('自有 async.plugin.json 优先兼容识别', () => {
    const dir = path.join(tmpRoot, 'p4');
    fs.mkdirSync(dir, { recursive: true });
    writeJsonAtomic(path.join(dir, 'async.plugin.json'), { name: 'legacy' });
    expect(resolvePluginManifestPathSync(dir)).toBe(path.join(dir, 'async.plugin.json'));
  });

  test('仅 .lsp.json 也算可识别插件目录', () => {
    const dir = path.join(tmpRoot, 'p5');
    fs.mkdirSync(dir, { recursive: true });
    writeJsonAtomic(path.join(dir, '.lsp.json'), {});
    expect(resolvePluginLspConfigPathSync(dir)).toBe(path.join(dir, '.lsp.json'));
    expect(isRecognizedPluginDirectorySync(dir)).toBe(true);
  });

  test('空目录不可识别', () => {
    const dir = path.join(tmpRoot, 'empty');
    fs.mkdirSync(dir, { recursive: true });
    expect(isRecognizedPluginDirectorySync(dir)).toBe(false);
  });

  test('cordis 插件包（声明 cordis 对等依赖 + main）算可识别目录', () => {
    const dir = path.join(tmpRoot, 'p-cordis');
    fs.mkdirSync(dir, { recursive: true });
    writeJsonAtomic(path.join(dir, 'package.json'), {
      name: '@vendor/dsh-tool-demo',
      version: '0.1.0',
      main: 'lib/index.js',
      peerDependencies: { '@deepseek-ai/cordis': '^4.0.2' },
    });
    expect(isRecognizedPluginDirectorySync(dir)).toBe(true);
    expect(resolveCordisPackageEntrySync(dir)).toBe('lib/index.js');
  });

  test('无 cordis 对等依赖的普通包不算插件目录', () => {
    const dir = path.join(tmpRoot, 'p-plain-npm');
    fs.mkdirSync(dir, { recursive: true });
    writeJsonAtomic(path.join(dir, 'package.json'), { name: 'plain', main: 'index.js' });
    expect(isRecognizedPluginDirectorySync(dir)).toBe(false);
    expect(resolveCordisPackageEntrySync(dir)).toBeNull();
  });

  test('dsh.bundle 声明（新版官方清单形态）算可识别目录', () => {
    // info 新版官方 bundle 用 package.json 的 dsh.bundle.patch 声明补丁清单，
    // info 不声明 cordis 对等依赖；这类插件此前会被判为「非插件目录」而无法安装
    const dir = path.join(tmpRoot, 'p-dsh-bundle');
    fs.mkdirSync(dir, { recursive: true });
    writeJsonAtomic(path.join(dir, 'package.json'), {
      name: 'dsh-vendor-bundle',
      version: '0.7.2',
      main: 'lib/index.js',
      peerDependencies: { '@deepseek-ai/dsh-mcp-client': '>=0.2.1-rc.2 <0.3.0' },
      dsh: { bundle: { patch: './cordis.patch.yml' } },
    });
    fs.writeFileSync(
      path.join(dir, 'cordis.patch.yml'),
      "- insert:\n    - id: demo\n      name: dsh-vendor-bundle\n",
      'utf8',
    );
    expect(isRecognizedPluginDirectorySync(dir)).toBe(true);
    expect(resolveCordisPackageEntrySync(dir)).toBe('lib/index.js');
  });

  test('dsh.bundle 声明但补丁清单缺失时不按 bundle 识别', () => {
    // info 只有声明没有实际补丁文件时不可信，避免把残缺包当插件
    const dir = path.join(tmpRoot, 'p-dsh-bundle-broken');
    fs.mkdirSync(dir, { recursive: true });
    writeJsonAtomic(path.join(dir, 'package.json'), {
      name: 'dsh-vendor-broken',
      main: 'lib/index.js',
      dsh: { bundle: { patch: './cordis.patch.yml' } },
    });
    expect(isRecognizedPluginDirectorySync(dir)).toBe(false);
  });

  test('内容根推导：约定目录内清单取父目录', () => {
    const dir = makePluginDir('p6', '.claude-plugin/plugin.json', { name: 'p6' });
    expect(pluginContentRootFromManifestPath(path.join(dir, '.claude-plugin', 'plugin.json'))).toBe(dir);
    const dir2 = makePluginDir('p7', 'plugin.json', { name: 'p7' });
    expect(pluginContentRootFromManifestPath(path.join(dir2, 'plugin.json'))).toBe(dir2);
  });
});

describe('市场清单定位与安装元数据', () => {
  test('目录内 marketplace.json 与 .claude-plugin/marketplace.json', () => {
    const dir = path.join(tmpRoot, 'mkt');
    fs.mkdirSync(path.join(dir, '.claude-plugin'), { recursive: true });
    writeJsonAtomic(path.join(dir, '.claude-plugin', 'marketplace.json'), { name: 'm' });
    expect(resolveMarketplaceManifestPathSync(dir)).toBe(path.join(dir, '.claude-plugin', 'marketplace.json'));
  });

  test('读取安装元数据（存在/缺失/损坏）', () => {
    const dir = path.join(tmpRoot, 'meta-plugin');
    fs.mkdirSync(dir, { recursive: true });
    writeJsonAtomic(path.join(dir, YUNA_PLUGIN_META_FILE), { pluginName: 'x', marketplaceName: 'mkt', version: '1.0.0' });
    expect(readYunaPluginInstallMetaSync(dir)?.marketplaceName).toBe('mkt');
    expect(readYunaPluginInstallMetaSync(path.join(tmpRoot, 'none'))).toBeNull();
  });
});

describe('ensurePluginMetadataForInstall（清单自动合成）', () => {
  test('无清单目录按市场条目合成 claude + codex 清单', () => {
    const dir = path.join(tmpRoot, 'synth');
    fs.mkdirSync(dir, { recursive: true });
    ensurePluginMetadataForInstall(
      dir,
      'my-plugin',
      { name: 'my-plugin', description: 'desc', skills: ['skills'], mcpServers: 'mcp.json', interface: { displayName: 'My Plugin' } },
    );
    const claude = JSON.parse(fs.readFileSync(path.join(dir, '.claude-plugin', 'plugin.json'), 'utf8')) as Record<string, unknown>;
    const codex = JSON.parse(fs.readFileSync(path.join(dir, '.codex-plugin', 'plugin.json'), 'utf8')) as Record<string, unknown>;
    expect(claude).toMatchObject({ name: 'my-plugin', description: 'desc', skills: ['skills'] });
    expect(codex).toMatchObject({ name: 'my-plugin', mcpServers: 'mcp.json', interface: { displayName: 'My Plugin' } });
  });

  test('目录已可识别时跳过合成', () => {
    const dir = makePluginDir('existing', 'plugin.json', { name: 'existing' });
    ensurePluginMetadataForInstall(dir, 'existing', { name: 'existing', skills: ['skills'] });
    expect(fs.existsSync(path.join(dir, '.claude-plugin'))).toBe(false);
  });

  test('canSynthesizePluginMetadata 门槛（无贡献能力返回 false）', () => {
    expect(canSynthesizePluginMetadata({ name: 'a', description: 'x' })).toBe(false);
    expect(canSynthesizePluginMetadata({ name: 'a', commands: ['commands'] })).toBe(true);
    expect(canSynthesizePluginMetadata({ name: 'a', mcpServers: 'mcp.json' })).toBe(true);
  });
});

describe('installs 关联（缺口 2 回显）', () => {
  test('按 marketplaceName + pluginName 过滤并排序', () => {
    const installed = [
      { pluginName: 'alpha', marketplaceName: 'mkt', scope: 'user' as const, installDir: '/u/alpha', enabled: true, version: '1.0.0' },
      { pluginName: 'alpha', marketplaceName: null, scope: 'project' as const, installDir: '/p/alpha', enabled: false, version: null },
      { pluginName: 'beta', marketplaceName: 'mkt', scope: 'user' as const, installDir: '/u/beta', enabled: true, version: '0.2.0' },
    ];
    const installs = marketplacePluginInstalls(installed, 'mkt', 'alpha');
    expect(installs).toHaveLength(1);
    expect(installs[0]).toMatchObject({ scope: 'user', installDir: '/u/alpha', enabled: true, version: '1.0.0' });
  });

  test('pluginViewFromEntry 生成面板插件视图（installs 已关联）', () => {
    const view = pluginViewFromEntry(
      { name: 'alpha', description: ' d ', version: '1', tags: [' a ', '', 1 as unknown as string], source: { source: 'github', repo: 'o/r' } },
      [{ pluginName: 'alpha', marketplaceName: 'mkt', scope: 'user', installDir: '/u/alpha', enabled: true, version: '1' }],
      'mkt',
    );
    expect(view).toMatchObject({ name: 'alpha', description: 'd', sourceKind: 'github' });
    expect(view?.tags).toEqual(['a']);
    expect(view?.installs).toHaveLength(1);
  });

  test('normalizePluginSourceKind 字符串与对象形态', () => {
    expect(normalizePluginSourceKind('sub/dir')).toBe('relative');
    expect(normalizePluginSourceKind({ source: 'git-subdir', url: 'x', path: 'y' })).toBe('git-subdir');
    expect(normalizePluginSourceKind(undefined)).toBe('unknown');
  });
});
