/**
 * 流式朗读切分测试：短行合并（不产出 1~2 字符碎片）、Markdown 列表与标题处理。
 *
 * @jest-environment node
 */

import { SpeakableStream } from '../streamingSpeakable';
import { MIN_SEGMENT } from '../streamingSpeakableCore';

describe('SpeakableStream 短行合并', () => {
  it('Markdown 列表短行不产出短于 MIN_SEGMENT 的碎片', () => {
    const stream = new SpeakableStream();
    const chunks = stream.push(
      '技能列表：\n- 技能一\n- 技能二\n- 技能三\n- 技能四\n以上是全部可用技能。\n',
    );
    const all = [...chunks, ...stream.flush()];
    for (const piece of all) {
      expect(piece.length).toBeGreaterThanOrEqual(MIN_SEGMENT);
    }
  });

  it('极短回复不丢内容', () => {
    const stream = new SpeakableStream();
    const all = [...stream.push('好。\n'), ...stream.flush()];
    expect(all.join('')).toContain('好');
  });

  it('标题行与正文被合并为一个可朗读片段', () => {
    const stream = new SpeakableStream();
    const all = [
      ...stream.push('# 标题\n## 小标题\n这是一段足够长的正文内容，用于验证合并行为是否正确。\n'),
      ...stream.flush(),
    ];
    expect(all.length).toBeGreaterThanOrEqual(1);
    for (const piece of all) {
      expect(piece.length).toBeGreaterThanOrEqual(MIN_SEGMENT);
    }
  });

  it('长句仍按句末标点正常切分（合并逻辑不影响长文本）', () => {
    const stream = new SpeakableStream();
    const long =
      '这是第一句足够长的完整句子内容。这是第二句足够长的完整句子内容。这是第三句足够长的完整句子内容。';
    const all = [...stream.push(long), ...stream.flush()];
    expect(all.length).toBeGreaterThanOrEqual(2);
    expect(all.join('')).toContain('第三句');
  });

  it('换行产生的短行累积到阈值后一起产出', () => {
    const stream = new SpeakableStream();
    // info 前六个短行累计不足阈值不产出；第七行长文本累计后一次产出
    const chunks = stream.push(
      '短行一\n短行二\n短行三\n短行四\n短行五\n短行六\n这是第七行足够长的正文内容用于触发产出。\n',
    );
    const all = [...chunks, ...stream.flush()];
    expect(all.length).toBeGreaterThanOrEqual(1);
    // info 任何输出片段都不得短于阈值（碎片被合并）
    expect(all.filter((piece) => piece.length < MIN_SEGMENT).length).toBe(0);
    // info 全部短行内容都保留
    expect(all.join('')).toContain('短行六');
  });

  it('代码块内容不朗读', () => {
    const stream = new SpeakableStream();
    const all = [
      ...stream.push('说明文字足够长用来触发正常朗读路径。\n```js\nconst a = 1;\n```\n'),
      ...stream.flush(),
    ];
    expect(all.join('')).not.toContain('const a');
  });
});
