/**
 * 语音共享逻辑测试：转写清理、可朗读文本、分段与 WAV 编码。
 */
import {
  cleanTranscript,
  encodeWav,
  isWav,
  speakableText,
  speechParts,
} from '../voice';

describe('voice', () => {
  it('清理转写结果中的非文字标记', () => {
    expect(cleanTranscript('[BLANK_AUDIO] hello (music) world  [SILENCE]')).toBe('hello world');
  });

  it('可朗读文本去掉思考、代码、链接与标记', () => {
    const out = speakableText('<think>hidden</think> # Title\n`code` [link](https://x.test) **bold**');
    expect(out).not.toContain('hidden');
    expect(out).not.toContain('https://');
    expect(out).toContain('Title');
    expect(out).toContain('link');
    expect(out).toContain('bold');
    expect(out).not.toContain('`');
  });

  it('按句子分段且每段不超过上限', () => {
    const parts = speechParts('One sentence here. Two sentence there! Three?', 20);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((part) => part.length <= 20)).toBe(true);
    expect(parts.join(' ')).toContain('Three?');
  });

  it('编码 16-bit 单声道 WAV 并可识别', () => {
    const samples = new Float32Array([0, 0.5, -0.5, 1]);
    const wav = encodeWav(samples, 16000);
    expect(wav.length).toBe(44 + samples.length * 2);
    expect(isWav(wav)).toBe(true);
    expect(isWav(new Uint8Array(10))).toBe(false);
  });
});
