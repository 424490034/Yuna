/**
 * @jest-environment node
 */
// 内置凭证形态矩阵单测：JWT / PEM / AWS / GitHub / Slack / 数据库 DSN / 云厂商 key
// 每族覆盖正命中、整体替换与误伤反例

import { findCredentials, redactCredentials } from '../credentialPatternsCore';

/** 提取文本命中的去重形态名（按命中起点排序） */
function hitNames(text: string): string[] {
  return [...new Set(findCredentials(text).map((hit) => hit.name))];
}

/** 生成可命中的 JWT（三段式 eyJ 前缀） */
function sampleJwt(): string {
  return `eyJ${'a'.repeat(12)}.eyJ${'b'.repeat(12)}.${'c'.repeat(12)}`;
}

describe('主流内置形态', () => {
  it('JWT 正命中且整体脱敏', () => {
    const token = sampleJwt();
    expect(hitNames(`token=${token}`)).toEqual(['JWT']);
    expect(redactCredentials(`token=${token}`).text).toBe('token=***');
  });

  it('PEM 私钥块整体命中且脱敏', () => {
    const pem = '-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA\n-----END RSA PRIVATE KEY-----';
    expect(hitNames(`key:\n${pem}\nend`)).toEqual(['PrivateKey']);
    expect(redactCredentials(pem).text).toBe('***');
  });

  it('AWS / GitHub / Slack 正命中且整体脱敏', () => {
    const samples: ReadonlyArray<readonly [string, string]> = [
      [`AKIA${'A'.repeat(16)}`, 'AWSAccessKey'],
      [`ghp_${'a'.repeat(30)}`, 'GitHubToken'],
      [`xoxb-${'a'.repeat(12)}`, 'SlackToken'],
    ];
    for (const [token, name] of samples) {
      expect(hitNames(`v=${token}`)).toEqual([name]);
      expect(redactCredentials(`v=${token}`).text).toBe('v=***');
    }
  });
});

describe('数据库 DSN 形态', () => {
  it('带内嵌密码的常见 DSN 正命中', () => {
    const dsns = [
      'postgres://user:s3cret@db.example.com:5432/app',
      'postgresql://user:s3cret@db.example.com/app',
      'mysql://root:s3cret@127.0.0.1:3306/app',
      'mongodb+srv://user:s3cret@cluster.example.com/app',
      'redis://default:s3cret@cache.example.com:6379',
      'amqps://user:s3cret@mq.example.com/vhost',
    ];
    for (const dsn of dsns) {
      expect(hitNames(`dsn=${dsn}`)).toEqual(['DatabaseDsn']);
      expect(redactCredentials(`dsn=${dsn}`).text).toBe('dsn=***');
    }
  });

  it('无密码 / 相似前缀 / 普通 URL 不误伤', () => {
    const negatives = [
      'postgres://user@db.example.com/app',
      'mongodb://localhost:27017/app',
      'notpostgres://user:pass@db.example.com/app',
      'https://example.com/a:b@c',
      'redis://cache.example.com:6379',
    ];
    for (const text of negatives) {
      expect(findCredentials(text)).toEqual([]);
    }
  });
});

describe('云厂商 key 形态', () => {
  it('Azure / 阿里云 / 腾讯云 / DigitalOcean / Supabase / Google OAuth 正命中', () => {
    const samples: ReadonlyArray<readonly [string, string]> = [
      [`AccountKey=${'A'.repeat(86)}==`, 'AzureStorageKey'],
      [`LTAI${'a'.repeat(20)}`, 'AliyunAccessKey'],
      [`AKID${'a'.repeat(32)}`, 'TencentCloudSecretId'],
      [`dop_v1_${'a'.repeat(64)}`, 'DigitalOceanToken'],
      [`sbp_${'a'.repeat(40)}`, 'SupabaseToken'],
      [`GOCSPX-${'a'.repeat(24)}`, 'GoogleOAuthSecret'],
    ];
    for (const [token, name] of samples) {
      expect(hitNames(`v=${token}`)).toEqual([name]);
      expect(redactCredentials(`v=${token}`).text).toBe('v=***');
    }
  });

  it('截断串、相似前缀与左边界不误伤', () => {
    const negatives = [
      'AccountKey=short',
      'LTAIshort',
      'AKIDshort',
      'dop_v1_short',
      'sbp_short',
      'GOCSPX-short',
      `xAKID${'a'.repeat(32)}`,
    ];
    for (const text of negatives) {
      expect(findCredentials(text)).toEqual([]);
    }
  });
});

describe('形态共存', () => {
  it('同一文本多形态同时命中且互不破坏', () => {
    const dsn = 'postgres://user:s3cret@db.example.com/app';
    const text = `dsn=${dsn}\ntoken=${sampleJwt()}`;
    expect(hitNames(text)).toEqual(['DatabaseDsn', 'JWT']);
    expect(redactCredentials(text).text).toBe('dsn=***\ntoken=***');
  });
});
