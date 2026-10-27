/**
 * 词表登记核心单测
 *
 * 覆盖表清单源码解析与摘要登记回写两个纯函数；
 * 另校验真实源文件解析结果与运行时清单一致（单一事实来源）。
 *
 * @jest-environment node
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  applyTokenizerTableSha256,
  parseTokenizerTableEntriesFromSource,
} from '../tokenizerTableRegistryCore';
import { listTokenizerTableEntries } from '../tokenizerTableCore';

/** 仓库根目录（自测试目录向上 8 级） */
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..', '..', '..', '..', '..');

/** 词表资源核心源文件路径 */
const CORE_SOURCE_PATH = path.join(
  REPO_ROOT,
  'src',
  'main',
  'utils',
  'aiRuntime',
  'ide',
  'chat',
  'tokenizer',
  'tokenizerTableCore.ts',
);

/** 样例源文本（模拟词表资源核心的表清单结构） */
const SAMPLE_SOURCE = [
  '/** 头部注释 */',
  'const TOKENIZER_TABLE_ENTRIES: readonly TokenizerTableEntry[] = [',
  '  {',
  "    family: 'qwen',",
  "    fileName: 'qwen-tokenizer.json',",
  "    url: 'https://example.com/qwen/tokenizer.json',",
  "    sha256: 'aaaa1111bbbb2222cccc3333dddd4444eeee5555ffff6666aaaa7777bbbb8888',",
  '  },',
  '  {',
  "    family: 'glm',",
  "    fileName: 'glm-tokenizer.json',",
  "    url: 'https://example.com/glm/tokenizer.json',",
  "    sha256: '',",
  '  },',
  '];',
  '',
].join('\n');

describe('parseTokenizerTableEntriesFromSource · 表清单解析', () => {
  it('解析出全部条目且字段完整', () => {
    const entries = parseTokenizerTableEntriesFromSource(SAMPLE_SOURCE);
    expect(entries).toEqual([
      {
        family: 'qwen',
        fileName: 'qwen-tokenizer.json',
        url: 'https://example.com/qwen/tokenizer.json',
        sha256: 'aaaa1111bbbb2222cccc3333dddd4444eeee5555ffff6666aaaa7777bbbb8888',
      },
      {
        family: 'glm',
        fileName: 'glm-tokenizer.json',
        url: 'https://example.com/glm/tokenizer.json',
        sha256: '',
      },
    ]);
  });

  it('未登记摘要的条目解析为空串', () => {
    const entries = parseTokenizerTableEntriesFromSource(SAMPLE_SOURCE);
    expect(entries[1].sha256).toBe('');
  });

  it('无表清单的源文本返回空数组', () => {
    expect(parseTokenizerTableEntriesFromSource('const value = 1;\n')).toEqual([]);
  });

  it('真实源文件解析结果与运行时清单一致（单一事实来源）', () => {
    const source = readFileSync(CORE_SOURCE_PATH, 'utf8');
    expect(parseTokenizerTableEntriesFromSource(source)).toEqual(listTokenizerTableEntries());
  });
});

describe('applyTokenizerTableSha256 · 摘要登记回写', () => {
  it('为未登记摘要的条目回写实际值（生成内容断言）', () => {
    const actual = '1111222233334444555566667777888899990000aaaabbbbccccddddeeeeffff';
    const updated = applyTokenizerTableSha256(SAMPLE_SOURCE, 'glm', actual);
    expect(updated).toContain(`family: 'glm',`);
    expect(updated).toContain(`sha256: '${actual}',`);
    expect(updated).not.toContain("sha256: '',");
    // info 其他条目不受影响
    expect(updated).toContain('aaaa1111bbbb2222cccc3333dddd4444eeee5555ffff6666aaaa7777bbbb8888');
    // info 回写仅替换摘要值：条目其余内容逐字保留
    expect(updated.replace(`'${actual}'`, "''")).toBe(SAMPLE_SOURCE);
  });

  it('重复登记同一值时内容不变（幂等）', () => {
    const actual = '1111222233334444555566667777888899990000aaaabbbbccccddddeeeeffff';
    const once = applyTokenizerTableSha256(SAMPLE_SOURCE, 'glm', actual);
    expect(applyTokenizerTableSha256(once, 'glm', actual)).toBe(once);
  });

  it('非法摘要格式拒绝回写', () => {
    expect(() => applyTokenizerTableSha256(SAMPLE_SOURCE, 'glm', 'deadbeef')).toThrow();
  });

  it('未登记族拒绝回写', () => {
    const actual = '1111222233334444555566667777888899990000aaaabbbbccccddddeeeeffff';
    expect(() => applyTokenizerTableSha256(SAMPLE_SOURCE, 'kimi', actual)).toThrow();
  });
});
