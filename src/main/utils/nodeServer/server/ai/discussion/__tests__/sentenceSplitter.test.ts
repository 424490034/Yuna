/**
 * SentenceSegmenter 单元测试（task 4：流式句子切分器）
 *
 * 覆盖简报要求的 11 个用例：
 * - 中/英文终止符切分
 * - 跨增量缓冲
 * - 200 字无标点软切
 * - 代码块围栏（闭合/跨增量拆半/未闭合 flush）
 * - 终止符吞空句、引号留句尾、reset 清空、换行不保留
 */

import { SentenceSegmenter } from '../sentenceSplitter';

/** 构造指定长度无终止符文本（重复「字」） */
function makeText(len: number): string {
  return '字'.repeat(len);
}

describe('SentenceSegmenter', () => {
  it('中文终止符切分', () => {
    const seg = new SentenceSegmenter();
    expect(seg.push('你好。再见！')).toEqual(['你好。', '再见！']);
    expect(seg.flush()).toEqual([]);
  });

  it('英文终止符切分', () => {
    const seg = new SentenceSegmenter();
    expect(seg.push('hi! ok?')).toEqual(['hi!', 'ok?']);
    expect(seg.flush()).toEqual([]);
  });

  it('跨增量缓冲', () => {
    const seg = new SentenceSegmenter();
    expect(seg.push('你好')).toEqual([]);
    expect(seg.push('。再见')).toEqual(['你好。']);
    expect(seg.flush()).toEqual(['再见']);
  });

  it('200 字无标点软切', () => {
    const seg = new SentenceSegmenter();
    const out = seg.push(makeText(250));
    expect(out).toHaveLength(1);
    expect(out[0]).toBe(makeText(200));
    expect(seg.flush()).toEqual([makeText(50)]);
  });

  it('代码块闭合出占位句', () => {
    const seg = new SentenceSegmenter();
    const out = seg.push('看代码：\n```js\nconst a=1;\n```\n好的。');
    expect(out).toEqual(['看代码：', '[代码省略]', '好的。']);
    expect(seg.flush()).toEqual([]);
  });

  it('代码块跨增量围栏拆半', () => {
    const seg = new SentenceSegmenter();
    const fence = '```js\nabc\n```';
    const collected: string[] = [];
    // info 逐字符 push 模拟围栏标记被拆成两半跨 delta 到达
    for (const ch of fence) {
      collected.push(...seg.push(ch));
    }
    expect(collected).toEqual([]);
    expect(seg.flush()).toEqual(['[代码省略]']);
  });

  it('未闭合代码块 flush 出占位句', () => {
    const seg = new SentenceSegmenter();
    expect(seg.push('```js\nabc')).toEqual([]);
    expect(seg.flush()).toEqual(['[代码省略]']);
  });

  it('终止符吞空句', () => {
    const seg = new SentenceSegmenter();
    expect(seg.push('。。')).toEqual([]);
    expect(seg.flush()).toEqual([]);
  });

  it('引号留在句尾', () => {
    const seg = new SentenceSegmenter();
    expect(seg.push('他说“你好”。')).toEqual(['他说“你好”。']);
    expect(seg.flush()).toEqual([]);
  });

  it('reset 清空', () => {
    const seg = new SentenceSegmenter();
    seg.push('未完句子');
    seg.reset();
    expect(seg.push('你好。')).toEqual(['你好。']);
    expect(seg.flush()).toEqual([]);
  });

  it('换行断句不保留换行符', () => {
    const seg = new SentenceSegmenter();
    expect(seg.push('第一行\n第二行')).toEqual(['第一行', '第二行']);
    expect(seg.flush()).toEqual([]);
  });
});
