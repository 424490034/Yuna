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
    const result = collectPluginBundleRows(dir, entry);
    expect(result.dedupedEntryRowIds).toEqual(['fixture-bundle']);
    expect(result.unresolved).toEqual([]);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toEqual({
      id: 'fixture-extra',
      name: path.resolve(extra),
      config: { mode: 'onboard' },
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
    const result = collectPluginBundleRows(dir, entry);
    // info 裸自包名解析到 package main = 主入口：正确走去重而非挂载
    expect(result.dedupedEntryRowIds).toEqual(['fixture-self']);
    expect(result.rows).toHaveLength(0);
    expect(result.unresolved.map((item) => item.id)).toEqual(['fixture-foreign', 'fixture-escape']);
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
