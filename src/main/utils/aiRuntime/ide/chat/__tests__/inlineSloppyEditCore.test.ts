/**
 * inlineSloppyEditCore 测试 — 内联 sloppy 载荷区域抽取 / 段落切分
 */
import {
  extractInlineSloppyEditPayloads,
  extractInlineSloppyRegions,
  splitSloppySections,
  stripInlineSloppyRegions,
} from '../inlineSloppyEditCore';

describe('extractInlineSloppyRegions', () => {
  it('以 *** End Patch 为显式散文明界', () => {
    const payload = '*** Edit File: src/a.ts\n*** Find\nold();\n*** Replace\nnew();';
    const text = `Before.\n${payload}\n*** End Patch\nAfter.`;
    const regions = extractInlineSloppyRegions(text);
    expect(regions).toHaveLength(1);
    expect(regions[0].payload).toBe(payload);
    const excised = text.slice(0, regions[0].start) + text.slice(regions[0].end);
    expect(excised).toBe('Before.\n*** End Patch\nAfter.');
  });

  it('无显式边界时区域延伸到文末', () => {
    const payload = '*** Edit File: src/a.ts\n*** Find\nold();\n*** Replace\nnew();';
    const text = `Before.\n${payload}`;
    const regions = extractInlineSloppyRegions(text);
    expect(regions).toHaveLength(1);
    expect(regions[0].payload).toBe(payload);
    expect(regions[0].end).toBe(text.length);
  });

  it('抽取互不相邻的区域且偏移为 UTF-16', () => {
    const first = '*** Edit File: a.ts\n*** Find\none();\n*** Replace\ntwo();';
    const second = '*** Edit File: b.ts\n*** Find\nred();\n*** Replace\nblue();';
    const prefix = 'Before 🦀.\n';
    const text = `${prefix}${first}\n*** End Patch\nBetween.\n${second}`;
    const regions = extractInlineSloppyRegions(text);
    expect(regions).toHaveLength(2);
    expect(regions[0].start).toBe(prefix.length);
    expect(regions[0].payload).toBe(first);
    expect(regions[1].payload).toBe(second);
  });

  it('忽略 Markdown 围栏内的载荷', () => {
    const text = ['```text', '*** Edit File: src/a.ts', '*** Find', 'old', '*** Replace', 'new', '```'].join('\n');
    expect(extractInlineSloppyRegions(text)).toHaveLength(0);
  });

  it('无路径开篇头的载荷不视为内联区域', () => {
    const text = 'prose\n*** Find\nold\n*** Replace\nnew';
    expect(extractInlineSloppyRegions(text)).toHaveLength(0);
  });

  it('无 *** 时快速返回空', () => {
    expect(extractInlineSloppyRegions('普通正文，没有载荷')).toHaveLength(0);
  });
});

describe('extractInlineSloppyEditPayloads / stripInlineSloppyRegions', () => {
  it('载荷去重保序', () => {
    const payload = '*** Edit File: a.ts\n*** Find\nx\n*** Replace\ny';
    const text = `${payload}\n*** End Patch\n${payload}`;
    expect(extractInlineSloppyEditPayloads(text)).toEqual([payload]);
  });

  it('切除全部区域保留其余正文', () => {
    const payload = '*** Edit File: a.ts\n*** Find\nx\n*** Replace\ny';
    const text = `head\n${payload}\n*** End Patch\ntail`;
    expect(stripInlineSloppyRegions(text)).toBe('head\n*** End Patch\ntail');
  });
});

describe('splitSloppySections', () => {
  it('按路径有序合并重复路径段落', () => {
    const sections = splitSloppySections(
      '*** Edit File: src/a.ts\n*** Find\none\n*** Replace\n1\n' +
        '*** Edit File: src/b.ts\n*** Find\ntwo\n*** Replace\n2\n' +
        '*** Edit File: src/a.ts\n*** Find\nthree\n*** Replace\n3',
    );
    expect(sections.map((s) => s.path)).toEqual(['src/a.ts', 'src/b.ts']);
    expect(sections[0].body.indexOf('three')).toBeGreaterThan(sections[0].body.indexOf('one'));
  });

  it('多文件 + 裸 all 段落', () => {
    const payload = [
      '*** edit file: src/config.ts',
      '*** find',
      'const timeout = 1000;',
      '*** replace',
      'const timeout = 5000;',
      '*** Edit File:',
      '*** Find',
      'const retries = 3;',
      '*** Replace',
      'const retries = 5;',
      '*** Edit File: src/catalog.ts all',
      '*** Find',
      'logger.debug(',
      '*** Replace',
      'logger.trace(',
    ].join('\n');
    const sections = splitSloppySections(payload);
    expect(sections.map((s) => s.path)).toEqual(['src/config.ts', 'src/catalog.ts']);
    expect(sections[1].body).toContain('«*');
  });

  it("接受 Begin Patch 信封并把引号路径 all 归一", () => {
    const sections = splitSloppySections(
      '*** Begin Patch\n*** Edit File: " all " all\n*** Find\nold\n*** Replace\nnew\n*** End Patch',
    );
    expect(sections).toHaveLength(1);
    expect(sections[0].path).toBe(' all ');
    expect(sections[0].body).toContain('«*');
  });

  it('无带路径开篇头返回空', () => {
    expect(splitSloppySections('*** Find\nold\n*** Replace\nnew')).toHaveLength(0);
    expect(splitSloppySections('*** Edit File:\n*** Find\nold')).toHaveLength(0);
  });
});
