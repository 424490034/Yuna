/**
 * 快捷语音生成纯核心测试：切句、WAV data 块解析与多段拼接。
 *
 * @jest-environment node
 */

import { buildWavHeader, concatWavBuffers, parseWavPcm, splitQuickSynthSentences } from '../quickSynthCore';

/** 构造最小合法 WAV（44 字节头 + PCM16 数据） */
function makeWav(pcm: Buffer, sampleRate = 32000, channels = 1, bits = 16): Buffer {
  const header = buildWavHeader(pcm.length, sampleRate, channels, bits);
  return Buffer.concat([header, pcm]);
}

describe('splitQuickSynthSentences', () => {
  it('按句末标点切分为多句', () => {
    const parts = splitQuickSynthSentences('第一句话。第二句话！第三句话？');
    expect(parts).toEqual(['第一句话。', '第二句话！', '第三句话？']);
  });

  it('无标点短文整体返回一段', () => {
    expect(splitQuickSynthSentences('你好世界')).toEqual(['你好世界']);
  });

  it('超长句在句内标点软切且不超过硬上限', () => {
    const longText = `${'这一段很长，'.repeat(40)}结束。`;
    const parts = splitQuickSynthSentences(longText, 100);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) {
      expect(part.length).toBeLessThanOrEqual(110);
    }
    expect(parts.join('')).toBe(longText);
  });

  it('空白文本返回空数组', () => {
    expect(splitQuickSynthSentences('   ')).toEqual([]);
  });
});

describe('parseWavPcm', () => {
  it('解析 44 字节标准 WAV 的 data 块与采样率', () => {
    const pcm = Buffer.from([1, 2, 3, 4]);
    const { data, sampleRate, channels, bitsPerSample } = parseWavPcm(makeWav(pcm));
    expect(data.equals(pcm)).toBe(true);
    expect(sampleRate).toBe(32000);
    expect(channels).toBe(1);
    expect(bitsPerSample).toBe(16);
  });

  it('容忍前置附加块（LIST 等）仍能找到 data', () => {
    const pcm = Buffer.from([5, 6, 7, 8]);
    // info 在 fmt 块与 data 块之间插入 LIST 附加块
    const wav = makeWav(pcm);
    const listSize = 10;
    const list = Buffer.alloc(8 + listSize);
    list.write('LIST', 0, 'ascii');
    list.writeUInt32LE(listSize, 4);
    const merged = Buffer.concat([wav.subarray(0, 36), list, wav.subarray(36)]);
    const { data } = parseWavPcm(merged);
    expect(data.equals(pcm)).toBe(true);
  });

  it('非法 RIFF 头抛错', () => {
    expect(() => parseWavPcm(Buffer.from('not a wav'))).toThrow();
  });
});

describe('concatWavBuffers', () => {
  it('同格式多段拼接为单个合法 WAV', () => {
    const a = makeWav(Buffer.alloc(100, 1));
    const b = makeWav(Buffer.alloc(200, 2));
    const merged = concatWavBuffers([a, b]);
    const { data, sampleRate } = parseWavPcm(merged);
    expect(data.length).toBe(300);
    expect(sampleRate).toBe(32000);
    // info 重建头标称长度与实际一致
    expect(merged.readUInt32LE(4)).toBe(merged.length - 8);
  });

  it('采样率不一致时抛错', () => {
    const a = makeWav(Buffer.alloc(8, 1), 32000);
    const b = makeWav(Buffer.alloc(8, 2), 24000);
    expect(() => concatWavBuffers([a, b])).toThrow();
  });

  it('空输入抛错', () => {
    expect(() => concatWavBuffers([])).toThrow();
  });
});
