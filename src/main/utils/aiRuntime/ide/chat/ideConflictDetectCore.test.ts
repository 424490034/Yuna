import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  formatConflictSummary,
  formatConflictWarning,
  scanConflictLines,
  scanFileForConflicts,
} from './ideConflictDetectCore';
import type { ConflictEntry } from './ideConflictHistoryCore';

// info 构造登记项（id + 路径 + 冲突块）
function makeEntry(overrides: Partial<ConflictEntry> = {}): ConflictEntry {
  return {
    id: 1,
    absolutePath: '/repo/a.ts',
    startLine: 42,
    separatorLine: 44,
    endLine: 46,
    oursLabel: 'HEAD',
    theirsLabel: 'feature',
    oursLines: ['o'],
    theirsLines: ['t'],
    ...overrides,
  };
}

describe('scanConflictLines', () => {
  it('解析标准 3 段块（ours + separator + theirs）', () => {
    const lines = ['<<<<<<< HEAD', 'ours1', 'ours2', '=======', 'theirs1', '>>>>>>> feature'];
    const blocks = scanConflictLines(lines, 1);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({
      startLine: 1,
      separatorLine: 4,
      endLine: 6,
      oursLabel: 'HEAD',
      theirsLabel: 'feature',
      oursLines: ['ours1', 'ours2'],
      theirsLines: ['theirs1'],
    });
    expect(blocks[0].baseLines).toBeUndefined();
  });

  it('解析 diff3 基段（||||||| 基段）', () => {
    const lines = ['<<<<<<< HEAD', 'o', '||||||| base', 'b', '=======', 't', '>>>>>>> x'];
    const blocks = scanConflictLines(lines, 1);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({
      startLine: 1,
      baseLine: 3,
      baseLabel: 'base',
      baseLines: ['b'],
      separatorLine: 5,
      endLine: 7,
    });
  });

  it('标记独占行时 label 缺省（undefined）', () => {
    const lines = ['<<<<<<<', 'o', '=======', 't', '>>>>>>>'];
    const blocks = scanConflictLines(lines, 1);
    expect(blocks[0].oursLabel).toBeUndefined();
    expect(blocks[0].theirsLabel).toBeUndefined();
  });

  it('缩进标记不匹配（必须列 0）', () => {
    const lines = ['  <<<<<<< HEAD', 'o', '=======', 't', '>>>>>>> x'];
    expect(scanConflictLines(lines, 1)).toHaveLength(0);
  });

  it('<<<<<<<x（无单空格分隔）不匹配', () => {
    const lines = ['<<<<<<<x', 'o', '=======', 't', '>>>>>>> x'];
    expect(scanConflictLines(lines, 1)).toHaveLength(0);
  });

  it('分隔符必须独占行（======= 后跟内容不匹配）', () => {
    const lines = ['<<<<<<< HEAD', 'o', '======= x', 't', '>>>>>>> x'];
    expect(scanConflictLines(lines, 1)).toHaveLength(0);
  });

  it('未闭合块丢弃（缺 closer）', () => {
    const lines = ['<<<<<<< HEAD', 'o', '=======', 't'];
    expect(scanConflictLines(lines, 1)).toHaveLength(0);
  });

  it('CRLF 归一：标记可识别且段正文去尾 \\r', () => {
    const lines = ['<<<<<<< HEAD\r', 'o1\r', '=======\r', 't1\r', '>>>>>>> x\r'];
    const blocks = scanConflictLines(lines, 1);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].oursLines).toEqual(['o1']);
    expect(blocks[0].theirsLines).toEqual(['t1']);
  });

  it('多块按序返回且行号随 firstLineNumber 偏移', () => {
    const lines = [
      '<<<<<<< A',
      'o1',
      '=======',
      't1',
      '>>>>>>> A',
      'keep',
      '<<<<<<< B',
      'o2',
      '=======',
      't2',
      '>>>>>>> B',
    ];
    const blocks = scanConflictLines(lines, 100);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toMatchObject({ startLine: 100, endLine: 104 });
    expect(blocks[1]).toMatchObject({ startLine: 106, endLine: 110 });
  });

  it('空段正文合法（ours 或 theirs 为空）', () => {
    const lines = ['<<<<<<< A', '=======', '>>>>>>> B'];
    const blocks = scanConflictLines(lines, 1);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].oursLines).toEqual([]);
    expect(blocks[0].theirsLines).toEqual([]);
  });
});

describe('formatConflictWarning', () => {
  it('无条目返回空串', () => {
    expect(formatConflictWarning([])).toBe('');
  });

  it('含条目时输出警告头 + 块清单（id 与行号范围）', () => {
    const out = formatConflictWarning([makeEntry()]);
    expect(out).toContain('⚠');
    expect(out).toContain('#1');
    expect(out).toContain('L42-46');
    expect(out).toContain('<<< ours');
    expect(out).toContain('>>> theirs');
  });

  it('窗口部分命中时提示可见数与总数', () => {
    const out = formatConflictWarning([makeEntry()], { totalInFile: 3, displayPath: 'a.ts' });
    expect(out).toContain('1 of 3');
    expect(out).toContain('a.ts:conflicts');
  });
});

describe('formatConflictSummary', () => {
  it('输出紧凑索引（#N L_a-L_b）与三向标注', () => {
    const out = formatConflictSummary(
      [makeEntry({ id: 1 }), makeEntry({ id: 2, startLine: 80, endLine: 88, baseLine: 82, baseLines: ['b'] })],
      { displayPath: 'a.ts' },
    );
    expect(out).toContain('2 unresolved conflicts in a.ts');
    expect(out).toContain('#1  L42-46');
    expect(out).toContain('#2  L80-88  (3-way)');
  });

  it('空列表输出 0', () => {
    const out = formatConflictSummary([], { displayPath: 'a.ts' });
    expect(out).toContain('0 unresolved');
  });
});

describe('scanFileForConflicts', () => {
  let dir = '';

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-conflict-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('整文件扫描返回完整块', async () => {
    const file = path.join(dir, 'a.ts');
    fs.writeFileSync(file, ['x', '<<<<<<< HEAD', 'o', '=======', 't', '>>>>>>> y', 'z'].join('\n'), 'utf-8');
    const result = await scanFileForConflicts(file);
    expect(result.scanTruncated).toBe(false);
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0]).toMatchObject({ startLine: 2, endLine: 6 });
  });

  it('超字节上限截断并标记 scanTruncated', async () => {
    const file = path.join(dir, 'b.ts');
    fs.writeFileSync(file, ['<<<<<<< HEAD', 'o', '=======', 't', '>>>>>>> y'].join('\n'), 'utf-8');
    const result = await scanFileForConflicts(file, { maxBytes: 10 });
    expect(result.scanTruncated).toBe(true);
    // info 截断前缀不含闭合块 → 丢弃
    expect(result.blocks).toHaveLength(0);
  });
});
