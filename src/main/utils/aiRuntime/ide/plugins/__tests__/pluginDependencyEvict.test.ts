/**
 * @jest-environment node
 */
/**
 * pluginDshExemptionStore / 闸门豁免 / pluginDependencyEvict 单测 — 卸载面 dsh 语义。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  currentDshVersionExemptionKeys,
  readDshVersionExemption,
  removeDshVersionExemption,
  removeDshVersionExemptionsByPackage,
  setDshVersionExemption,
} from '../pluginDshExemptionStore';
import { resolveDshInstallGateError } from '../pluginDshGate';

// info 物化器依赖的真实执行面（探测/安装）置空：卸载回收只验证摘键与根清单改写
const runMock = jest.fn().mockResolvedValue({ exitCode: 0 });
jest.mock('../pluginPackageManager', () => ({
  detectPackageManager: jest.fn(async () => 'pnpm' as const),
  installArgsFor: jest.fn(() => ['install']),
  systemPackageManagerRunner: (...args: unknown[]) => runMock(...(args as [])),
}));

import { evictPluginDependencies } from '../pluginDependencyEvict';

describe('pluginDshExemptionStore', () => {
  it('登记 → 读取 → 键集合（pkg 大小写不敏感）', () => {
    setDshVersionExemption('@Acme/dsh-pet', '1.2.3', '0.2.3-alpha.3');
    expect(readDshVersionExemption('@acme/dsh-pet', '1.2.3')).toMatchObject({
      pkg: '@Acme/dsh-pet',
      version: '1.2.3',
      hostLine: '0.2.3-alpha.3',
    });
    expect(currentDshVersionExemptionKeys().has('@acme/dsh-pet@1.2.3')).toBe(true);
  });

  it('撤销单条豁免', () => {
    setDshVersionExemption('pkg', '1.0.0', '0.2.3-alpha.3');
    removeDshVersionExemption('pkg', '1.0.0');
    expect(readDshVersionExemption('pkg', '1.0.0')).toBeNull();
  });

  it('按包撤销全部豁免（卸载面显式撤销）', () => {
    setDshVersionExemption('pkg', '1.0.0', '0.2.3-alpha.3');
    setDshVersionExemption('pkg', '2.0.0', '0.2.3-alpha.3');
    setDshVersionExemption('other', '1.0.0', '0.2.3-alpha.3');
    removeDshVersionExemptionsByPackage('pkg');
    expect(readDshVersionExemption('pkg', '1.0.0')).toBeNull();
    expect(readDshVersionExemption('pkg', '2.0.0')).toBeNull();
    expect(readDshVersionExemption('other', '1.0.0')).not.toBeNull();
  });
});

describe('resolveDshInstallGateError 版本豁免', () => {
  let tmpRoot: string;
  let hostBase: string;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-dsh-exempt-'));
    hostBase = path.join(tmpRoot, 'host');
    const hostPkg = path.join(hostBase, 'node_modules', '@deepseek-ai', 'dsh-llm');
    fs.mkdirSync(hostPkg, { recursive: true });
    fs.writeFileSync(
      path.join(hostPkg, 'package.json'),
      JSON.stringify({ name: '@deepseek-ai/dsh-llm', version: '0.2.3-alpha.3' }),
      'utf8',
    );
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  /** 写插件 package.json 并返回其目录 */
  function makePlugin(manifest: Record<string, unknown>): string {
    const dir = path.join(tmpRoot, 'plugin');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(manifest), 'utf8');
    return dir;
  }

  it('豁免命中 pkg@version 时放行 engines 判定', () => {
    const dir = makePlugin({ name: 'pet', version: '1.2.3', engines: { dsh: '^9.0.0' } });
    expect(resolveDshInstallGateError(dir, { hostBase })).toMatch(/requires dsh \^9\.0\.0/);
    expect(
      resolveDshInstallGateError(dir, { hostBase, exemptedVersions: new Set(['pet@1.2.3']) }),
    ).toBeNull();
  });

  it('peerDependencies 不可解析不受豁免影响', () => {
    const dir = makePlugin({
      name: 'pet',
      version: '1.2.3',
      engines: { dsh: '^9.0.0' },
      peerDependencies: { '@deepseek-ai/dsh-missing': '^0.2.0' },
    });
    expect(
      resolveDshInstallGateError(dir, { hostBase, exemptedVersions: new Set(['pet@1.2.3']) }),
    ).toMatch(/unresolvable dsh peer dependencies/);
  });
});

describe('evictPluginDependencies', () => {
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-dep-evict-'));
    runMock.mockClear();
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  /** 构造插件目录（仅写插件自身 manifest） */
  function makePlugin(name: string, deps: Record<string, string>): string {
    const root = path.join(tmpRoot, 'plugins');
    const dir = path.join(root, name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, dependencies: deps }), 'utf8');
    return dir;
  }

  /** 写插件根共享 package.json */
  function writeRootDeps(deps: Record<string, string>): string {
    const root = path.join(tmpRoot, 'plugins');
    fs.writeFileSync(
      path.join(root, 'package.json'),
      JSON.stringify({ name: 'yuna-plugins-root', private: true, dependencies: deps }),
      'utf8',
    );
    return root;
  }

  it('无依赖声明时跳过（仅失效记忆，根清单不动）', async () => {
    const root = path.join(tmpRoot, 'plugins');
    const dir = path.join(root, 'plain');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'plain' }), 'utf8');
    const result = await evictPluginDependencies(dir);
    expect(result.skipped).toBe(true);
    expect(result.removedKeys).toEqual([]);
    expect(result.installRan).toBe(false);
    expect(fs.existsSync(path.join(root, 'package.json'))).toBe(false);
  });

  it('无依赖声明也移除自链接（先于早期返回）', async () => {
    const root = path.join(tmpRoot, 'plugins-self-evict');
    const dir = path.join(root, 'dsh-orb');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'dsh-orb' }), 'utf8');
    // info 预置自链接（模拟激活期物化产物）
    const linkPath = path.join(root, 'node_modules', 'dsh-orb');
    fs.mkdirSync(path.dirname(linkPath), { recursive: true });
    fs.symlinkSync(dir, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
    const result = await evictPluginDependencies(dir);
    expect(result.skipped).toBe(true);
    expect(fs.existsSync(linkPath)).toBe(false);
  });

  it('自链接指向其他目录时不触碰', async () => {
    const root = path.join(tmpRoot, 'plugins-conflict-evict');
    const dir = path.join(root, 'dsh-orb');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'dsh-orb' }), 'utf8');
    // info 冲突链接指向兄弟目录：卸载不得破坏他人链接
    const other = path.join(root, 'other');
    fs.mkdirSync(other, { recursive: true });
    fs.writeFileSync(path.join(other, 'package.json'), '{"name":"dsh-orb"}', 'utf8');
    const linkPath = path.join(root, 'node_modules', 'dsh-orb');
    fs.mkdirSync(path.dirname(linkPath), { recursive: true });
    fs.symlinkSync(other, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
    await evictPluginDependencies(dir);
    expect(fs.realpathSync(linkPath).toLowerCase()).toBe(fs.realpathSync(other).toLowerCase());
  });

  it('摘除未声明依赖键并 reconcile 根（兄弟声明保留）', async () => {
    const dir = makePlugin('gone', { zod: '^4.0.0', openai: '^7.0.0' });
    const sibling = makePlugin('keeper', { openai: '^7.0.0' });
    const root = writeRootDeps({ zod: '^4.0.0', openai: '^7.0.0' });
    const result = await evictPluginDependencies(dir, [sibling]);
    expect(result.removedKeys).toEqual(['zod']);
    const rootDeps = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).dependencies;
    expect(rootDeps).toEqual({ openai: '^7.0.0' });
    expect(result.installRan).toBe(true);
    expect(runMock).toHaveBeenCalledWith(root, 'pnpm', ['install']);
    // info 兄弟插件自身清单不受影响
    expect(JSON.parse(fs.readFileSync(path.join(sibling, 'package.json'), 'utf8')).dependencies).toEqual({
      openai: '^7.0.0',
    });
  });

  it('全部依赖仍被兄弟声明时不改根清单', async () => {
    const dir = makePlugin('gone', { zod: '^4.0.0' });
    const sibling = makePlugin('keeper', { zod: '^4.0.0' });
    const root = writeRootDeps({ zod: '^4.0.0' });
    const before = fs.readFileSync(path.join(root, 'package.json'), 'utf8');
    const result = await evictPluginDependencies(dir, [sibling]);
    expect(result.removedKeys).toEqual([]);
    expect(result.installRan).toBe(false);
    expect(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).toBe(before);
  });

  it('包管理器失败仅记 installError（不抛出）', async () => {
    const dir = makePlugin('gone', { zod: '^4.0.0' });
    writeRootDeps({ zod: '^4.0.0' });
    runMock.mockResolvedValueOnce({ exitCode: 1, stderr: 'pnpm failed' });
    const result = await evictPluginDependencies(dir);
    expect(result.installRan).toBe(true);
    expect(result.installError).toMatch(/pnpm failed/);
  });
});
