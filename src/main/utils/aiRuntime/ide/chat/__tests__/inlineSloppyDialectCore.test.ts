/**
 * inlineSloppyDialectCore 测试 — 新 `@@:open` 方言内联区域抽取与段落判定。
 */
import {
  extractInlineDialectRegions,
  splitInlineDialectSections,
} from '../inlineSloppyDialectCore';
import {
  extractInlineSloppyEditPayloads,
  extractInlineSloppyRegions,
  stripInlineSloppyRegions,
} from '../inlineSloppyEditCore';

/** 最小可识别方言载荷（open + find + rep） */
const DIALECT_PAYLOAD = [
  '@@:open src/a.ts',
  '@@:find',
  'old();',
  '@@:rep',
  'new();',
].join('\n');

describe('splitInlineDialectSections', () => {
  it('识别带 find 与 rep 的单文件段落', () => {
    const sections = splitInlineDialectSections(DIALECT_PAYLOAD);
    expect(sections).toHaveLength(1);
    expect(sections[0].path).toBe('src/a.ts');
    expect(sections[0].body).toContain('@@:find');
  });

  it('多文件按开篇头切分并保留顺序', () => {
    const sections = splitInlineDialectSections(
      [
        '@@:open a.ts',
        '@@:find',
        'one',
        '@@:rep',
        '1',
        '@@:open b.ts',
        '@@:find',
        'two',
        '@@:repn',
        '2',
      ].join('\n'),
    );
    expect(sections.map((section) => section.path)).toEqual(['a.ts', 'b.ts']);
  });

  it('缺 find 或写入动作时不成形', () => {
    expect(splitInlineDialectSections('@@:open a.ts\n@@:find\nold')).toHaveLength(0);
    expect(splitInlineDialectSections('@@:open a.ts\n@@:rep\nnew')).toHaveLength(0);
  });

  it('缩进的行头不视为开篇头', () => {
    expect(splitInlineDialectSections('  @@:open a.ts\n@@:find\nold\n@@:rep\nnew')).toHaveLength(0);
  });
});

describe('extractInlineDialectRegions', () => {
  it('抽取散文中以 @@:open 开篇的载荷', () => {
    const text = `Before.\n${DIALECT_PAYLOAD}`;
    const regions = extractInlineDialectRegions(text);
    expect(regions).toHaveLength(1);
    expect(regions[0].payload).toBe(DIALECT_PAYLOAD);
    expect(regions[0].start).toBe('Before.\n'.length);
  });

  it('忽略 Markdown 围栏内的载荷', () => {
    const text = ['```text', DIALECT_PAYLOAD, '```'].join('\n');
    expect(extractInlineDialectRegions(text)).toHaveLength(0);
  });

  it('无 @@: 时快速返回空', () => {
    expect(extractInlineDialectRegions('普通正文，没有载荷')).toHaveLength(0);
  });

  it('多个载荷按下一个开篇头切分', () => {
    const second = DIALECT_PAYLOAD.replace('src/a.ts', 'src/b.ts');
    const text = `${DIALECT_PAYLOAD}\n${second}`;
    const regions = extractInlineDialectRegions(text);
    expect(regions).toHaveLength(2);
    expect(regions[1].payload).toBe(second);
  });
});

describe('两代方言在 inlineSloppyEditCore 合流', () => {
  it('extractInlineSloppyEditPayloads 同时识别 @@: 与 *** 载荷', () => {
    const legacy = '*** Edit File: a.ts\n*** Find\nx\n*** Replace\ny';
    const text = `${legacy}\n*** End Patch\n${DIALECT_PAYLOAD}`;
    const payloads = extractInlineSloppyEditPayloads(text);
    expect(payloads).toContain(legacy);
    expect(payloads).toContain(DIALECT_PAYLOAD);
  });

  it('stripInlineSloppyRegions 切除方言载荷标记', () => {
    const text = `head\n${DIALECT_PAYLOAD}\ntail`;
    const stripped = stripInlineSloppyRegions(text);
    expect(stripped).toContain('head');
    expect(stripped).not.toContain('@@:open');
    expect(stripped).not.toContain('@@:find');
  });

  it('两代区域按起始偏移排序', () => {
    const legacy = '*** Edit File: a.ts\n*** Find\nx\n*** Replace\ny';
    const text = `head\n${legacy}\n*** End Patch\n${DIALECT_PAYLOAD}`;
    const regions = extractInlineSloppyRegions(text);
    expect(regions.length).toBeGreaterThanOrEqual(2);
    for (let index = 1; index < regions.length; index += 1) {
      expect(regions[index].start).toBeGreaterThan(regions[index - 1].start);
    }
  });
});
