/**
 * @jest-environment node
 */
/**
 * cordisBaseBundlePatch 用例：patch 行解析（insert/id/name/config/disabled 透传）。
 *
 * `!!js` 表达式不在此求值：标记对象原样保留，求值归 Loader 官方语义
 * （条目 fiber 的 cordis ctx 上 `with (ctx) eval`）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { isCordisJsExprMarker, readBundlePatchRowsFromDir } from '../cordisBaseBundlePatch';

/** 写临时 patch 数据源（官方 bundle 包形态：根 cordis.patch.yml） */
function makePackageDir(yml: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-base-patch-'));
  fs.writeFileSync(path.join(dir, 'cordis.patch.yml'), yml, 'utf8');
  return dir;
}

describe('cordisBaseBundlePatch', () => {
  it('解析 insert 行：id/name/config 透传', () => {
    const dir = makePackageDir([
      '- insert:',
      '    - id: llm',
      "      name: '@deepseek-ai/dsh-llm'",
      '    - id: agent-default-model',
      "      name: '@deepseek-ai/dsh-agent-default-model'",
      '      config:',
      '        provider: deepseek-official',
      '        model: deepseek-flash',
    ].join('\n'));
    const rows = readBundlePatchRowsFromDir(dir);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({ id: 'llm', name: '@deepseek-ai/dsh-llm' });
    expect(rows[1]?.config).toEqual({ provider: 'deepseek-official', model: 'deepseek-flash' });
  });

  it('disabled: !!js 保留为表达式标记（求值归 Loader）', () => {
    const dir = makePackageDir([
      '- insert:',
      '    - id: plugin-manager',
      "      name: '@deepseek-ai/dsh-plugin-manager'",
      '      disabled: !!js "!ctx.get(\'profileContext\')"',
      '    - id: tool-plugin-manager',
      "      name: '@deepseek-ai/dsh-plugin-manager/tools'",
      '      disabled: true',
    ].join('\n'));
    const rows = readBundlePatchRowsFromDir(dir);
    expect(isCordisJsExprMarker(rows[0]?.disabled)).toBe(true);
    expect(rows[0]?.disabled).toEqual({ __jsExpr: "!ctx.get('profileContext')" });
    expect(rows[1]?.disabled).toBe(true);
  });

  it('config 内 !!js 表达式同样保留为标记（如 dshHomePath 调用）', () => {
    const dir = makePackageDir([
      '- insert:',
      '    - id: session-persistence-jsonl',
      "      name: '@deepseek-ai/dsh-session-persistence-jsonl'",
      '      config:',
      '        root: !!js dshHomePath(\'sessions\')',
    ].join('\n'));
    const rows = readBundlePatchRowsFromDir(dir);
    expect(rows[0]?.config).toEqual({ root: { __jsExpr: "dshHomePath('sessions')" } });
  });

  it('包目录缺失 patch 文件或 id/name 缺行时安全跳过', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-base-empty-'));
    expect(readBundlePatchRowsFromDir(dir)).toEqual([]);
    const bad = makePackageDir(['- insert:', '    - id: only-id'].join('\n'));
    expect(readBundlePatchRowsFromDir(bad)).toEqual([]);
  });

  it('patch 文档根节点不是数组或 insert 非数组时安全返回空集', () => {
    const scalar = makePackageDir('version: 1\n');
    expect(readBundlePatchRowsFromDir(scalar)).toEqual([]);
    const mapping = makePackageDir('insert:\n  - id: foo\n    name: bar\n');
    expect(readBundlePatchRowsFromDir(mapping)).toEqual([]);
    const badInsert = makePackageDir(['- insert: 1', '- insert: null'].join('\n'));
    expect(readBundlePatchRowsFromDir(badInsert)).toEqual([]);
    const mixedEntries = makePackageDir(['- insert:', '    - null', '    - 1', '    - id: ok', '      name: ./lib/index.js'].join('\n'));
    expect(readBundlePatchRowsFromDir(mixedEntries)).toEqual([{ id: 'ok', name: './lib/index.js' }]);
  });
});
