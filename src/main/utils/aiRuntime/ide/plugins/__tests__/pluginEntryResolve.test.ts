/**
 * @jest-environment node
 */
/**
 * pluginEntryResolve 用例：插件入口解析（插件根自引用 / 宿主 node_modules 回退 / 安全边界）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  isEntryAllowedForPlugin,
  isEntryInsidePluginRoot,
  isHostModulePath,
  readExportsRootEntry,
  resolvePackageSubpathEntry,
  resolvePluginEntryModulePath,
  splitPackageSpecifier,
} from '../pluginEntryResolve';

/** 临时目录集合 */
const tempDirs: string[] = [];

/** 创建并登记临时目录 */
function createTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/** 写入文件（自动建父目录） */
function writeFile(target: string, content: string): void {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf8');
}

/** 构造宿主基准目录（含 node_modules/<pkg>） */
function makeHostBase(packages: Record<string, { main?: string; exports?: unknown; files?: string[] }>): string {
  const hostBase = createTempDir('yuna-entry-host-');
  for (const [name, spec] of Object.entries(packages)) {
    const pkgDir = path.join(hostBase, 'node_modules', name);
    writeFile(
      path.join(pkgDir, 'package.json'),
      JSON.stringify({
        name,
        ...(spec.main ? { main: spec.main } : {}),
        ...(spec.exports !== undefined ? { exports: spec.exports } : {}),
      }),
    );
    for (const file of spec.files ?? ['lib/index.js']) {
      writeFile(path.join(pkgDir, file), 'export default {};\n');
    }
  }
  return hostBase;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('readExportsRootEntry', () => {
  it('字符串 exports 即根入口', () => {
    expect(readExportsRootEntry('./lib/index.js')).toBe('./lib/index.js');
  });

  it('对象 exports 取 "." 子路径并按 default → import → require → node 条件优先级', () => {
    expect(
      readExportsRootEntry({
        '.': { types: './lib/index.d.ts', import: './lib/esm.js', default: './lib/index.js' },
        './client': './lib/client.js',
      }),
    ).toBe('./lib/index.js');
    expect(readExportsRootEntry({ '.': { require: './lib/cjs.js', import: './lib/esm.js' } })).toBe(
      './lib/esm.js',
    );
  });

  it('无 "." 键且全部键为条件名时整个对象即根入口', () => {
    expect(readExportsRootEntry({ types: './index.d.ts', default: './index.js' })).toBe('./index.js');
  });

  it('仅声明子路径 exports 时无根入口', () => {
    expect(readExportsRootEntry({ './client': './lib/client.js' })).toBeNull();
    expect(readExportsRootEntry(undefined)).toBeNull();
  });
});

describe('resolvePluginEntryModulePath 宿主 node_modules 回退', () => {
  it('插件根内无副本时回退宿主 node_modules（main 与 exports "."）', () => {
    const installDir = createTempDir('yuna-entry-plugin-');
    const hostBase = makeHostBase({
      '@deepseek-ai/dsh-agent-preset': { exports: { '.': { default: './lib/index.js' } } },
      'host-main-only': { main: 'dist/main.js', files: ['dist/main.js'] },
    });
    expect(resolvePluginEntryModulePath(installDir, '@deepseek-ai/dsh-agent-preset', { hostBase })).toBe(
      path.join(fs.realpathSync(hostBase), 'node_modules', '@deepseek-ai/dsh-agent-preset', 'lib', 'index.js'),
    );
    expect(resolvePluginEntryModulePath(installDir, 'host-main-only', { hostBase })).toBe(
      path.join(fs.realpathSync(hostBase), 'node_modules', 'host-main-only', 'dist', 'main.js'),
    );
  });

  it('插件根 node_modules 副本优先于宿主 node_modules', () => {
    const installDir = createTempDir('yuna-entry-plugin-');
    const hostBase = makeHostBase({ 'shared-pkg': { main: 'lib/index.js' } });
    writeFile(path.join(installDir, 'node_modules', 'shared-pkg', 'package.json'), JSON.stringify({ name: 'shared-pkg', main: 'lib/nested.js' }));
    writeFile(path.join(installDir, 'node_modules', 'shared-pkg', 'lib', 'nested.js'), 'export default {};\n');
    expect(resolvePluginEntryModulePath(installDir, 'shared-pkg', { hostBase })).toBe(
      path.join(installDir, 'node_modules', 'shared-pkg', 'lib', 'nested.js'),
    );
  });

  it('插件根自引用优先于宿主 node_modules', () => {
    const installDir = createTempDir('yuna-entry-plugin-');
    const hostBase = makeHostBase({ 'self-pkg': { main: 'lib/index.js' } });
    writeFile(path.join(installDir, 'package.json'), JSON.stringify({ name: 'self-pkg', main: 'lib/self.js' }));
    writeFile(path.join(installDir, 'lib', 'self.js'), 'export default {};\n');
    expect(resolvePluginEntryModulePath(installDir, 'self-pkg', { hostBase })).toBe(
      path.join(installDir, 'lib', 'self.js'),
    );
  });

  it('插件根与宿主均不存在该包时返回 null', () => {
    const installDir = createTempDir('yuna-entry-plugin-');
    const hostBase = makeHostBase({});
    expect(resolvePluginEntryModulePath(installDir, '@deepseek-ai/absent', { hostBase })).toBeNull();
  });
});

describe('splitPackageSpecifier / resolvePackageSubpathEntry（模块加载器插件根解析契约）', () => {
  it('包名与子路径拆分（作用域包 / 单段包 / 非包形态）', () => {
    expect(splitPackageSpecifier('dsh-orb/computer-use')).toEqual({
      packageName: 'dsh-orb',
      subpath: './computer-use',
    });
    expect(splitPackageSpecifier('@deepseek-ai/dsh-tool-subagent/model-selection-settings')).toEqual({
      packageName: '@deepseek-ai/dsh-tool-subagent',
      subpath: './model-selection-settings',
    });
    expect(splitPackageSpecifier('dsh-orb')).toEqual({ packageName: 'dsh-orb', subpath: '.' });
    // info 本地路径与带脚本扩展名声明不是包形态
    expect(splitPackageSpecifier('./lib/index.js')).toBeNull();
    expect(splitPackageSpecifier('lib/index.js')).toBeNull();
    expect(splitPackageSpecifier('C:\\abs\\path')).toBeNull();
  });

  it('按 exports 子路径定位插件内模块（dsh-orb 契约面）', () => {
    const installDir = createTempDir('yuna-entry-plugin-');
    writeFile(
      path.join(installDir, 'package.json'),
      JSON.stringify({
        name: 'dsh-orb',
        exports: { '.': './lib/index.js', './client': './lib/client.js', './computer-use': './dist/computer-use/index.js' },
      }),
    );
    writeFile(path.join(installDir, 'lib', 'index.js'), 'export default {};\n');
    writeFile(path.join(installDir, 'dist', 'computer-use', 'index.js'), 'export default {};\n');
    expect(resolvePackageSubpathEntry(installDir, './computer-use')).toBe(
      path.join(installDir, 'dist', 'computer-use', 'index.js'),
    );
    expect(resolvePackageSubpathEntry(installDir, '.')).toBe(path.join(installDir, 'lib', 'index.js'));
    // info 未声明的子路径回落包根相对文件；不存在时 null
    expect(resolvePackageSubpathEntry(installDir, './absent')).toBeNull();
  });

  it('按 exports 单星号通配映射包内 assets', () => {
    const installDir = createTempDir('yuna-entry-assets-');
    writeFile(
      path.join(installDir, 'package.json'),
      JSON.stringify({
        name: '@deepseek-ai/dsh-cua',
        exports: { './assets/*': './lib/assets/*' },
      }),
    );
    writeFile(path.join(installDir, 'lib', 'assets', 'preview.svg'), '<svg />');
    expect(resolvePackageSubpathEntry(installDir, './assets/preview.svg')).toBe(
      path.join(installDir, 'lib', 'assets', 'preview.svg'),
    );
  });
});

describe('安全边界判定', () => {
  it('插件根内入口允许，路径穿越入口拒绝', () => {
    const installDir = createTempDir('yuna-entry-plugin-');
    const inside = path.join(installDir, 'lib', 'index.js');
    writeFile(inside, 'export default {};\n');
    const outside = path.join(path.dirname(installDir), 'evil.js');
    expect(isEntryInsidePluginRoot(installDir, inside)).toBe(true);
    expect(isEntryInsidePluginRoot(installDir, outside)).toBe(false);
    expect(isEntryAllowedForPlugin(installDir, inside)).toBe(true);
    expect(isEntryAllowedForPlugin(installDir, outside)).toBe(false);
  });

  it('宿主 node_modules 内包入口允许（realpath 归一到包目录）', () => {
    const installDir = createTempDir('yuna-entry-plugin-');
    const hostBase = makeHostBase({ '@deepseek-ai/dsh-host-line': { main: 'lib/index.js' } });
    const entry = resolvePluginEntryModulePath(installDir, '@deepseek-ai/dsh-host-line', { hostBase });
    expect(entry).not.toBeNull();
    expect(isHostModulePath(entry as string, hostBase)).toBe(true);
    expect(isEntryAllowedForPlugin(installDir, entry as string, { hostBase })).toBe(true);
    // info 不在宿主 node_modules 内的任意路径仍拒绝
    expect(isHostModulePath(path.join(installDir, 'lib', 'index.js'), hostBase)).toBe(false);
    expect(isEntryAllowedForPlugin(installDir, path.join(path.dirname(hostBase), 'evil.js'), { hostBase })).toBe(false);
  });
});
