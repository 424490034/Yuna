/**
 * secretsRedactCore 测试 — 密钥收集、占位替换与消息脱敏语义
 */
import {
  collectSecretEntries,
  redactModelMessages,
  redactSecrets,
  secretPlaceholder,
  MIN_SECRET_VALUE_LENGTH,
} from '../secretsRedactCore';

describe('collectSecretEntries', () => {
  it('短值/空值/重复值不收集', () => {
    const entries = collectSecretEntries([
      'sk-1234567890abcdef',
      'short',
      '',
      undefined,
      'sk-1234567890abcdef',
    ]);
    expect(entries).toHaveLength(1);
    expect(entries[0].name).toBe('api-key');
    expect(entries[0].value).toBe('sk-1234567890abcdef');
  });

  it('长度门槛常量语义', () => {
    expect(MIN_SECRET_VALUE_LENGTH).toBe(12);
  });
});

describe('redactSecrets', () => {
  it('命中值替换为稳定占位符并计数', () => {
    const secrets = collectSecretEntries(['sk-1234567890abcdef']);
    const result = redactSecrets('key is sk-1234567890abcdef in body', secrets);
    expect(result.redactedCount).toBe(1);
    expect(result.text).toBe(`key is ${secretPlaceholder('api-key')} in body`);
  });

  it('长值优先替换（防短前缀值遮蔽）', () => {
    const secrets = collectSecretEntries([
      'sk-1234567890abcdef',
      'sk-1234567890abcdefEXTRA',
    ]);
    const result = redactSecrets('value sk-1234567890abcdefEXTRA end', secrets);
    expect(result.text).toBe(`value ${secretPlaceholder('api-key')} end`);
  });

  it('无命中时原文返回且计数为 0', () => {
    const secrets = collectSecretEntries(['sk-1234567890abcdef']);
    const result = redactSecrets('no secret here', secrets);
    expect(result.redactedCount).toBe(0);
    expect(result.text).toBe('no secret here');
  });
});

describe('redactModelMessages', () => {
  const secrets = collectSecretEntries(['sk-1234567890abcdef']);

  it('string content 命中替换', () => {
    const messages = [
      { role: 'user', content: 'my key sk-1234567890abcdef leaked' },
    ];
    const next = redactModelMessages(messages, secrets);
    expect(next[0].content).toBe(`my key ${secretPlaceholder('api-key')} leaked`);
  });

  it('数组 content 中 text part 替换，其余 part 原样', () => {
    const part = { type: 'tool-result', output: { value: 'x' } };
    const messages = [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'key: sk-1234567890abcdef' },
          part,
        ],
      },
    ];
    const next = redactModelMessages(messages, secrets);
    const content = next[0].content as Array<{ type: string; text?: string }>;
    expect(content[0].text).toBe(`key: ${secretPlaceholder('api-key')}`);
    expect(content[1]).toBe(part);
  });

  it('无命中时返回原数组引用（零拷贝）', () => {
    const messages = [{ role: 'user', content: 'clean text' }];
    expect(redactModelMessages(messages, secrets)).toBe(messages);
  });

  it('空密钥表时返回原数组引用', () => {
    const messages = [{ role: 'user', content: 'anything' }];
    expect(redactModelMessages(messages, [])).toBe(messages);
  });
});
