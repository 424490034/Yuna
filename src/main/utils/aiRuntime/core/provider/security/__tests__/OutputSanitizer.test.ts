// info OutputSanitizer 单元测试

import { sanitizeChannelOutput, containsSensitiveInfo } from '../OutputSanitizer';

describe('sanitizeChannelOutput', () => {
  // info 正常文本不应被脱敏
  it('should not redact normal text', () => {
    const result = sanitizeChannelOutput('Hello, this is a normal message.');
    expect(result.text).toBe('Hello, this is a normal message.');
    expect(result.redacted).toBe(false);
  });

  // info 应脱敏 PEM 私钥
  it('should redact PEM private key', () => {
    const input = `Here is my key:
-----BEGIN RSA PRIVATE KEY-----
MIIEpAIBAAKCAQEA1eQx
-----END RSA PRIVATE KEY-----`;
    const result = sanitizeChannelOutput(input);
    expect(result.redacted).toBe(true);
    expect(result.text).not.toContain('MIIEpAIBAAKCAQEA1eQx');
    expect(result.text).toContain('[REDACTED PRIVATE KEY]');
  });

  // info 应脱敏 EC 私钥
  it('should redact EC private key', () => {
    const input = `-----BEGIN EC PRIVATE KEY-----
MHQCAQEEIIm3V
-----END EC PRIVATE KEY-----`;
    const result = sanitizeChannelOutput(input);
    expect(result.redacted).toBe(true);
    expect(result.text).toContain('[REDACTED PRIVATE KEY]');
  });

  // info 应脱敏 AWS Access Key
  it('should redact AWS access key', () => {
    const result = sanitizeChannelOutput('AWS Key: AKIAIOSFODNN7EXAMPLE');
    expect(result.redacted).toBe(true);
    expect(result.text).toContain('[REDACTED AWS ACCESS KEY]');
    expect(result.text).not.toContain('AKIAIOSFODNN7EXAMPLE');
  });

  // info 应脱敏 AWS Secret Key
  it('should redact AWS secret key', () => {
    const result = sanitizeChannelOutput('aws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY');
    expect(result.redacted).toBe(true);
    expect(result.text).toContain('[REDACTED]');
  });

  // info 应脱敏 Bearer Token
  it('should redact bearer token', () => {
    const result = sanitizeChannelOutput('Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dDtnH0');
    expect(result.redacted).toBe(true);
    expect(result.text).toContain('Bearer [REDACTED]');
  });

  // info 短 Bearer Token 不应脱敏（避免误报）
  it('should not redact short bearer token', () => {
    const result = sanitizeChannelOutput('Bearer abc');
    expect(result.redacted).toBe(false);
  });

  // info 应脱敏 GitHub PAT
  it('should redact GitHub PAT', () => {
    const result = sanitizeChannelOutput('ghp_abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ');
    expect(result.redacted).toBe(true);
    expect(result.text).toContain('[REDACTED GITHUB PAT]');
  });

  // info 应脱敏 Anthropic Key
  it('should redact Anthropic API key', () => {
    const result = sanitizeChannelOutput('sk-ant-abcdefghijklmnopqrstuvwxyz1234567890');
    expect(result.redacted).toBe(true);
    expect(result.text).toContain('[REDACTED ANTHROPIC KEY]');
  });

  // info 应脱敏 OpenAI Key（sk- 前缀）
  it('should redact OpenAI API key with sk- prefix', () => {
    const result = sanitizeChannelOutput('Key: sk-abcdefghijklmnopqrstuvwxyz123456');
    expect(result.redacted).toBe(true);
    expect(result.text).toContain('[REDACTED OPENAI KEY]');
  });

  // info 应脱敏 OpenAI Key（sk-proj- 前缀）
  it('should redact OpenAI API key with sk-proj- prefix', () => {
    const result = sanitizeChannelOutput('Key: sk-proj-abcdefghijklmnopqrstuvwxyz123456');
    expect(result.redacted).toBe(true);
    expect(result.text).toContain('[REDACTED OPENAI KEY]');
  });

  // info 短 sk- 值不应脱敏（避免误报）
  it('should not redact short sk- values', () => {
    const result = sanitizeChannelOutput('sk-short');
    expect(result.redacted).toBe(false);
  });

  // info 应脱敏 SSH 公钥
  it('should redact SSH public key', () => {
    const result = sanitizeChannelOutput('AAAAeWjzYWRmYXNkZmFzZGZhc2RmYXNkZmFzZGZhc2RmYXNkZmFzZGZhc2RmYXNkZmFzZGZhc2RmYXNkZmFzZGZhc2RmYXNkZmFzZGZhc2Rm');
    expect(result.redacted).toBe(true);
    expect(result.text).toContain('[REDACTED SSH PUBLIC KEY]');
  });

  // info 应脱敏键值对中的密钥
  it('should redact key-value secrets', () => {
    const result = sanitizeChannelOutput('api_key = "abcdefghijklmnopqrstuvwxyz123456"');
    expect(result.redacted).toBe(true);
    expect(result.text).toContain('[REDACTED]');
  });

  // info 多个敏感信息应全部脱敏
  it('should redact multiple sensitive items', () => {
    const input = 'AWS: AKIAIOSFODNN7EXAMPLE, OpenAI: sk-abcdefghijklmnopqrstuvwxyz123456';
    const result = sanitizeChannelOutput(input);
    expect(result.redacted).toBe(true);
    expect(result.text).not.toContain('AKIAIOSFODNN7EXAMPLE');
    expect(result.text).not.toContain('sk-abcdefghijklmnopqrstuvwxyz123456');
  });

  // info 空字符串应安全返回
  it('should handle empty string', () => {
    const result = sanitizeChannelOutput('');
    expect(result.text).toBe('');
    expect(result.redacted).toBe(false);
  });
});

describe('containsSensitiveInfo', () => {
  // info 正常文本应返回 false
  it('should return false for normal text', () => {
    expect(containsSensitiveInfo('Hello, this is a test')).toBe(false);
  });

  // info 包含敏感信息应返回 true
  it('should return true for text with sensitive info', () => {
    expect(containsSensitiveInfo('Key: sk-abcdefghijklmnopqrstuvwxyz123456')).toBe(true);
  });

  // info 空字符串应返回 false
  it('should return false for empty string', () => {
    expect(containsSensitiveInfo('')).toBe(false);
  });
});