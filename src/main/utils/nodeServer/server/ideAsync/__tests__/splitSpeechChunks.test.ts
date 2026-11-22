/**
 * 手动朗读切分测试：短行合并、超长行切分与内容完整性。
 *
 * @jest-environment node
 */

import { splitSpeechChunks } from '../voiceRpc';

/** 最短可朗读片段长度（与流式切分器同口径） */
const MIN_SPEECH_CHUNK = 24;

describe('splitSpeechChunks', () => {
  it('Markdown 短行合并不产出短碎片', () => {
    const chunks = splitSpeechChunks('- 技能一\n- 技能二\n- 技能三\n- 技能四\n- 技能五\n');
    expect(chunks.length).toBeGreaterThanOrEqual(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeGreaterThanOrEqual(MIN_SPEECH_CHUNK);
    }
  });

  it('不丢失任何文本内容', () => {
    const source = '- 技能一\n- 技能二\n正文句子在这里。\n';
    const joined = splitSpeechChunks(source).join('');
    for (const token of ['技能一', '技能二', '正文句子在这里']) {
      expect(joined).toContain(token);
    }
  });

  it('超过最短长度的段落保持独立', () => {
    const chunks = splitSpeechChunks(
      '这是第一段足够长的完整句子内容用于验证独立分段。\n这是第二段足够长的完整句子内容用于验证独立分段。\n',
    );
    expect(chunks.length).toBe(2);
  });

  it('不足最短长度的相邻段落被合并', () => {
    const chunks = splitSpeechChunks('短段落一。\n短段落二。\n短段落三。\n');
    expect(chunks.length).toBe(1);
    expect(chunks[0]).toContain('短段落三');
  });

  it('超长行按句末标点切分且不超上限', () => {
    const long = `${'这是一句很长的测试文本。'.repeat(60)}`;
    const chunks = splitSpeechChunks(long);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(400);
    }
  });

  it('空白文本返回空数组', () => {
    expect(splitSpeechChunks('   \n  \n')).toEqual([]);
  });
});
