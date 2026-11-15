/**
 * @jest-environment node
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { provisionOperatorToken } from '../auth/operatorToken';

describe('operator token', () => {
  let tempDir = '';

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'yuna-operator-token-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('本机回环默认免密', () => {
    const result = provisionOperatorToken({
      dataDir: tempDir,
      bindLoopback: true,
      env: {},
    });
    expect(result.token).toBe('');
    expect(result.source).toBe('none');
  });

  it('非回环自动生成并复用文件令牌', () => {
    const first = provisionOperatorToken({
      dataDir: tempDir,
      bindLoopback: false,
      env: {},
    });
    expect(first.token).toHaveLength(43);
    expect(first.source).toBe('file');
    const saved = readFileSync(first.filePath, 'utf8').trim();
    expect(saved).toBe(first.token);

    const second = provisionOperatorToken({
      dataDir: tempDir,
      bindLoopback: false,
      env: {},
    });
    expect(second.token).toBe(first.token);
  });

  it('环境变量优先', () => {
    const result = provisionOperatorToken({
      dataDir: tempDir,
      bindLoopback: false,
      env: { YUNA_AUTH_TOKEN: 'env-token' },
    });
    expect(result.token).toBe('env-token');
    expect(result.source).toBe('env');
  });
});
