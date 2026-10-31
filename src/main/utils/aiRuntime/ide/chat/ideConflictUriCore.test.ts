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
import { editStoreBucket, editStoreFor, registerEditSnapshot } from './tools/editIntegration';

/** diff3 冲突块（登记与渲染共用） */
const DIFF3_BODY = ['<<<<<<< HEAD', 'o', '||||||| base', 'b', '=======', 't', '>>>>>>> feature'];

/** 2-way 冲突块 */
const TWOWAY_BODY = ['<<<<<<< H', 'o', '=======', 't', '>>>>>>> y'];

/** 双块文件（两块 2-way 冲突，中间隔一行） */
const TWO_BLOCK_BODY = [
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

// info 创建临时目录内的冲突文件（内容 = 指定行数组）
function writeConflictFile(dir: string, name: string, body: string[]): string {
  const file = path.join(dir, name);
  fs.writeFileSync(file, body.join('\n'), 'utf-8');
  return file;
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

describe('readConflictUri（读前对账）', () => {
  let dir = '';

  beforeEach(() => {
    clearConflictHistoriesForTests();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-conflict-read-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  // info 落一个 diff3 块文件并登记，返回文件路径
  function seedDiff3(name = 'a.ts'): string {
    const file = writeConflictFile(dir, name, DIFF3_BODY);
    getConflictHistory('t1').register(file, scanConflictLines(DIFF3_BODY, 1));
    return file;
  }

  it('读裸块返回整块标记文本与起始行号', async () => {
    const file = seedDiff3();
    const region = await readConflictUri('t1', 'conflict://1');
    expect(region.startLine).toBe(1);
    expect(region.absolutePath).toBe(file);
    expect(region.text).toContain('<<<<<<< HEAD');
    expect(region.text).toContain('>>>>>>> feature');
  });

  it('读单侧返回该侧正文', async () => {
    seedDiff3();
    expect((await readConflictUri('t1', 'conflict://1/ours')).text).toBe('o');
  });

  it('conflict://* 读抛错（写专用）', async () => {
    seedDiff3();
    await expect(readConflictUri('t1', 'conflict://*')).rejects.toThrow();
  });

  it('未知 id 抛错并附 Registered 按文件清单', async () => {
    seedDiff3('listed.ts');
    await expect(readConflictUri('t1', 'conflict://99')).rejects.toThrow(/Registered: #1 in .*listed\.ts/);
  });

  it('无任何登记时诊断为 No conflicts are registered', async () => {
    await expect(readConflictUri('t-empty', 'conflict://7')).rejects.toThrow(/No conflicts are registered/);
  });

  it('读前对账：上方插入行导致的行号漂移跟随（id 不变）', async () => {
    const file = seedDiff3();
    fs.writeFileSync(file, ['const a = 1;', 'const b = 2;', ...DIFF3_BODY].join('\n'), 'utf-8');
    const region = await readConflictUri('t1', 'conflict://1');
    // info 漂移后起始行 1→3，id 仍为 1（读前对账刷新登记行号）
    expect(region.startLine).toBe(3);
    expect(getConflictHistory('t1').get(1)?.endLine).toBe(9);
  });

  it('读前对账：块被移除后读该 id 报 not found（登记已退役）', async () => {
    const file = seedDiff3();
    fs.writeFileSync(file, 'const a = 1;\n', 'utf-8');
    await expect(readConflictUri('t1', 'conflict://1')).rejects.toThrow(/not found/);
  });

  it('读前对账：文件被删除后读该 id 报 not found', async () => {
    const file = seedDiff3('deleted.ts');
    fs.rmSync(file);
    await expect(readConflictUri('t1', 'conflict://1')).rejects.toThrow(/not found/);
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
    expect((await readConflictUri('t-rc', 'conflict://1')).text).toContain('<<<<<<< HEAD');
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

describe('writeConflictUri（写前对账 + 剥离 + 指令守卫 + 副作用链）', () => {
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
    const file = writeConflictFile(dir, name, body);
    const block = scanConflictLines(body, 1)[0];
    const entry = getConflictHistory(threadId).register(file, [block])[0];
    return { file, entry };
  }

  it('单块 @ours 写：替换标记块并落盘，块外行保留', async () => {
    const body = ['pre', '<<<<<<< HEAD', 'o', '=======', 't', '>>>>>>> y', 'post'];
    const { file } = seed('t1', 'a.ts', body);
    const result = await writeConflictUri({ threadId: 't1', rawHref: 'conflict://1', content: '@ours' });
    expect(fs.readFileSync(file, 'utf-8')).toBe(['pre', 'o', 'post'].join('\n'));
    expect(result.text).toContain('#1');
    expect(result.resolvedPath).toBe(file);
    expect(result.isError).toBeUndefined();
  });

  it('scoped URI（/ours）写拒绝', async () => {
    const { entry } = seed('t2', 'b.ts', TWOWAY_BODY);
    await expect(
      writeConflictUri({ threadId: 't2', rawHref: `conflict://${entry.id}/ours`, content: 'x' }),
    ).rejects.toThrow();
  });

  it('写前对账：目标块被外部改动 → not found（不按旧行号错拼）', async () => {
    const { file, entry } = seed('t3', 'c.ts', TWOWAY_BODY);
    fs.writeFileSync(file, ['<<<<<<< H', 'CHANGED', '=======', 't', '>>>>>>> y'].join('\n'), 'utf-8');
    await expect(
      writeConflictUri({ threadId: 't3', rawHref: `conflict://${entry.id}`, content: 'x' }),
    ).rejects.toThrow(/not found/);
    // info 拒绝写回，文件保持外部改动后的状态
    expect(fs.readFileSync(file, 'utf-8')).toContain('CHANGED');
  });

  it('写前剥离 hashline 快照头并附 STRIPPED_NOTE 回执', async () => {
    const body = ['pre', '<<<<<<< HEAD', 'o', '=======', 't', '>>>>>>> y', 'post'];
    const { file } = seed('t4', 'd.ts', body);
    const result = await writeConflictUri({
      threadId: 't4',
      rawHref: 'conflict://1',
      content: '[d.ts#AB12]\n@ours',
    });
    // info 快照头是展示产物，不进落盘内容
    expect(fs.readFileSync(file, 'utf-8')).toBe(['pre', 'o', 'post'].join('\n'));
    expect(result.text).toContain('auto-stripped hashline display prefixes');
  });

  it('统一模式 * 批量解析同文件多块 + 每文件计数', async () => {
    const file = writeConflictFile(dir, 'e.ts', TWO_BLOCK_BODY);
    getConflictHistory('t5').register(file, scanConflictLines(TWO_BLOCK_BODY, 1));
    const result = await writeConflictUri({ threadId: 't5', rawHref: 'conflict://*', content: '@theirs' });
    expect(fs.readFileSync(file, 'utf-8')).toBe(['t1', 'keep', 't2'].join('\n'));
    expect(result.text).toContain('Resolved 2 conflicts across 1 file:');
    expect(result.text).toContain(`${file}: 2 conflicts`);
    // info 批量回执逐文件携带写后快照提示段（缩进两级）
    expect(result.text).toMatch(/\n {2}\[[^\]\n]+#[0-9A-Fa-f]{4}\]/);
    expect(result.isError).toBeUndefined();
  });

  it('per-id 指令模式：1: @ours / 2: @theirs', async () => {
    const file = writeConflictFile(dir, 'f.ts', TWO_BLOCK_BODY);
    const entries = getConflictHistory('t6').register(file, scanConflictLines(TWO_BLOCK_BODY, 1));
    const result = await writeConflictUri({
      threadId: 't6',
      rawHref: 'conflict://*',
      content: `${entries[0].id}: @ours\n${entries[1].id}: @theirs`,
    });
    expect(fs.readFileSync(file, 'utf-8')).toBe(['o1', 'keep', 't2'].join('\n'));
    expect(result.text).toContain('2');
  });

  it('per-id 指令容忍复制的行号展示前缀（40:1: @ours）', async () => {
    const file = writeConflictFile(dir, 'g.ts', TWO_BLOCK_BODY);
    const entries = getConflictHistory('t7').register(file, scanConflictLines(TWO_BLOCK_BODY, 1));
    const result = await writeConflictUri({
      threadId: 't7',
      rawHref: 'conflict://*',
      content: `40:${entries[0].id}: @ours\n41:${entries[1].id}: @theirs`,
    });
    expect(fs.readFileSync(file, 'utf-8')).toBe(['o1', 'keep', 't2'].join('\n'));
    expect(result.isError).toBeUndefined();
  });

  it('字面量 per-id 块守卫：非 token 取值报错且文件不动', async () => {
    const file = writeConflictFile(dir, 'h.ts', TWO_BLOCK_BODY);
    const entries = getConflictHistory('t8').register(file, scanConflictLines(TWO_BLOCK_BODY, 1));
    const literal = `${entries[0].id}: resolved one\n${entries[1].id}: resolved two`;
    await expect(
      writeConflictUri({ threadId: 't8', rawHref: 'conflict://*', content: literal }),
    ).rejects.toThrow(/per-id block/);
    // info 守卫拦下后不得退化成统一 bulk（否则指令文本被糊进每个冲突块）
    expect(fs.readFileSync(file, 'utf-8')).toBe(TWO_BLOCK_BODY.join('\n'));
  });

  it('批量：directive 只覆盖部分 id 时提示剩余登记', async () => {
    const file = writeConflictFile(dir, 'i.ts', TWO_BLOCK_BODY);
    const entries = getConflictHistory('t9').register(file, scanConflictLines(TWO_BLOCK_BODY, 1));
    const result = await writeConflictUri({
      threadId: 't9',
      rawHref: 'conflict://*',
      content: `${entries[0].id}: @ours`,
    });
    expect(result.text).toContain('unlisted conflict');
    expect(result.text).toContain(`#${entries[1].id}`);
    // info 未列入指令的块保持登记与文件原状
    expect(getConflictHistory('t9').get(entries[1].id)).not.toBeUndefined();
    expect(fs.readFileSync(file, 'utf-8')).toContain('t2');
  });

  it('批量：部分失败 isError 置位，失败文件保持完整可重试', async () => {
    const diff3 = writeConflictFile(dir, 'ok.ts', DIFF3_BODY);
    const twoWay = writeConflictFile(dir, 'bad.ts', TWOWAY_BODY);
    getConflictHistory('t10').register(diff3, scanConflictLines(DIFF3_BODY, 1));
    const badEntry = getConflictHistory('t10').register(twoWay, scanConflictLines(TWOWAY_BODY, 1))[0];
    // info @base 在 2-way 冲突上必然失败 → ok.ts 成功、bad.ts 整文件不写
    const result = await writeConflictUri({ threadId: 't10', rawHref: 'conflict://*', content: '@base' });
    expect(result.isError).toBe(true);
    expect(result.text).toContain('Failed to resolve 1 file');
    expect(fs.readFileSync(twoWay, 'utf-8')).toBe(TWOWAY_BODY.join('\n'));
    expect(getConflictHistory('t10').get(badEntry.id)).not.toBeUndefined();
    expect(fs.readFileSync(diff3, 'utf-8')).toBe('b');
  });

  it('批量：全部失败时以摘要抛错', async () => {
    const { file } = seed('t11', 'only.ts', TWOWAY_BODY);
    await expect(writeConflictUri({ threadId: 't11', rawHref: 'conflict://*', content: '@base' })).rejects.toThrow(
      /Failed to resolve 1 file/,
    );
    expect(fs.readFileSync(file, 'utf-8')).toBe(TWOWAY_BODY.join('\n'));
  });

  it('写后副作用链：edit-store 失效 + 写后对账刷新剩余块行号', async () => {
    const file = writeConflictFile(dir, 'side.ts', TWO_BLOCK_BODY);
    const entries = getConflictHistory('t-side').register(file, scanConflictLines(TWO_BLOCK_BODY, 1));
    const store = editStoreFor(editStoreBucket('t-side', ''));
    registerEditSnapshot(store, file, '写前旧内容');
    expect(store.versions(file)).toHaveLength(1);

    const result = await writeConflictUri({ threadId: 't-side', rawHref: 'conflict://1', content: '@ours', cwd: '' });

    // info 写前快照失效后立即登记写后全文（唯一保留版本即写后内容）
    expect(store.versions(file)).toHaveLength(1);
    expect(store.versions(file)[0]?.text).toBe(
      ['o1', 'keep', '<<<<<<< H', 'o2', '=======', 't2', '>>>>>>> y'].join('\n'),
    );
    // info 回执携带写后快照提示段 [path#tag]（后续 edit 据此核对写后内容）
    expect(result.text).toMatch(/\n\[[^\]\n]+#[0-9A-Fa-f]{4}\]/);
    // info 写后重扫：剩余块行号 7→3（首块被替换后上移），id 不变
    expect(getConflictHistory('t-side').get(entries[1].id)?.startLine).toBe(3);
    expect(fs.readFileSync(file, 'utf-8')).toBe(['o1', 'keep', '<<<<<<< H', 'o2', '=======', 't2', '>>>>>>> y'].join('\n'));
  });

  it('中止信号：signal 已中止时写入拒绝', async () => {
    const { entry } = seed('t-sig', 'sig.ts', TWOWAY_BODY);
    const controller = new AbortController();
    controller.abort();
    await expect(
      writeConflictUri({
        threadId: 't-sig',
        rawHref: `conflict://${entry.id}`,
        content: '@ours',
        signal: controller.signal,
      }),
      // info 以中止错误透出（AbortError），而不是被吞成普通失败
    ).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('@base 无基段：单块写抛错', async () => {
    const { entry } = seed('t12', 'k.ts', TWOWAY_BODY);
    await expect(
      writeConflictUri({ threadId: 't12', rawHref: `conflict://${entry.id}`, content: '@base' }),
    ).rejects.toThrow();
  });

  it('越界编辑后重读的同形双登记：写后新旧两个 id 均不再可寻址', async () => {
    const file = writeConflictFile(dir, 'dup.ts', TWOWAY_BODY);
    const history = getConflictHistory('t-dup');
    const [stale] = history.register(file, scanConflictLines(TWOWAY_BODY, 1));
    // info 越界编辑把块下推 2 行，重读再次登记同内容块 → 形成同形双登记（旧 id 行号已过期）
    fs.writeFileSync(file, ['const a = 1;', 'const b = 2;', ...TWOWAY_BODY].join('\n'), 'utf-8');
    const [fresh] = history.register(file, scanConflictLines(['const a = 1;', 'const b = 2;', ...TWOWAY_BODY], 1));
    expect(fresh.id).not.toBe(stale.id);
    expect(history.entries()).toHaveLength(2);

    await writeConflictUri({ threadId: 't-dup', rawHref: `conflict://${fresh.id}`, content: '@ours' });

    // info 新鲜 id 解析后退役，过期 id 在写前对账/写后重扫时退役（过期同形块不残留）
    expect(history.get(fresh.id)).toBeUndefined();
    expect(history.get(stale.id)).toBeUndefined();
    expect(fs.readFileSync(file, 'utf-8')).toBe(['const a = 1;', 'const b = 2;', 'o'].join('\n'));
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
