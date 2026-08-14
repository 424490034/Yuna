// info 错误消息脱敏测试

import { redactSecretsInMessage } from '../redact';

describe('redactSecretsInMessage', () => {
  it('脱敏 TOML api_key 裸值（含损坏引号后的尾部片段）', () => {
    const message = 'TOML parse error at line 3:\n  api_key = "" sk-real-secret\n';
    expect(redactSecretsInMessage(message)).toBe('TOML parse error at line 3:\n  api_key = "<redacted>"\n');
  });

  it('脱敏三引号多行密钥', () => {
    const message = 'line 1\napi_key = """multi\nline\nsecret"""\n';
    const result = redactSecretsInMessage(message);
    expect(result).toContain('api_key = "<redacted>"');
    expect(result).not.toContain('secret');
  });

  it('脱敏 JSON key: value 形式', () => {
    const message = 'expecting value at line 1 column 3: {"apiKey": "sk-abc123"}';
    expect(redactSecretsInMessage(message)).toContain('"apiKey": "<redacted>"');
    expect(redactSecretsInMessage(message)).not.toContain('sk-abc123');
  });

  it('脱敏 Bearer token（真实 token 不泄漏）', () => {
    const result = redactSecretsInMessage('Authorization: Bearer sk-bearer-token remains');
    expect(result).not.toContain('sk-bearer-token');
  });

  it('含撇号的双引号密钥整体脱敏', () => {
    const message = 'api_key = "sk-real\'s-secret" tail';
    expect(redactSecretsInMessage(message)).toContain('api_key = "<redacted>"');
    expect(redactSecretsInMessage(message)).not.toContain("sk-real's-secret");
  });

  it('无敏感片段时原样返回', () => {
    const message = 'unexpected end of input at line 1';
    expect(redactSecretsInMessage(message)).toBe(message);
  });
});

describe('parseTomlOrThrow 集成', () => {
  const { parseTomlOrThrow } = jest.requireActual('../configRender') as {
    parseTomlOrThrow: (text: string) => Record<string, unknown>;
  };

  it('合法 TOML 正常解析', () => {
    expect(parseTomlOrThrow('a = 1\n')).toEqual({ a: 1 });
  });

  it('非法 TOML 抛错且消息不含密钥', () => {
    let thrown: Error | null = null;
    try {
      parseTomlOrThrow('api_key = "sk-real-secret"\n= broken');
    } catch (err) {
      thrown = err instanceof Error ? err : new Error(String(err));
    }
    expect(thrown).not.toBeNull();
    expect(thrown?.message).not.toContain('sk-real-secret');
  });
});
