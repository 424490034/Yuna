/**
 * @jest-environment node
 */
/**
 * pluginBundleRowToggle 单测 — dsh.bundle.patch 行级开关（官方 override 行语义）。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { listPluginBundleRowViews, setPluginBundleRowDisabled } from '../pluginBundleRowToggle';
import { readBundlePatchRowsFromFile } from '../cordis/cordisBaseBundlePatch';

/** 构造插件 fixture：package.json 声明 dsh.bundle.patch + patch 清单 + 可解析模块 */
function makePlugin(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-row-toggle-'));
  fs.mkdirSync(path.join(dir, 'lib'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: 'row-pet', main: 'lib/index.js', dsh: { bundle: { patch: 'cordis.patch.yml' } } }),
    'utf8',
  );
  fs.writeFileSync(path.join(dir, 'lib', 'index.js'), 'export {}', 'utf8');
  fs.writeFileSync(path.join(dir, 'lib', 'feature.js'), 'export {}', 'utf8');
  // info 含注释行：改写后其余行与注释必须原样保留
  fs.writeFileSync(
    path.join(dir, 'cordis.patch.yml'),
    [
      '# 组合行（面板行级开关可改写 disabled）',
      '- insert:',
      '  - id: main',
      '    name: ./lib/index.js',
      '  - id: feature',
      '    name: ./lib/feature.js',
      '  - id: expr-row',
      '    name: ./lib/feature.js',
      '    disabled: !!js ctx.enabled',
      '  - id: broken',
      '    name: ./lib/missing.js',
      '  - id: outside',
      '    name: ../evil.js',
      '',
    ].join('\n'),
    'utf8',
  );
  return dir;
}

describe('listPluginBundleRowViews', () => {
  let dir: string;

  beforeEach(() => {
    dir = makePlugin();
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('返回全部行（含表达式行/缺失模块行/越界行）', () => {
    const rows = listPluginBundleRowViews(dir);
    expect(rows.map((row) => row.id)).toEqual(['main', 'feature', 'expr-row', 'broken', 'outside']);
    const byId = new Map(rows.map((row) => [row.id, row]));
    expect(byId.get('main')).toMatchObject({ moduleResolved: true, disabled: false, disabledKind: 'unset' });
    expect(byId.get('expr-row')).toMatchObject({ disabled: false, disabledKind: 'expression' });
    expect(byId.get('broken')).toMatchObject({ moduleResolved: false });
    expect(byId.get('outside')).toMatchObject({ moduleResolved: false, insidePluginRoot: false });
  });

  it('宿主 node_modules 包行可解析且可开关（外部宿主包行语义）', () => {
    const hostBase = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-row-toggle-host-'));
    try {
      const hostPkgDir = path.join(hostBase, 'node_modules', '@deepseek-ai', 'dsh-host-row');
      fs.mkdirSync(path.join(hostPkgDir, 'lib'), { recursive: true });
      fs.writeFileSync(
        path.join(hostPkgDir, 'package.json'),
        JSON.stringify({ name: '@deepseek-ai/dsh-host-row', main: 'lib/index.js' }),
        'utf8',
      );
      fs.writeFileSync(path.join(hostPkgDir, 'lib', 'index.js'), 'export {}', 'utf8');
      fs.appendFileSync(
        path.join(dir, 'cordis.patch.yml'),
        '- insert:\n  - id: host-row\n    name: "@deepseek-ai/dsh-host-row"\n',
        'utf8',
      );
      const rows = listPluginBundleRowViews(dir, { hostBase });
      expect(rows.find((row) => row.id === 'host-row')).toMatchObject({
        moduleResolved: true,
        moduleAllowed: true,
        insidePluginRoot: false,
      });
      expect(setPluginBundleRowDisabled(dir, 'host-row', true, { hostBase })).toEqual({ ok: true });
      expect(listPluginBundleRowViews(dir, { hostBase }).find((row) => row.id === 'host-row')).toMatchObject({
        disabled: true,
        disabledKind: 'boolean',
      });
    } finally {
      fs.rmSync(hostBase, { recursive: true, force: true });
    }
  });

  it('未声明 patch 层返回空集', () => {
    const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-row-empty-'));
    try {
      expect(listPluginBundleRowViews(emptyDir)).toEqual([]);
    } finally {
      fs.rmSync(emptyDir, { recursive: true, force: true });
    }
  });
});

describe('setPluginBundleRowDisabled', () => {
  let dir: string;

  beforeEach(() => {
    dir = makePlugin();
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('改写最后匹配行 disabled 并热生效（收集期剔除）', () => {
    expect(setPluginBundleRowDisabled(dir, 'feature', true)).toEqual({ ok: true });
    const rows = readBundlePatchRowsFromFile(path.join(dir, 'cordis.patch.yml'));
    const byId = new Map(rows.map((row) => [row.id, row]));
    expect(byId.get('feature')?.disabled).toBe(true);
    expect(byId.get('main')?.disabled).toBeUndefined();
    expect(listPluginBundleRowViews(dir).find((row) => row.id === 'feature')).toMatchObject({
      disabled: true,
      disabledKind: 'boolean',
    });
  });

  it('重复 id 只改写最后一条 override 行', () => {
    const patchPath = path.join(dir, 'cordis.patch.yml');
    fs.appendFileSync(patchPath, '- insert:\n  - id: feature\n    name: ./lib/feature.js\n', 'utf8');
    expect(setPluginBundleRowDisabled(dir, 'feature', true)).toEqual({ ok: true });
    const rows = readBundlePatchRowsFromFile(patchPath);
    const featureRows = rows.filter((row) => row.id === 'feature');
    expect(featureRows).toHaveLength(2);
    expect(featureRows[0].disabled).toBeUndefined();
    expect(featureRows[1].disabled).toBe(true);
  });

  it('恢复启用时显式写 false 布尔', () => {
    expect(setPluginBundleRowDisabled(dir, 'feature', true)).toEqual({ ok: true });
    expect(setPluginBundleRowDisabled(dir, 'feature', false)).toEqual({ ok: true });
    const rows = readBundlePatchRowsFromFile(path.join(dir, 'cordis.patch.yml'));
    expect(rows.find((row) => row.id === 'feature')?.disabled).toBe(false);
  });

  it('未知行 id 拒绝', () => {
    expect(setPluginBundleRowDisabled(dir, 'nope', true)).toEqual({ ok: false, error: 'bundle-row-not-found' });
  });

  it('表达式行拒绝布尔改写', () => {
    expect(setPluginBundleRowDisabled(dir, 'expr-row', true)).toEqual({
      ok: false,
      error: 'bundle-row-disabled-expression',
    });
  });

  it('模块越界行拒绝改写', () => {
    expect(setPluginBundleRowDisabled(dir, 'outside', true)).toEqual({
      ok: false,
      error: 'bundle-row-module-outside',
    });
  });

  it('改写保留其余行与注释', () => {
    expect(setPluginBundleRowDisabled(dir, 'feature', true)).toEqual({ ok: true });
    const text = fs.readFileSync(path.join(dir, 'cordis.patch.yml'), 'utf8');
    expect(text).toContain('# 组合行（面板行级开关可改写 disabled）');
    expect(text).toContain('id: expr-row');
    expect(text).toContain('!!js ctx.enabled');
  });

  it('未声明 patch 层拒绝', () => {
    const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-row-empty-'));
    try {
      expect(setPluginBundleRowDisabled(emptyDir, 'x', true)).toEqual({ ok: false, error: 'bundle-patch-not-found' });
    } finally {
      fs.rmSync(emptyDir, { recursive: true, force: true });
    }
  });
});
