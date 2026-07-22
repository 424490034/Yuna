/**
 * @jest-environment node
 */
// info OutputSanitizer 测试 — 验证 AI 输出脱敏功能

import { sanitizeChannelOutput } from '../OutputSanitizer';

describe('OutputSanitizer', () => {
  describe('PEM 私钥脱敏', () => {
    test('脱敏 RSA 私钥', () => {
      const input = '这是我的私钥:\n-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEA...\n-----END RSA PRIVATE KEY-----';
      const result = sanitizeChannelOutput(input);
      expect(result.redacted).toBe(true);
      expect(result.text).not.toContain('MIIEpAIBAAKCAQEA');
      expect(result.text).toContain('[REDACTED]');
    });

    test('脱敏 EC 私钥', () => {
      const input = '-----BEGIN EC PRIVATE KEY-----\nMHQCAQEEIIm3V2Y...\n-----END EC PRIVATE KEY-----';
      const result = sanitizeChannelOutput(input);
      expect(result.redacted).toBe(true);
      expect(result.text).toContain('[REDACTED]');
    });

    test('脱敏 OPENSSH 私钥', () => {
      const input = '-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmU...\n-----END OPENSSH PRIVATE KEY-----';
      const result = sanitizeChannelOutput(input);
      expect(result.redacted).toBe(true);
      expect(result.text).toContain('[REDACTED]');
    });

    test('脱敏无类型前缀的 PEM 私钥', () => {
      const input = '-----BEGIN PRIVATE KEY-----\nMIIEpAIBAAKCAQEA...\n-----END PRIVATE KEY-----';
      const result = sanitizeChannelOutput(input);
      expect(result.redacted).toBe(true);
      expect(result.text).toContain('[REDACTED]');
    });
  });

  describe('AWS 凭证脱敏', () => {
    test('脱敏 AWS Access Key', () => {
      const input = 'AWS Access Key: AKIAIOSFODNN7EXAMPLE';
      const result = sanitizeChannelOutput(input);
      expect(result.redacted).toBe(true);
      expect(result.text).toContain('[REDACTED]');
    });

    test('脱敏 AWS Secret Key', () => {
      const input = 'aws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';
      const result = sanitizeChannelOutput(input);
      expect(result.redacted).toBe(true);
      expect(result.text).toContain('[REDACTED]');
    });
  });

  describe('Bearer Token 脱敏', () => {
    test('脱敏 Bearer token', () => {
      const input = 'Authorization: Bearer sk-ant-abcdefghijklmnopqrstuvwxyz123456';
      const result = sanitizeChannelOutput(input);
      expect(result.redacted).toBe(true);
      expect(result.text).toContain('[REDACTED]');
    });
  });

  describe('Key-Value 密钥脱敏', () => {
    test('脱敏 api_key 格式', () => {
      const input = 'api_key = sk-abcdefghijklmnopqrstuvwxyz123456';
      const result = sanitizeChannelOutput(input);
      expect(result.redacted).toBe(true);
      expect(result.text).toContain('[REDACTED]');
    });

    test('脱敏 password 格式', () => {
      const input = 'password: mySuperSecretPassword123!@#';
      const result = sanitizeChannelOutput(input);
      expect(result.redacted).toBe(true);
      expect(result.text).toContain('[REDACTED]');
    });

    test('不脱敏短值（少于16字符）', () => {
      const input = 'password: short';
      const result = sanitizeChannelOutput(input);
      expect(result.redacted).toBe(false);
      expect(result.text).toBe(input);
    });
  });

  describe('GitHub PAT 脱敏', () => {
    test('脱敏 GitHub Personal Access Token', () => {
      const input = 'token: ghp_abcdefghijklmnopqrstuvwxyz1234567890abcd';
      const result = sanitizeChannelOutput(input);
      expect(result.redacted).toBe(true);
      expect(result.text).toContain('[REDACTED]');
    });
  });

  describe('Anthropic API Key 脱敏', () => {
    test('脱敏 Anthropic API Key', () => {
      const input = 'Anthropic API Key: sk-ant-abcdefghijklmnopqrstuvwxyz123456';
      const result = sanitizeChannelOutput(input);
      expect(result.redacted).toBe(true);
      expect(result.text).toContain('[REDACTED]');
    });
  });

  describe('OpenAI API Key 脱敏', () => {
    test('脱敏 OpenAI API Key', () => {
      const input = '使用 sk-proj-abc123def456ghi789jkl012 作为 API Key';
      const result = sanitizeChannelOutput(input);
      expect(result.redacted).toBe(true);
      expect(result.text).toContain('[REDACTED]');
    });

    test('脱敏无前缀的 OpenAI API Key', () => {
      const input = 'key: sk-abc123def456ghi789jkl012mno345';
      const result = sanitizeChannelOutput(input);
      expect(result.redacted).toBe(true);
      expect(result.text).toContain('[REDACTED]');
    });
  });

  describe('SSH 公钥内容脱敏', () => {
    test('脱敏 SSH 公钥内容', () => {
      // info 构建一个足够长的 base64 字符串，包含大小写字母和数字，以匹配 SSH key 模式
      const longB64 = 'AAAA' + 'a0b1c2d3e4f5g6h7i8j9k0l1m2n3o4p5q6r7s8t9u0v1w2x3y4z5A6B7C8D9E0F1G2H3I4J5K6L7M8N9O0P1Q2R3S4T5U6V7W8X9Y8Z7a6b5c4d3e2f1g0h1i2j3k4l5m6n7o8';
      const input = `ssh-rsa ${longB64} user@host`;
      const result = sanitizeChannelOutput(input);
      expect(result.redacted).toBe(true);
      expect(result.text).toContain('[REDACTED]');
    });
  });

  describe('无敏感内容', () => {
    test('普通文本不变', () => {
      const input = '这是一段普通文本，没有敏感信息。';
      const result = sanitizeChannelOutput(input);
      expect(result.redacted).toBe(false);
      expect(result.text).toBe(input);
    });

    test('空字符串不变', () => {
      const input = '';
      const result = sanitizeChannelOutput(input);
      expect(result.redacted).toBe(false);
      expect(result.text).toBe('');
    });

    test('纯数字文本不变', () => {
      const input = '1234567890';
      const result = sanitizeChannelOutput(input);
      expect(result.redacted).toBe(false);
      expect(result.text).toBe(input);
    });
  });

  describe('多模式同时匹配', () => {
    test('同时脱敏多个敏感内容', () => {
      const input = [
        'API Key: sk-proj-abc123def456ghi789jkl012',
        'AWS Key: AKIAIOSFODNN7EXAMPLE',
        'Token: ghp_abcdefghijklmnopqrstuvwxyz1234567890abcd',
      ].join('\n');
      const result = sanitizeChannelOutput(input);
      expect(result.redacted).toBe(true);
      // info 所有敏感内容应被替换为 [REDACTED]
      const redactedCount = (result.text.match(/\[REDACTED\]/g) || []).length;
      expect(redactedCount).toBe(3);
    });
  });
});