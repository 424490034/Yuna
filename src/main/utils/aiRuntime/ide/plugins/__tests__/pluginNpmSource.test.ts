/**
 * @jest-environment node
 */
/**
 * pluginNpmSource / pluginDshGate 单测 — npm 源解析与 dsh 安装闸门。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { materializeNpmPackageToTemp, parseNpmSpec } from '../pluginNpmSource';
import { resolveDshInstallGateError } from '../pluginDshGate';
import { resolvePluginStringSource } from '../pluginSourceResolver';

describe('parseNpmSpec', () => {
  it('npm: 前缀解析为包 spec', () => {
    expect(parseNpmSpec('npm:@deepseek-ai/dsh-pet@0.2.3')).toBe('@deepseek-ai/dsh-pet@0.2.3');
  });

  it('npm: 前缀缺地址直接拒绝', () => {
    expect(() => parseNpmSpec('npm:')).toThrow(/missing an npm package spec/);
  });

  it('tgz 直链识别为 npm 源', () => {
    expect(parseNpmSpec('https://example.com/pkg/-/pkg-1.0.0.tgz')).toBe(
      'https://example.com/pkg/-/pkg-1.0.0.tgz',
    );
  });

  it('name@version 与 @scope/name@version 识别为 npm 源', () => {
    expect(parseNpmSpec('foo@1.0.0')).toBe('foo@1.0.0');
    expect(parseNpmSpec('@scope/foo@^1.2.3')).toBe('@scope/foo@^1.2.3');
  });

  it('裸名与相对路径保持目录语义', () => {
    expect(parseNpmSpec('foo')).toBeNull();
    expect(parseNpmSpec('./local/demo')).toBeNull();
    expect(parseNpmSpec('dir/sub@1.0.0')).toBeNull();
  });

  it('git@ 仓库形态不误判为 npm 源', () => {
    expect(parseNpmSpec('git@github.com:foo/bar.git')).toBeNull();
  });
});

describe('resolvePluginStringSource npm 分支', () => {
  it('npm: 前缀与 name@version 归一为 npm 源', () => {
    expect(resolvePluginStringSource('npm:foo@1.0.0', { contentRoot: '/m', pluginRoot: null })).toEqual({
      kind: 'npm',
      spec: 'foo@1.0.0',
    });
    expect(resolvePluginStringSource('bar@2.0.0', { contentRoot: '/m', pluginRoot: null })).toEqual({
      kind: 'npm',
      spec: 'bar@2.0.0',
    });
  });

  it('git@ 仓库形态仍按既有规则拒绝', () => {
    expect(() => resolvePluginStringSource('git@github.com:foo/bar', { contentRoot: '/m', pluginRoot: null })).toThrow(
      /git: prefix/,
    );
  });
});

describe('materializeNpmPackageToTemp 危险 spec 防御', () => {
  it('含 shell 元字符的 registry spec 直接拒绝且不执行命令', async () => {
    await expect(materializeNpmPackageToTemp('foo"&calc.exe')).rejects.toThrow(/非普通包声明/);
    await expect(materializeNpmPackageToTemp('foo;rm -rf /')).rejects.toThrow(/非普通包声明/);
  });
});

describe('resolveDshInstallGateError', () => {
  let tmpRoot: string;
  let hostBase: string;
  let hostLine: string;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-dsh-gate-'));
    hostBase = path.join(tmpRoot, 'host');
    hostLine = '0.2.3-alpha.3';
    const hostPkg = path.join(hostBase, 'node_modules', '@deepseek-ai', 'dsh-llm');
    fs.mkdirSync(hostPkg, { recursive: true });
    fs.writeFileSync(path.join(hostPkg, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-llm', version: hostLine }), 'utf8');
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  /** 写插件 package.json 并返回其目录 */
  function makePlugin(manifest: Record<string, unknown>): string {
    const dir = path.join(tmpRoot, `plugin-${Object.keys(manifest).length}-${manifest.name ?? 'x'}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(manifest), 'utf8');
    return dir;
  }

  it('非 dsh 插件直接放行', () => {
    const dir = makePlugin({ name: 'plain', version: '1.0.0' });
    expect(resolveDshInstallGateError(dir, { hostBase })).toBeNull();
  });

  it('engines.dsh 满足宿主线时放行', () => {
    const dir = makePlugin({ name: 'pet', engines: { dsh: '^0.2.1-alpha.2' } });
    expect(resolveDshInstallGateError(dir, { hostBase })).toBeNull();
  });

  it('engines.dsh 不满足时拒绝并并入 compatibility 声明', () => {
    const dir = makePlugin({
      name: 'pet',
      engines: { dsh: '^9.0.0' },
      dsh: { compatibility: { dshReleases: '>=9.0.0-alpha.1' } },
    });
    const error = resolveDshInstallGateError(dir, { hostBase });
    expect(error).toContain('requires dsh ^9.0.0');
    expect(error).toContain('host provides dsh 0.2.3-alpha.3');
    expect(error).toContain('dshReleases: >=9.0.0-alpha.1');
  });

  it('宿主版本线不可读时跳过 engines 校验', () => {
    const dir = makePlugin({ name: 'pet', engines: { dsh: '^9.0.0' } });
    expect(resolveDshInstallGateError(dir, { hostBase: path.join(tmpRoot, 'empty') })).toBeNull();
  });

  it('peerDependencies 宿主可解析时放行', () => {
    const peerDir = path.join(hostBase, 'node_modules', '@deepseek-ai', 'dsh-settings');
    fs.mkdirSync(peerDir, { recursive: true });
    fs.writeFileSync(path.join(peerDir, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-settings', version: '0.2.3-alpha.3' }), 'utf8');
    const dir = makePlugin({ name: 'pet', peerDependencies: { '@deepseek-ai/dsh-settings': '^0.2.0' } });
    expect(resolveDshInstallGateError(dir, { hostBase })).toBeNull();
  });

  it('peerDependencies 宿主不可解析时拒绝', () => {
    const dir = makePlugin({ name: 'pet', peerDependencies: { '@deepseek-ai/dsh-missing': '^0.2.0' } });
    const error = resolveDshInstallGateError(dir, { hostBase });
    expect(error).toContain('unresolvable dsh peer dependencies: @deepseek-ai/dsh-missing');
  });

  it('幽灵 peer（官方发行闭包外的历史残留名）跳过校验放行', () => {
    // info @deepseek-ai/dsh-client-ui-settings-plugins 在官方 82 包与 npm 均不存在，
    //      真实机制是 settings.section 槽位；inject/peer 残留名不应阻断安装
    const dir = makePlugin({
      name: 'pet',
      peerDependencies: { '@deepseek-ai/dsh-client-ui-settings-plugins': '^0.1.0' },
    });
    expect(resolveDshInstallGateError(dir, { hostBase })).toBeNull();
  });

  it('非 @deepseek-ai peer 不参与闸门', () => {
    const dir = makePlugin({ name: 'pet', peerDependencies: { zod: '^4.0.0' } });
    expect(resolveDshInstallGateError(dir, { hostBase })).toBeNull();
  });

  it('缺 package.json 的目录不适用闸门', () => {
    const dir = path.join(tmpRoot, 'no-manifest');
    fs.mkdirSync(dir, { recursive: true });
    expect(resolveDshInstallGateError(dir, { hostBase })).toBeNull();
  });
});
