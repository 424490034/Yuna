/**
 * @jest-environment node
 */
// 调试包深度脱敏单测：内置形态全覆盖、敏感键扩展、错误对象与误伤反例

import {
  buildDebugBundle,
  isSensitiveKey,
  redactSecrets,
  serializeDebugBundle,
} from '../debugBundleCore';

describe('调试包深度脱敏', () => {
  it('字符串中的内置凭据形态全部替换', () => {
    const samples = [
      `jwt eyJ${'a'.repeat(12)}.eyJ${'b'.repeat(12)}.${'c'.repeat(12)}`,
      `aws AKIA${'A'.repeat(16)}`,
      `gh ghp_${'a'.repeat(30)}`,
      `slack xoxb-${'a'.repeat(12)}`,
      'dsn postgres://user:s3cret@db.example.com/app',
      'pem -----BEGIN PRIVATE KEY-----\nMIIEowIBAAKCAQEA\n-----END PRIVATE KEY-----',
      `cloud LTAI${'a'.repeat(20)}`,
    ];
    for (const sample of samples) {
      const output = redactSecrets(sample) as string;
      expect(output).toContain('***');
      expect(output).not.toContain('s3cret');
    }
  });

  it('敏感键名扩展覆盖 DSN / 连接串 / 私钥', () => {
    const sensitiveKeys = [
      'databaseUrl',
      'connectionString',
      'dsn',
      'privateKey',
      'dbPassword',
      'apiKey',
      'authorization',
    ];
    for (const key of sensitiveKeys) {
      expect(isSensitiveKey(key)).toBe(true);
    }
    expect(isSensitiveKey('durationMs')).toBe(false);
    expect(isSensitiveKey('model')).toBe(false);
  });

  it('敏感键对应的值被整体掩码', () => {
    const output = redactSecrets({
      connectionString: 'host=db user=u password=p',
      nested: { dsn: 'postgres://user:s3cret@db/app' },
      durationMs: 12,
    }) as Record<string, unknown>;
    expect(output.connectionString).toBe('***');
    expect((output.nested as Record<string, unknown>).dsn).toBe('***');
    expect(output.durationMs).toBe(12);
  });

  it('错误对象与堆栈被脱敏且保留名称', () => {
    const error = new Error('connect postgres://user:s3cret@db.example.com/app failed');
    error.name = 'DbError';
    error.stack = 'DbError: ...\n at postgres://user:s3cret@db.example.com/app';
    const output = redactSecrets(error) as Record<string, unknown>;
    expect(output.name).toBe('DbError');
    expect(output.message).toBe('connect *** failed');
    expect(String(output.stack)).not.toContain('s3cret');
  });

  it('普通文本与无密码 URL 不误伤', () => {
    const negatives = [
      'token_expiry_seconds=3600',
      'sk-learn tutorial',
      'postgres://user@host/db',
      'use npm_install safely',
      'Bearer token in prose',
    ];
    for (const text of negatives) {
      expect(redactSecrets(text)).toBe(text);
    }
  });

  it('组装调试包时事件与错误均脱敏', () => {
    const bundle = buildDebugBundle(
      {
        events: [{ event: 'e', payloadPreview: 'postgres://user:s3cret@host/db' }],
        errors: [new Error('boom postgres://user:s3cret@host/db')],
      },
      () => 0,
    );
    const text = serializeDebugBundle(bundle);
    expect(text).not.toContain('s3cret');
    expect(text).toContain('***');
  });
});
