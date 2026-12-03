/**
 * @jest-environment node
 */
/**
 * cordisBaseBundlePatch 用例：patch 行解析（insert/id/name/config/disabled 求值）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { readBundlePatchRowsFromDir } from '../cordisBaseBundlePatch';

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
    expect(rows[0]).toEqual({ id: 'llm', name: '@deepseek-ai/dsh-llm', disabled: false });
    expect(rows[1]?.config).toEqual({ provider: 'deepseek-official', model: 'deepseek-flash' });
  });

  it('disabled: !!js 表达式按受限 ctx 求值', () => {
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
    // info 本宿主已提供 profileContext（settings 桥依赖）：表达式求值为启用
    expect(rows[0]?.disabled).toBe(false);
    expect(rows[1]?.disabled).toBe(true);
  });

  it('包目录缺失 patch 文件或 id/name 缺行时安全跳过', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-base-empty-'));
    expect(readBundlePatchRowsFromDir(dir)).toEqual([]);
    const bad = makePackageDir(['- insert:', '    - id: only-id'].join('\n'));
    expect(readBundlePatchRowsFromDir(bad)).toEqual([]);
  });
});
