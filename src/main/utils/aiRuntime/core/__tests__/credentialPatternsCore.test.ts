/**
 * @jest-environment node
 */
// info credentialPatternsCore 单测 — 厂商前缀凭据形态：Stripe / Slack / SendGrid / Google
// info 每族覆盖：正命中 + 边界不误伤（截断串、相似前缀、相邻标识符）

import { findCredentials, redactCredentials } from '../credentialPatternsCore';
import { redactCredentialPrefixes } from '../credentialPrefixCore';

/** 提取文本命中的去重形态名列表（按命中起点排序） */
function hitNames(text: string): string[] {
  return [...new Set(findCredentials(text).map((hit) => hit.name))];
}

describe('Stripe 凭据形态', () => {
  it('sk_live_/rk_live_/rk_test_ secret key 正命中', () => {
    const text = ['sk_live_' + 'a'.repeat(24), 'rk_live_' + 'b'.repeat(24), 'rk_test_' + 'c'.repeat(24)].join(' ');
    const hits = findCredentials(text);
    expect(hitNames(text)).toEqual(['StripeKey']);
    expect(hits).toHaveLength(3);
  });

  it('whsec_ webhook 签名密钥正命中', () => {
    const text = 'whsec_' + 'd'.repeat(24);
    expect(hitNames(text)).toEqual(['StripeWebhookSecret']);
  });

  it('截断串与相似前缀不误伤', () => {
    // 主体长度不足下限（20）
    expect(findCredentials('sk_live_' + 'a'.repeat(10))).toEqual([]);
    expect(findCredentials('whsec_' + 'd'.repeat(10))).toEqual([]);
    // 左边界：前缀紧邻其他标识符字符
    expect(findCredentials('task_live_' + 'a'.repeat(24))).toEqual([]);
    // 普通句子仅含前缀、无完整主体
    expect(findCredentials('sk_live_ 与 whsec_ 仅是前缀说明')).toEqual([]);
  });

  it('脱敏：webhook 密钥整体替换为占位符', () => {
    const result = redactCredentials('secret=' + 'whsec_' + 'd'.repeat(24));
    expect(result.names).toContain('StripeWebhookSecret');
    expect(result.text).toBe('secret=***');
  });
});

describe('Slack 凭据形态', () => {
  it('xoxb-/xoxp-/xoxa-/xoxr- token 正命中', () => {
    const text = ['xoxb-' + 'a'.repeat(10), 'xoxp-' + 'b'.repeat(12), 'xoxa-' + 'c'.repeat(12), 'xoxr-' + 'd'.repeat(12)].join(' ');
    const hits = findCredentials(text);
    expect(hitNames(text)).toEqual(['SlackToken']);
    expect(hits).toHaveLength(4);
  });

  it('截断串与相似前缀不误伤', () => {
    // 主体长度不足下限（10）
    expect(findCredentials('xoxb-' + 'a'.repeat(9))).toEqual([]);
    // 左边界：前缀紧邻其他标识符字符
    expect(findCredentials('wxoxb-' + 'a'.repeat(10))).toEqual([]);
    // 普通句子仅含前缀
    expect(findCredentials('Slack token 以 xoxb- 开头')).toEqual([]);
  });
});

describe('SendGrid 凭据形态', () => {
  it('SG. 两段式 key 正命中', () => {
    const text = 'SG.' + 'a'.repeat(22) + '.' + 'b'.repeat(43);
    expect(hitNames(text)).toEqual(['SendGridKey']);
  });

  it('截断串、大小写与相似前缀不误伤', () => {
    // 尾段长度不足 43
    expect(findCredentials('SG.' + 'a'.repeat(22) + '.' + 'b'.repeat(42))).toEqual([]);
    // 前缀大小写敏感，小写不命中
    expect(findCredentials('sg.' + 'a'.repeat(22) + '.' + 'b'.repeat(43))).toEqual([]);
    // 尾段超长且后接主体字符时不命中
    expect(findCredentials('SG.' + 'a'.repeat(22) + '.' + 'b'.repeat(44))).toEqual([]);
    // 普通句子仅含前缀
    expect(findCredentials('SG. 开头的 key 分为三段')).toEqual([]);
  });
});

describe('Google 凭据形态', () => {
  it('AIza API key 正命中（主体含字母数字连字符下划线）', () => {
    const text = 'AIza' + 'a'.repeat(27) + '_-9';
    expect(hitNames(text)).toEqual(['GoogleAPIKey']);
  });

  it('截断串、相邻标识符与普通句子不误伤', () => {
    // 主体长度不足下限（30）
    expect(findCredentials('AIza' + 'a'.repeat(29))).toEqual([]);
    // 左边界：前缀紧邻其他标识符字符
    expect(findCredentials('XAIza' + 'a'.repeat(30))).toEqual([]);
    // 普通句子仅含前缀
    expect(findCredentials('AIza 开头的是 Google API key')).toEqual([]);
  });
});

describe('四族联合', () => {
  it('同文本多形态同时命中且互不遮蔽', () => {
    const text = [
      'sk_live_' + 'a'.repeat(24),
      'xoxb-' + 'b'.repeat(12),
      'SG.' + 'c'.repeat(22) + '.' + 'd'.repeat(43),
      'AIza' + 'e'.repeat(30),
    ].join('\n');
    expect(hitNames(text)).toEqual(['StripeKey', 'SlackToken', 'SendGridKey', 'GoogleAPIKey']);
  });
});

describe('半截前缀脱敏', () => {
  it('未完整/低熵前缀也整体脱敏，绕过长度与熵门限', () => {
    const text = 'partial sk-abc and gh p_ short';
    const output = redactCredentialPrefixes(text, '<secret:credential-prefix>');
    expect(output.text).toBe(
      'partial <secret:credential-prefix> and gh p_ short',
    );
    expect(output.hits).toBe(1);
  });

  it('覆盖厂商 token 前缀（sk-/gh/glpat/xox/AKIA/AIza/npm_/hf_/whsec_）', () => {
    const samples = [
      'sk-proj-abc',
      'ghp_abc',
      'github_pat_abc',
      'glpat-abc',
      'xoxb-abc',
      'AKIAabc',
      'AIzaabc',
      'npm_' + 'a'.repeat(12),
      'hf_abc',
      'whsec_abc',
    ];
    for (const sample of samples) {
      const output = redactCredentialPrefixes(`value=${sample}`, '***');
      expect(output.text).toBe('value=***');
    }
  });

  it('Bearer 长 token 与完整 PEM 块按规则截断', () => {
    const bearer = redactCredentialPrefixes(
      `Authorization: Bearer ${'a'.repeat(20)}`,
      '***',
    );
    expect(bearer.text).toBe('Authorization: Bearer ***');
    const pem = redactCredentialPrefixes(
      'head\n-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\n-----END PRIVATE KEY-----\ntail',
      '***',
    );
    expect(pem.text).toBe('head\n***\ntail');
  });

  it('PEM 缺尾行时仍脱敏 base64 正文', () => {
    const truncated = redactCredentialPrefixes(
      'head\n-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\ntail',
      '***',
    );
    expect(truncated.text).toBe('head\n***\ntail');
  });

  it('普通文本中的半截前缀不误伤', () => {
    for (const text of [
      'Bearer token in prose',
      'run npm_install',
      'use -----BEGIN block',
      'API key prefix is npm_',
    ]) {
      expect(redactCredentialPrefixes(text, '***').text).toBe(text);
    }
  });

  it('左边界防误伤普通标识符', () => {
    for (const text of ['task-related', 'desk-lamp', 'disk-usage', 'byJ', 'wxoxb-abc']) {
      expect(redactCredentialPrefixes(text, '***').text).toBe(text);
    }
  });

  it('已生成的占位符不被前缀规则误伤（保留还原能力）', () => {
    const text = '<secret:api-key:abc123> 与 <secret:credential-prefix>';
    expect(redactCredentialPrefixes(text, '***').text).toBe(text);
  });
});
