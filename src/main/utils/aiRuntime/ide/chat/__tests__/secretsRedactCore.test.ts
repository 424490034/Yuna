/**
 * secretsRedactCore 测试 — 密钥收集、占位替换与消息脱敏语义
 */
import {
  collectEnvironmentSecretEntries,
  collectSecretEntries,
  mergeSecretEntries,
  redactModelMessages,
  redactSecrets,
  resetSecretsRedactMemo,
  secretPlaceholder,
  secretsRedactMemoStats,
  SECRETS_REDACT_MEMO_MAX_ENTRIES,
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

  it('环境变量按名称收集凭据值', () => {
    const entries = collectEnvironmentSecretEntries({
      OPENAI_API_KEY: 'sk-1234567890abcdef',
      NORMAL_VALUE: 'not-a-secret-but-long',
      SHORT_TOKEN: 'abc',
    } as NodeJS.ProcessEnv);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.name).toBe('env-secret');
    expect(entries[0]?.value).toBe('sk-1234567890abcdef');
  });

  it('连接串形态值提取内嵌密码（无论变量名）', () => {
    const entries = collectEnvironmentSecretEntries({
      DATABASE_URL: 'postgres://admin:S3cretPassw0rdX@db.host:5432/app',
    } as NodeJS.ProcessEnv);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.name).toBe('env-secret');
    expect(entries[0]?.value).toBe('S3cretPassw0rdX');
  });

  it('百分号编码密码注册原始与解码双份', () => {
    const entries = collectEnvironmentSecretEntries({
      SERVICE_DSN: 'mysql://user:S3cret%40Passw0rdX@db.host:3306/app',
    } as NodeJS.ProcessEnv);
    const values = entries.map((entry) => entry.value).sort();
    expect(values).toEqual(['S3cret%40Passw0rdX', 'S3cret@Passw0rdX']);
  });

  it('短密码跳过（长度门槛与名称收集一致）', () => {
    const entries = collectEnvironmentSecretEntries({
      SERVICE_DSN: 'mysql://user:short@db.host:3306/app',
    } as NodeJS.ProcessEnv);
    expect(entries).toHaveLength(0);
  });

  it('非连接串 URL 形态不提取，畸形编码只保留原始密码', () => {
    const plain = collectEnvironmentSecretEntries({
      NOT_A_URL: 'plain-value-no-password',
    } as NodeJS.ProcessEnv);
    expect(plain).toHaveLength(0);
    const malformed = collectEnvironmentSecretEntries({
      BROKEN_DSN: 'mysql://user:Malformed%ZZPasswd@db.host/app',
    } as NodeJS.ProcessEnv);
    expect(malformed).toHaveLength(1);
    expect(malformed[0]?.value).toBe('Malformed%ZZPasswd');
  });
});

describe('mergeSecretEntries', () => {
  it('跨来源按值去重，保留先出现的名称', () => {
    const merged = mergeSecretEntries(
      collectSecretEntries(['sk-1234567890abcdef'], 'api-key'),
      collectSecretEntries(['sk-1234567890abcdef', 'provider-key-123456'], 'provider-secret'),
      collectEnvironmentSecretEntries({
        APP_TOKEN: 'env-token-1234567890',
      } as NodeJS.ProcessEnv),
    );
    expect(merged.map((entry) => entry.value).sort()).toEqual([
      'env-token-1234567890',
      'provider-key-123456',
      'sk-1234567890abcdef',
    ]);
    expect(merged.find((entry) => entry.value === 'sk-1234567890abcdef')?.name).toBe(
      'api-key',
    );
  });

  it('结果按值长度降序，长值先替换', () => {
    const merged = mergeSecretEntries(
      collectSecretEntries(['short-value-1'], 'a'),
      collectSecretEntries(['much-longer-value-12345'], 'b'),
    );
    expect(merged[0]?.value).toBe('much-longer-value-12345');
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

describe('redactSecrets 记忆化', () => {
  beforeEach(() => {
    resetSecretsRedactMemo();
  });

  it('相同文本与密钥集复用结果且内容不变', () => {
    const secrets = collectSecretEntries(['sk-1234567890abcdef']);
    const first = redactSecrets('key sk-1234567890abcdef end', secrets);
    const second = redactSecrets('key sk-1234567890abcdef end', secrets);
    expect(second).toBe(first);
    expect(second.text).toBe(`key ${secretPlaceholder('api-key')} end`);
    expect(secretsRedactMemoStats().entries).toBe(1);
  });

  it('密钥集变化不复用旧结果', () => {
    const text = 'key sk-1234567890abcdef end';
    const first = redactSecrets(text, collectSecretEntries(['sk-1234567890abcdef']));
    const second = redactSecrets(
      text,
      collectSecretEntries(['sk-1234567890abcdef', 'provider-key-123456']),
    );
    expect(second).not.toBe(first);
    expect(second.text).toBe(first.text);
    expect(secretsRedactMemoStats().entries).toBe(2);
  });

  it('记忆化条目数有界', () => {
    const secrets = collectSecretEntries(['sk-1234567890abcdef']);
    for (let index = 0; index < SECRETS_REDACT_MEMO_MAX_ENTRIES + 20; index += 1) {
      redactSecrets(`clean text ${index}`, secrets);
    }
    expect(secretsRedactMemoStats().entries).toBeLessThanOrEqual(
      SECRETS_REDACT_MEMO_MAX_ENTRIES,
    );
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

describe('redactModelMessages（工具结果结构化输出）', () => {
  const secrets = collectSecretEntries(['sk-1234567890abcdef']);

  it('tool-result text 输出正文命中替换', () => {
    const messages = [
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-1',
            toolName: 'read_file',
            output: { type: 'text', value: 'leaked sk-1234567890abcdef' },
          },
        ],
      },
    ];
    const next = redactModelMessages(messages, secrets);
    const parts = next[0].content as Array<Record<string, unknown>>;
    expect(parts[0]?.output).toEqual({
      type: 'text',
      value: `leaked ${secretPlaceholder('api-key')}`,
    });
  });

  it('tool-result error-text 输出正文命中替换', () => {
    const messages = [
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-1',
            toolName: 'run_command',
            output: { type: 'error-text', value: 'failed with sk-1234567890abcdef' },
          },
        ],
      },
    ];
    const next = redactModelMessages(messages, secrets);
    const parts = next[0].content as Array<Record<string, unknown>>;
    expect(parts[0]?.output).toEqual({
      type: 'error-text',
      value: `failed with ${secretPlaceholder('api-key')}`,
    });
  });

  it('tool-result json 输出递归替换字符串值', () => {
    const messages = [
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-1',
            toolName: 'run_command',
            output: {
              type: 'json',
              value: {
                stdout: 'key=sk-1234567890abcdef',
                nested: ['clean', { token: 'sk-1234567890abcdef' }],
                count: 2,
              },
            },
          },
        ],
      },
    ];
    const next = redactModelMessages(messages, secrets);
    const parts = next[0].content as Array<Record<string, unknown>>;
    expect(parts[0]?.output).toEqual({
      type: 'json',
      value: {
        stdout: `key=${secretPlaceholder('api-key')}`,
        nested: ['clean', { token: secretPlaceholder('api-key') }],
        count: 2,
      },
    });
  });

  it('tool-result content 输出中的 text 块命中替换', () => {
    const messages = [
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-1',
            toolName: 'view_image',
            output: {
              type: 'content',
              value: [
                { type: 'text', text: 'key=sk-1234567890abcdef' },
                { type: 'media', data: 'base64', mediaType: 'image/png' },
              ],
            },
          },
        ],
      },
    ];
    const next = redactModelMessages(messages, secrets);
    const parts = next[0].content as Array<Record<string, unknown>>;
    expect(parts[0]?.output).toEqual({
      type: 'content',
      value: [
        { type: 'text', text: `key=${secretPlaceholder('api-key')}` },
        { type: 'media', data: 'base64', mediaType: 'image/png' },
      ],
    });
  });

  it('tool-result 输出未命中时返回原数组引用', () => {
    const part = {
      type: 'tool-result',
      toolCallId: 'call-1',
      toolName: 'read_file',
      output: { type: 'text', value: 'clean output' },
    };
    const messages = [{ role: 'tool', content: [part] }];
    expect(redactModelMessages(messages, secrets)).toBe(messages);
  });
});

describe('redactModelMessages（思考签名失配防护）', () => {
  const secrets = collectSecretEntries(['sk-1234567890abcdef']);

  it('reasoning part 正文命中脱敏 → 文本改写且移除 Anthropic 签名', () => {
    // info 签名覆盖思考原文：正文改写后签名必然失配，保留会让 provider 拒绝整条链路
    const messages = [
      {
        role: 'assistant',
        content: [
          {
            type: 'reasoning',
            text: '读到密钥 sk-1234567890abcdef',
            providerOptions: { anthropic: { signature: 'sig_1' } },
          },
          { type: 'text', text: 'done' },
        ],
      },
    ];
    const next = redactModelMessages(messages, secrets);
    const parts = next[0].content as Array<Record<string, unknown>>;
    expect(String(parts[0]?.text)).not.toContain('sk-1234567890abcdef');
    const providerOptions = parts[0]?.providerOptions as Record<
      string,
      Record<string, unknown>
    >;
    expect(providerOptions.anthropic).not.toHaveProperty('signature');
    expect(parts[1]).toEqual({ type: 'text', text: 'done' });
  });

  it('reasoning part 正文未命中 → 签名原样保留', () => {
    const messages = [
      {
        role: 'assistant',
        content: [
          {
            type: 'reasoning',
            text: 'clean thinking',
            providerOptions: { anthropic: { signature: 'sig_2' } },
          },
        ],
      },
    ];
    const next = redactModelMessages(messages, secrets);
    const parts = next[0].content as Array<Record<string, unknown>>;
    expect(parts[0]).toEqual({
      type: 'reasoning',
      text: 'clean thinking',
      providerOptions: { anthropic: { signature: 'sig_2' } },
    });
    expect(next).toBe(messages);
  });
});
