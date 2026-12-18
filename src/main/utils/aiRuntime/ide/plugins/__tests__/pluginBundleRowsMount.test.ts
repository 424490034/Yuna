/**
 * @jest-environment node
 */
/**
 * pluginBundleRowsMount 用例：用户插件 dsh.bundle.patch 子行收集
 * （主入口去重 / 布尔禁用剔除 / 相对路径与裸自包名解析 / 越界与不可解析隔离）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { collectPluginBundleRows } from '../pluginBundleRowsMount';

/** 造一个 bundle 插件目录（package.json + patch 清单 + 模块文件） */
function makePluginDir(): { dir: string; entry: string; extra: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-bundle-rows-'));
  const entry = path.join(dir, 'lib', 'index.js');
  const extra = path.join(dir, 'lib', 'extra.cjs');
  fs.mkdirSync(path.join(dir, 'lib'), { recursive: true });
  fs.writeFileSync(entry, 'module.exports = { name: "fixture" };\n', 'utf8');
  fs.writeFileSync(extra, 'module.exports = { extra: true };\n', 'utf8');
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: 'fixture-bundle', version: '1.0.0', main: 'lib/index.js' }),
    'utf8',
  );
  return { dir, entry, extra };
}

/** 写 patch 清单（相对 package.json 的路径） */
function writePatch(dir: string, yml: string, patchPath = './cordis.patch.yml'): void {
  fs.writeFileSync(path.join(dir, path.basename(patchPath)), yml, 'utf8');
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: 'fixture-bundle', version: '1.0.0', main: 'lib/index.js', dsh: { bundle: { patch: patchPath } } }),
    'utf8',
  );
}

describe('collectPluginBundleRows', () => {
  /** 隔离的宿主基准目录（不含任何宿主包，避免用例受真实宿主 node_modules 影响） */
  let isolatedHostBase: string;

  beforeEach(() => {
    isolatedHostBase = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-bundle-rows-host-'));
  });

  afterEach(() => {
    fs.rmSync(isolatedHostBase, { recursive: true, force: true });
  });

  it('主入口行去重，相对路径与带 config 子行可挂载，布尔禁用行剔除', () => {
    const { dir, entry, extra } = makePluginDir();
    writePatch(
      dir,
      [
        '- insert:',
        '    - id: fixture-bundle',
        "      name: 'fixture-bundle'",
        '    - id: fixture-extra',
        "      name: './lib/extra.cjs'",
        '      config:',
        '        mode: onboard',
        '    - id: fixture-disabled',
        "      name: './lib/extra.cjs'",
        '      disabled: true',
      ].join('\n'),
    );
    const result = collectPluginBundleRows(dir, entry, { hostBase: isolatedHostBase });
    expect(result.dedupedEntryRowIds).toEqual(['fixture-bundle']);
    expect(result.unresolved).toEqual([]);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toEqual({
      id: 'fixture-extra',
      name: path.resolve(extra),
      config: { mode: 'onboard' },
    });
  });

  it('组行与 inject/isolate 字段透传到收集结果', () => {
    const { dir, entry } = makePluginDir();
    writePatch(
      dir,
      [
        '- insert:',
        '    - id: fixture-group',
        "      name: './lib/extra.cjs'",
        '      group: true',
        '      inject:',
        '        - enabled',
        '      isolate:',
        '        tools: plugin',
      ].join('\n'),
    );
    const result = collectPluginBundleRows(dir, entry, { hostBase: isolatedHostBase });
    expect(result.unresolved).toEqual([]);
    expect(result.rows[0]).toEqual({
      id: 'fixture-group',
      name: path.resolve(dir, 'lib', 'extra.cjs'),
      group: true,
      inject: ['enabled'],
      isolate: { tools: 'plugin' },
    });
  });

  it('裸自包名经 package main 解析；不可解析与越界行进 unresolved', () => {
    const { dir, entry } = makePluginDir();
    writePatch(
      dir,
      [
        '- insert:',
        '    - id: fixture-self',
        "      name: 'fixture-bundle'",
        '    - id: fixture-foreign',
        "      name: 'some-other-package'",
        '    - id: fixture-escape',
        "      name: '../outside.cjs'",
      ].join('\n'),
    );
    const result = collectPluginBundleRows(dir, entry, { hostBase: isolatedHostBase });
    // info 裸自包名解析到 package main = 主入口：正确走去重而非挂载
    expect(result.dedupedEntryRowIds).toEqual(['fixture-self']);
    expect(result.rows).toHaveLength(0);
    expect(result.unresolved.map((item) => item.id)).toEqual(['fixture-foreign', 'fixture-escape']);
  });

  it('宿主 node_modules 包行可解析并允许挂载（外部宿主包行语义）', () => {
    const { dir, entry } = makePluginDir();
    // info 构造宿主 node_modules 下的宿主包
    const hostPkgDir = path.join(isolatedHostBase, 'node_modules', '@deepseek-ai', 'dsh-host-row');
    fs.mkdirSync(path.join(hostPkgDir, 'lib'), { recursive: true });
    fs.writeFileSync(
      path.join(hostPkgDir, 'package.json'),
      JSON.stringify({ name: '@deepseek-ai/dsh-host-row', main: 'lib/index.js' }),
      'utf8',
    );
    fs.writeFileSync(path.join(hostPkgDir, 'lib', 'index.js'), 'export default {};\n', 'utf8');
    writePatch(
      dir,
      [
        '- insert:',
        '    - id: fixture-self',
        "      name: 'fixture-bundle'",
        '    - id: fixture-host-row',
        "      name: '@deepseek-ai/dsh-host-row'",
      ].join('\n'),
    );
    const result = collectPluginBundleRows(dir, entry, { hostBase: isolatedHostBase });
    expect(result.unresolved).toEqual([]);
    expect(result.dedupedEntryRowIds).toEqual(['fixture-self']);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.id).toBe('fixture-host-row');
    expect(path.resolve(result.rows[0]?.name ?? '')).toBe(
      path.join(fs.realpathSync(isolatedHostBase), 'node_modules', '@deepseek-ai', 'dsh-host-row', 'lib', 'index.js'),
    );
  });

  it('无 patch 声明或文件缺失时空收集', () => {
    const { dir } = makePluginDir();
    expect(collectPluginBundleRows(dir)).toEqual({ rows: [], dedupedEntryRowIds: [], unresolved: [] });
    // info 声明但文件缺失：不构成 bundle patch 层
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'fixture-bundle', main: 'lib/index.js', dsh: { bundle: { patch: './missing.yml' } } }),
      'utf8',
    );
    expect(collectPluginBundleRows(dir)).toEqual({ rows: [], dedupedEntryRowIds: [], unresolved: [] });
  });

  it('声明越界 patch 路径不采信（安全边界）', () => {
    const { dir } = makePluginDir();
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'fixture-bundle', main: 'lib/index.js', dsh: { bundle: { patch: '../evil.yml' } } }),
      'utf8',
    );
    expect(collectPluginBundleRows(dir)).toEqual({ rows: [], dedupedEntryRowIds: [], unresolved: [] });
  });
});
