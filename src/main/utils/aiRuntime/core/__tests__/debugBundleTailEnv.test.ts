/**
 * @jest-environment node
 */
// 调试包日志尾截断与环境变量脱敏：字节上限、行数上限、半行丢弃、白名单与敏感值脱敏。
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  DEBUG_LOG_MAX_LINES,
  lastLinesFromText,
  readLogTail,
  readLogTailFromText,
} from '../debugBundleTailCore';
import {
  DEBUG_ENV_ALLOWLIST,
  sanitizeDebugEnv,
  looksLikeSecretValue,
} from '../debugBundleEnvCore';

describe('日志尾有界读取', () => {
  it('按行数上限保留最后 N 行', () => {
    const text = Array.from({ length: 12 }, (_, index) => `line-${index}`).join('\n');
    const result = readLogTailFromText(text, { maxLines: 5 });
    expect(result.split('\n')).toEqual(['line-7', 'line-8', 'line-9', 'line-10', 'line-11']);
  });

  it('按字节上限截断并丢弃半行', () => {
    const text = `${'a'.repeat(20)}\nsecond-line\nthird-line\n`;
    const result = readLogTailFromText(text, { maxBytes: 16, maxLines: 100 });
    expect(result).toBe('third-line\n');
  });

  it('半行判定从中间截断时丢弃首行', () => {
    expect(lastLinesFromText('abcdef\nghijkl\n', true, 5)).toBe('ghijkl\n');
    expect(lastLinesFromText('abcdef\nghijkl\n', false, 5)).toBe('abcdef\nghijkl\n');
  });

  it('缺失文件返回空串而不是抛错', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'log-tail-'));
    expect(await readLogTail(path.join(dir, 'missing.log'))).toBe('');
    await rm(dir, { recursive: true, force: true });
  });

  it('真实文件按 2MB/5000 行上限读取', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'log-tail-real-'));
    const filePath = path.join(dir, 'app.log');
    const content = Array.from({ length: DEBUG_LOG_MAX_LINES + 120 }, (_, index) => `row-${index}`).join('\n');
    await writeFile(filePath, content, 'utf8');
    const tail = await readLogTail(filePath, { maxLines: DEBUG_LOG_MAX_LINES });
    expect(tail.split('\n')).toHaveLength(DEBUG_LOG_MAX_LINES);
    expect(tail.endsWith(`row-${DEBUG_LOG_MAX_LINES + 119}`)).toBe(true);
    await rm(dir, { recursive: true, force: true });
  });
});

describe('调试包环境变量脱敏', () => {
  it('只保留白名单内的非敏感变量', () => {
    const env = {
      NODE_ENV: 'production',
      PATH: 'C:\\secret\\path',
      LANG: 'zh_CN.UTF-8',
      UNKNOWN_FLAG: 'x',
    };
    expect(sanitizeDebugEnv(env)).toEqual({ NODE_ENV: 'production', LANG: 'zh_CN.UTF-8' });
    expect(DEBUG_ENV_ALLOWLIST).toContain('NODE_ENV');
  });

  it('敏感键名一律掩码，不泄露值', () => {
    const result = sanitizeDebugEnv({
      NODE_ENV: 'production',
      OPENAI_API_KEY: 'sk-live-123456',
      GITHUB_TOKEN: 'ghp_abcdef',
      DATABASE_URL: 'postgres://user:pass@host/db',
    });
    expect(result.OPENAI_API_KEY).toBe('[REDACTED]');
    expect(result.GITHUB_TOKEN).toBe('[REDACTED]');
    expect(result.DATABASE_URL).toBe('[REDACTED]');
    expect(JSON.stringify(result)).not.toContain('sk-live');
  });

  it('白名单内疑似凭据形态的值也脱敏', () => {
    const result = sanitizeDebugEnv({ NODE_ENV: 'sk-ant-api03-abcdefghijklmnop' });
    expect(result.NODE_ENV).toBe('[REDACTED]');
  });

  it('疑似密钥形态识别覆盖 JWT 与 PEM', () => {
    expect(looksLikeSecretValue('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig')).toBe(true);
    expect(looksLikeSecretValue('-----BEGIN PRIVATE KEY-----')).toBe(true);
    expect(looksLikeSecretValue('production')).toBe(false);
  });
});
