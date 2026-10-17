import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  buildConflictReadFooter,
  expandContentTokens,
  parseConflictUri,
  readConflictUri,
  readConflictsSelector,
  recoverConflictUriPrefix,
  renderConflictRegion,
  spliceConflict,
  splitConflictsSelector,
  writeConflictUri,
} from './ideConflictUriCore';
import {
  clearConflictHistoriesForTests,
  getConflictHistory,
  type ConflictEntry,
} from './ideConflictHistoryCore';
import { scanConflictLines } from './ideConflictDetectCore';

// info 登记一个 diff3 冲突块并返回登记项
function registerDiff3(): ConflictEntry {
  const history = getConflictHistory('t1');
  return history.register('/repo/a.ts', [
    {
      startLine: 10,
      baseLine: 12,
      separatorLine: 14,
      endLine: 16,
      oursLabel: 'HEAD',
      baseLabel: 'base',
      theirsLabel: 'feature',
      oursLines: ['o'],
      baseLines: ['b'],
      theirsLines: ['t'],
    },
  ])[0];
}

describe('parseConflictUri', () => {
  it('解析裸块 / 单侧 / 通配', () => {
    expect(parseConflictUri('conflict://3')).toEqual({ id: 3, scope: undefined });
    expect(parseConflictUri('conflict://3/ours')).toEqual({ id: 3, scope: 'ours' });
    expect(parseConflictUri('conflict://*')).toEqual({ id: '*' });
  });

  it('非 conflict scheme 返回 null', () => {
    expect(parseConflictUri('cfg://x')).toBeNull();
  });

  it('非法 id / 非法 scope / 通配带 scope 抛错', () => {
    expect(() => parseConflictUri('conflict://abc')).toThrow();
    expect(() => parseConflictUri('conflict://3/side')).toThrow();
    expect(() => parseConflictUri('conflict://*/ours')).toThrow();
  });
});

describe('renderConflictRegion', () => {
  it('裸渲染含全部标记与三侧正文', () => {
    const entry = registerDiff3();
    const region = renderConflictRegion(entry, undefined);
    expect(region.startLine).toBe(10);
    expect(region.lines).toEqual([
      '<<<<<<< HEAD',
      'o',
      '||||||| base',
      'b',
      '=======',
      't',
      '>>>>>>> feature',
    ]);
  });

  it('单侧渲染只含该侧正文，起始行号 = 段标记下一行', () => {
    const entry = registerDiff3();
    expect(renderConflictRegion(entry, 'ours')).toEqual({ lines: ['o'], startLine: 11 });
    expect(renderConflictRegion(entry, 'theirs')).toEqual({ lines: ['t'], startLine: 15 });
    expect(renderConflictRegion(entry, 'base')).toEqual({ lines: ['b'], startLine: 13 });
  });

  it('2-way 冲突渲染 /base 抛错', () => {
    const history = getConflictHistory('t2');
    const entry = history.register('/repo/b.ts', [
      { startLine: 1, separatorLine: 3, endLine: 5, oursLines: ['o'], theirsLines: ['t'] },
    ])[0];
    expect(() => renderConflictRegion(entry, 'base')).toThrow();
  });
});

describe('readConflictUri', () => {
  beforeEach(() => {
    clearConflictHistoriesForTests();
  });

  it('读裸块返回整块标记文本与起始行号', () => {
    registerDiff3();
    const region = readConflictUri('t1', 'conflict://1');
    expect(region.startLine).toBe(10);
    expect(region.absolutePath).toBe('/repo/a.ts');
    expect(region.text).toContain('<<<<<<< HEAD');
    expect(region.text).toContain('>>>>>>> feature');
  });

  it('读单侧返回该侧正文', () => {
    registerDiff3();
    expect(readConflictUri('t1', 'conflict://1/ours').text).toBe('o');
  });

  it('conflict://* 读抛错（写专用）', () => {
    registerDiff3();
    expect(() => readConflictUri('t1', 'conflict://*')).toThrow();
  });

  it('未知 id 抛错', () => {
    registerDiff3();
    expect(() => readConflictUri('t1', 'conflict://99')).toThrow();
  });
});

describe('splitConflictsSelector', () => {
  it('剥离尾部 :conflicts 选择器', () => {
    expect(splitConflictsSelector('src/a.ts:conflicts')).toEqual({ filePath: 'src/a.ts', conflicts: true });
    expect(splitConflictsSelector('src/a.ts')).toEqual({ filePath: 'src/a.ts', conflicts: false });
  });
});

describe('冲突读后处理（:conflicts 选择器 + read footer）', () => {
  let dir = '';

  beforeEach(() => {
    clearConflictHistoriesForTests();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-conflict-uri-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('readConflictsSelector 扫描登记并输出紧凑索引', async () => {
    const file = path.join(dir, 'a.ts');
    fs.writeFileSync(file, ['<<<<<<< HEAD', 'o', '=======', 't', '>>>>>>> y'].join('\n'), 'utf-8');
    const summary = await readConflictsSelector('t-rc', file, 'a.ts');
    expect(summary).toContain('1 unresolved conflict');
    expect(summary).toContain('#1  L1-5');
    // info 登记后 conflict://1 可读
    expect(readConflictUri('t-rc', 'conflict://1').text).toContain('<<<<<<< HEAD');
  });

  it('buildConflictReadFooter 无冲突返回空串，有冲突返回警告并登记', async () => {
    const clean = path.join(dir, 'clean.ts');
    fs.writeFileSync(clean, 'const x = 1;\n', 'utf-8');
    expect(await buildConflictReadFooter('t-f', clean)).toBe('');

    const dirty = path.join(dir, 'dirty.ts');
    fs.writeFileSync(dirty, ['x', '<<<<<<< HEAD', 'o', '=======', 't', '>>>>>>> y', 'z'].join('\n'), 'utf-8');
    const footer = await buildConflictReadFooter('t-f', dirty);
    expect(footer).toContain('⚠ 1 unresolved conflict');
    expect(footer).toContain('#1');
  });

  it('buildConflictReadFooter 不可读路径静默返回空串（永不抛）', async () => {
    expect(await buildConflictReadFooter('t-f', path.join(dir, 'missing.ts'))).toBe('');
  });
});

describe('expandContentTokens', () => {
  // info 注册一个 diff3 块
  function diff3Entry(): ConflictEntry {
    return getConflictHistory('tx').register('/repo/a.ts', [
      {
        startLine: 1,
        baseLine: 3,
        separatorLine: 5,
        endLine: 7,
        oursLines: ['o1', 'o2'],
        baseLines: ['b1'],
        theirsLines: ['t1'],
      },
    ])[0];
  }

  it('@ours/@theirs/@both 展开为对应段正文', () => {
    const entry = diff3Entry();
    expect(expandContentTokens('@ours', entry)).toBe('o1\no2');
    expect(expandContentTokens('@theirs', entry)).toBe('t1');
    expect(expandContentTokens('@base', entry)).toBe('b1');
    expect(expandContentTokens('@both', entry)).toBe('o1\no2\nt1');
  });

  it('非 token 行原样保留', () => {
    const entry = diff3Entry();
    expect(expandContentTokens('// keep\n@ours', entry)).toBe('// keep\no1\no2');
  });

  it('@base 在 2-way 冲突抛错', () => {
    const entry = getConflictHistory('ty').register('/repo/b.ts', [
      { startLine: 1, separatorLine: 3, endLine: 5, oursLines: ['o'], theirsLines: ['t'] },
    ])[0];
    expect(() => expandContentTokens('@base', entry)).toThrow();
  });
});

describe('spliceConflict', () => {
  function entryAt(startLine: number, endLine: number): ConflictEntry {
    return getConflictHistory('ts').register('/repo/a.ts', [
      {
        startLine,
        separatorLine: startLine + 2,
        endLine,
        oursLabel: 'H',
        theirsLabel: 'y',
        oursLines: ['o'],
        theirsLines: ['t'],
      },
    ])[0];
  }

  it('替换标记块且块外行保留', () => {
    const text = ['pre', '<<<<<<< H', 'o', '=======', 't', '>>>>>>> y', 'post'].join('\n');
    const entry = entryAt(2, 6);
    const spliced = spliceConflict(text, entry, 'resolved');
    expect(spliced.text).toBe(['pre', 'resolved', 'post'].join('\n'));
  });

  it('CRLF 保真：splice 后行还原 \\r', () => {
    const text = ['pre', '<<<<<<< H', 'o', '=======', 't', '>>>>>>> y', 'post'].join('\r\n');
    const entry = entryAt(2, 6);
    const spliced = spliceConflict(text, entry, 'resolved');
    expect(spliced.text).toBe(['pre', 'resolved', 'post'].join('\r\n'));
  });

  it('边界回声裁剪：与相邻上下文重复的多行被丢弃', () => {
    const text = ['ctxA', 'ctxB', '<<<<<<< H', 'o', '=======', 't', '>>>>>>> y', 'ctxC', 'ctxD'].join('\n');
    const entry = entryAt(3, 7);
    const spliced = spliceConflict(text, entry, 'ctxA\nctxB\nnewline\nctxC\nctxD');
    expect(spliced.text).toBe(['ctxA', 'ctxB', 'newline', 'ctxC', 'ctxD'].join('\n'));
    expect(spliced.trimmedLeading).toBe(2);
    expect(spliced.trimmedTrailing).toBe(2);
  });

  it('块被外部改动定位失败抛错', () => {
    const text = ['<<<<<<< H', 'CHANGED', '=======', 't', '>>>>>>> y'].join('\n');
    const entry = entryAt(1, 5);
    expect(() => spliceConflict(text, entry, 'x')).toThrow();
  });
});

describe('writeConflictUri', () => {
  let dir = '';

  beforeEach(() => {
    clearConflictHistoriesForTests();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-conflict-write-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  // info 写一个含单块冲突的文件并登记
  function seed(threadId: string, name: string, body: string[]): { file: string; entry: ConflictEntry } {
    const file = path.join(dir, name);
    fs.writeFileSync(file, body.join('\n'), 'utf-8');
    const block = scanConflictLines(body, 1)[0];
    const entry = getConflictHistory(threadId).register(file, [block])[0];
    return { file, entry };
  }

  it('单块 @ours 写：替换标记块并落盘，块外行保留', async () => {
    const body = ['pre', '<<<<<<< HEAD', 'o', '=======', 't', '>>>>>>> y', 'post'];
    const { file } = seed('t1', 'a.ts', body);
    const result = await writeConflictUri('t1', 'conflict://1', '@ours');
    expect(fs.readFileSync(file, 'utf-8')).toBe(['pre', 'o', 'post'].join('\n'));
    expect(result.text).toContain('#1');
    expect(result.resolvedPath).toBe(file);
  });

  it('scoped URI（/ours）写拒绝', async () => {
    const { entry } = seed('t2', 'b.ts', ['<<<<<<< H', 'o', '=======', 't', '>>>>>>> y']);
    await expect(writeConflictUri('t2', `conflict://${entry.id}/ours`, 'x')).rejects.toThrow();
  });

  it('统一模式 * 批量解析同文件多块', async () => {
    const body = [
      '<<<<<<< H',
      'o1',
      '=======',
      't1',
      '>>>>>>> y',
      'keep',
      '<<<<<<< H',
      'o2',
      '=======',
      't2',
      '>>>>>>> y',
    ];
    const file = path.join(dir, 'c.ts');
    fs.writeFileSync(file, body.join('\n'), 'utf-8');
    const blocks = scanConflictLines(body, 1);
    getConflictHistory('t3').register(file, blocks);
    const result = await writeConflictUri('t3', 'conflict://*', '@theirs');
    expect(fs.readFileSync(file, 'utf-8')).toBe(['t1', 'keep', 't2'].join('\n'));
    expect(result.text).toContain('2');
  });

  it('per-id 指令模式：1: @ours / 2: @theirs', async () => {
    const body = [
      '<<<<<<< H',
      'o1',
      '=======',
      't1',
      '>>>>>>> y',
      'keep',
      '<<<<<<< H',
      'o2',
      '=======',
      't2',
      '>>>>>>> y',
    ];
    const file = path.join(dir, 'd.ts');
    fs.writeFileSync(file, body.join('\n'), 'utf-8');
    const blocks = scanConflictLines(body, 1);
    const entries = getConflictHistory('t4').register(file, blocks);
    const result = await writeConflictUri('t4', 'conflict://*', `${entries[0].id}: @ours\n${entries[1].id}: @theirs`);
    expect(fs.readFileSync(file, 'utf-8')).toBe(['o1', 'keep', 't2'].join('\n'));
    expect(result.text).toContain('2');
  });

  it('@base 无基段：单块写抛错', async () => {
    seed('t5', 'e.ts', ['<<<<<<< H', 'o', '=======', 't', '>>>>>>> y']);
    await expect(writeConflictUri('t5', 'conflict://1', '@base')).rejects.toThrow();
  });
});

describe('recoverConflictUriPrefix', () => {
  it('剥离 <file>:conflict://N 前缀并附说明', () => {
    const recovered = recoverConflictUriPrefix('src/a.ts:conflict://3');
    expect(recovered.path).toBe('conflict://3');
    expect(recovered.note).toContain('conflict://3');
  });

  it('非前缀输入原样返回', () => {
    expect(recoverConflictUriPrefix('conflict://3')).toEqual({ path: 'conflict://3' });
  });
});
