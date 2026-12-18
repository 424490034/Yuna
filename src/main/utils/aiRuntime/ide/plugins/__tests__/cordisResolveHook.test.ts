/**
 * cordis resolve hook 测试：宿主兜底解析（最后防线）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  buildResolveHookSource,
  isCordisResolveHookRegistered,
  registerCordisPluginRoot,
  registerCordisResolveHook,
  resetCordisPluginRoots,
  resetCordisResolveHookRegistration,
  resolveCordisModuleAddress,
  unregisterCordisPluginRoot,
} from '../cordis/cordisResolveHook';

/** 临时目录 */
let tmpRoot: string;

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-resolve-hook-'));
  resetCordisResolveHookRegistration();
  resetCordisPluginRoots();
});

afterEach(() => {
  resetCordisPluginRoots();
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('buildResolveHookSource', () => {
  test('生成源码内嵌宿主锚点并只兜底裸 specifier 缺失', () => {
    const anchor = path.join(tmpRoot, 'app-root');
    const source = buildResolveHookSource(anchor);
    expect(source).toContain(JSON.stringify(anchor));
    expect(source).toContain('ERR_MODULE_NOT_FOUND');
    expect(source).toContain('ERR_PACKAGE_PATH_NOT_EXPORTED');
    expect(source).toContain('export async function resolve');
    // info 相对路径与协议地址不兜底
    expect(source).toContain("specifier.startsWith('.')");
    expect(source).toContain('file:');
  });
});

describe('registerCordisResolveHook', () => {
  test('注册产物落盘且进程级幂等', async () => {
    const hookDir = path.join(tmpRoot, 'hooks');
    const registerFn = jest.fn().mockResolvedValue(undefined);
    const anchor = path.join(tmpRoot, 'anchor');
    await registerCordisResolveHook({ anchorDir: anchor, hookDir, registerFn });
    await registerCordisResolveHook({ anchorDir: anchor, hookDir, registerFn });
    expect(registerFn).toHaveBeenCalledTimes(1);
    const files = fs.readdirSync(hookDir);
    expect(files).toContain('resolve-hooks.mjs');
    expect(isCordisResolveHookRegistered()).toBe(true);
  });

  test('注册失败不抛出（物化器为主防线）', async () => {
    const registerFn = jest.fn().mockRejectedValue(new Error('hooks unsupported'));
    await expect(
      registerCordisResolveHook({
        anchorDir: tmpRoot,
        hookDir: path.join(tmpRoot, 'hooks-fail'),
        registerFn,
      }),
    ).resolves.toBeUndefined();
  });
});

describe('createCordisHostModuleLoader 已安装插件根解析', () => {
  /** 写最小插件目录（package.json name + exports 子路径入口） */
  function makePluginDir(packageName: string): string {
    const dir = path.join(tmpRoot, 'plugins', packageName);
    fs.mkdirSync(path.join(dir, 'dist'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: packageName,
        type: 'module',
        exports: { '.': './lib/index.js', './computer-use': './dist/cu.js' },
      }),
      'utf8',
    );
    fs.mkdirSync(path.join(dir, 'lib'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'lib', 'index.js'), "export const marker = 'root-entry';\n", 'utf8');
    fs.writeFileSync(path.join(dir, 'dist', 'cu.js'), "export const marker = 'cu-entry';\n", 'utf8');
    return dir;
  }

  test('登记后按包名子路径解析到插件目录内入口', () => {
    const pluginDir = makePluginDir('dsh-orb');
    registerCordisPluginRoot('dsh-orb', pluginDir);
    const address = resolveCordisModuleAddress('dsh-orb/computer-use', pluginDir, {}, new Map([['dsh-orb', pluginDir]]));
    // info 命中插件根：解析到登记目录的 exports 子路径入口
    expect(address).toEqual({
      kind: 'url',
      href: pathToFileURL(path.join(pluginDir, 'dist', 'cu.js')).href,
    });
  });

  test('已登记包名根入口按 exports "." 定位', () => {
    const pluginDir = makePluginDir('dsh-orb');
    const address = resolveCordisModuleAddress('dsh-orb', pluginDir, {}, new Map([['dsh-orb', pluginDir]]));
    expect(address).toEqual({
      kind: 'url',
      href: pathToFileURL(path.join(pluginDir, 'lib', 'index.js')).href,
    });
  });

  test('未登记包名与不可解析子路径回落锚点解析', () => {
    const pluginDir = makePluginDir('dsh-orb');
    // info 未登记包名：不命中插件根，锚点解析缺包 → 原生回落
    const unregistered = resolveCordisModuleAddress('dsh-other/client', pluginDir, {}, new Map([['dsh-orb', pluginDir]]));
    expect(unregistered).toEqual({ kind: 'native' });
    // info 已登记但子路径未在 exports 声明：同样回落
    const absent = resolveCordisModuleAddress('dsh-orb/absent', pluginDir, {}, new Map([['dsh-orb', pluginDir]]));
    expect(absent).toEqual({ kind: 'native' });
  });

  test('兼容映射命中即短路', () => {
    const compatUrl = pathToFileURL(path.join(tmpRoot, 'compat.mjs')).href;
    const address = resolveCordisModuleAddress('@deepseek-ai/dsh-settings', tmpRoot, { '@deepseek-ai/dsh-settings': compatUrl }, new Map());
    expect(address).toEqual({ kind: 'url', href: compatUrl });
  });

  test('锚点解析命中时返回解析 URL（插件自带副本）', () => {
    // info 插件根 node_modules 内的依赖副本经锚点 createRequire 命中
    const pluginDir = makePluginDir('dsh-orb');
    const depDir = path.join(pluginDir, 'node_modules', 'some-dep');
    fs.mkdirSync(depDir, { recursive: true });
    fs.writeFileSync(path.join(depDir, 'package.json'), JSON.stringify({ name: 'some-dep', main: 'lib/main.js' }), 'utf8');
    fs.mkdirSync(path.join(depDir, 'lib'), { recursive: true });
    fs.writeFileSync(path.join(depDir, 'lib', 'main.js'), 'export default {};\n', 'utf8');
    const address = resolveCordisModuleAddress('some-dep', pluginDir, {}, new Map());
    expect(address).toEqual({
      kind: 'url',
      href: pathToFileURL(path.join(depDir, 'lib', 'main.js')).href,
    });
  });

  test('注册表生命周期：登记/注销/重置', () => {
    const pluginDir = makePluginDir('dsh-orb');
    registerCordisPluginRoot('dsh-orb', pluginDir);
    unregisterCordisPluginRoot('dsh-orb');
    // info 注销后经插件目录外的锚点解析不再命中（native 回落；
    //      baseUrl 在插件目录内时 Node 自引用语义仍合法命中，属预期行为）
    const address = resolveCordisModuleAddress('dsh-orb', tmpRoot, {}, new Map());
    expect(address.kind).toBe('native');
    // info 空包名登记为 no-op
    expect(() => registerCordisPluginRoot('', tmpRoot)).not.toThrow();
    resetCordisPluginRoots();
  });

  test('Node 内置模块 specifier 短路交原生 import（不进包解析）', () => {
    // info 插件代码大量 import 'node:fs' / 'fs'：经 requireFromBase.resolve 会产出错误地址
    const nodePrefix = resolveCordisModuleAddress('node:fs', tmpRoot, {}, new Map());
    const bareCore = resolveCordisModuleAddress('fs', tmpRoot, {}, new Map());
    expect(nodePrefix).toEqual({ kind: 'native' });
    expect(bareCore).toEqual({ kind: 'native' });
  });
});

describe('createCordisHostModuleLoader baseUrl 规范化', () => {
  test('file URL 基址（目录语义）与目录路径等价', () => {
    // info 相对 specifier 分别以两种形态传基址：应解析到同一文件地址
    const dir = path.join(tmpRoot, 'base');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'mod.mjs'), "export const marker = 'base-mod';\n", 'utf8');
    const fileUrl = pathToFileURL(dir).href;
    const fromPath = resolveCordisModuleAddress('./mod.mjs', dir, {}, new Map());
    const fromUrl = resolveCordisModuleAddress('./mod.mjs', `${fileUrl}/`, {}, new Map());
    expect(fromPath).toEqual({ kind: 'url', href: pathToFileURL(path.join(dir, 'mod.mjs')).href });
    expect(fromUrl).toEqual({ kind: 'url', href: pathToFileURL(path.join(dir, 'mod.mjs')).href });
  });
});
