/**
 * persistTruncationCore 单测
 * 覆盖裁剪默认生效、签名/图片块原子保全、JSON 结构不破坏、代理对安全、关闭开关。
 */
import type { PersistentMessagePart } from '../session/types';
import {
  isPersistenceTruncatedString,
  MAX_PERSIST_CHARS,
  prepareContentForPersistence,
  prepareForPersistence,
  prepareMessageForPersistence,
  TRUNCATION_NOTICE,
} from '../persistTruncationCore';

/** 构造超阈值字符串 */
function oversize(length: number, char = 'a'): string {
  return char.repeat(length);
}

describe('落盘裁剪默认生效', () => {
  it('默认阈值 500k，超长字符串被截断并追加提示', () => {
    expect(MAX_PERSIST_CHARS).toBe(500_000);
    const value = oversize(MAX_PERSIST_CHARS + 1000);
    const out = prepareForPersistence(value);
    expect(out.length).toBe(MAX_PERSIST_CHARS);
    expect(isPersistenceTruncatedString(out)).toBe(true);
    expect(out.endsWith(TRUNCATION_NOTICE)).toBe(true);
  });

  it('未超阈值原样返回（保持结构共享）', () => {
    const value = { a: 'short', b: [1, 2, 3] };
    expect(prepareForPersistence(value)).toBe(value);
  });

  it('可显式关闭裁剪', () => {
    const value = oversize(MAX_PERSIST_CHARS + 10);
    const out = prepareForPersistence(value, { enabled: false });
    expect(out).toBe(value);
  });

  it('自定义阈值生效（阈值小于提示长度时只保留提示）', () => {
    const out = prepareForPersistence('abcdefghij', { maxChars: 5 });
    expect(isPersistenceTruncatedString(out)).toBe(true);
    expect(out).toBe(TRUNCATION_NOTICE);
  });
});

describe('签名块与图片 base64 原子保全', () => {
  it('thinkingSignature 键原样保留（截断即签名失效）', () => {
    const block = { type: 'thinking', thinkingSignature: oversize(MAX_PERSIST_CHARS + 5) };
    const out = prepareForPersistence(block);
    expect(out).toBe(block);
    expect(out.thinkingSignature).toHaveLength(MAX_PERSIST_CHARS + 5);
  });

  it('redactedThinking.data 原子保全', () => {
    const block = { type: 'redactedThinking', data: oversize(MAX_PERSIST_CHARS + 5) };
    expect(prepareForPersistence(block)).toBe(block);
  });

  it('image.data（base64）不截断，避免解码失败', () => {
    const block = { type: 'image', mimeType: 'image/png', data: oversize(MAX_PERSIST_CHARS + 5) };
    expect(prepareForPersistence(block)).toBe(block);
  });

  it('普通 reasoning 文本仍可截断', () => {
    const block = { type: 'reasoning', text: oversize(MAX_PERSIST_CHARS + 5) };
    const out = prepareForPersistence(block);
    expect(out).not.toBe(block);
    expect(isPersistenceTruncatedString(out.text)).toBe(true);
  });
});

describe('消息正文裁剪不破坏 JSON 结构', () => {
  it('超长 JSON 正文按叶子裁剪且仍可解析', () => {
    const payload = {
      type: 'assistant',
      parts: [{ type: 'text', text: oversize(MAX_PERSIST_CHARS + 10) }],
    };
    const content = JSON.stringify(payload);
    const out = prepareContentForPersistence(content);
    const parsed = JSON.parse(out) as { parts: Array<{ text: string }> };
    expect(parsed.parts[0].text.length).toBe(MAX_PERSIST_CHARS);
    expect(isPersistenceTruncatedString(parsed.parts[0].text)).toBe(true);
  });

  it('纯文本正文按字符串裁剪', () => {
    const out = prepareContentForPersistence(oversize(MAX_PERSIST_CHARS + 10));
    expect(isPersistenceTruncatedString(out)).toBe(true);
  });

  it('未超阈值 JSON 正文原样返回（不重排格式）', () => {
    const content = '{ "a": 1 }';
    expect(prepareContentForPersistence(content)).toBe(content);
  });
});

describe('消息 parts 裁剪与代理对安全', () => {
  it('tool-result 超长结果按叶子裁剪', () => {
    const parts: PersistentMessagePart[] = [
      { type: 'tool-result', toolCallId: 't1', toolName: 'read', result: oversize(MAX_PERSIST_CHARS + 10) },
    ];
    const out = prepareMessageForPersistence({ content: 'ok', parts });
    expect(out.parts).toHaveLength(1);
    const result = (out.parts?.[0] as { result: string }).result;
    expect(isPersistenceTruncatedString(result)).toBe(true);
  });

  it('emoji 截断不劈开代理对', () => {
    const out = prepareForPersistence('😀'.repeat(300_000), { maxChars: 1000 });
    expect(/[\uD800-\uDBFF]$/.test(out)).toBe(false);
  });
});
