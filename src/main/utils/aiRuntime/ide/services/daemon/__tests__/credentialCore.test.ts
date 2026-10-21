import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { generateCredential, readOrCreateCredential } from '../credentialCore';

/** 凭据格式：64 位小写十六进制 */
const CREDENTIAL_PATTERN = /^[0-9a-f]{64}$/;

/** 创建临时目录并在用例结束后清理 */
async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  return dir;
}

describe('credentialCore 作用域凭据', () => {
  it('generateCredential 生成 64 位小写十六进制且两次结果不同', () => {
    const first = generateCredential();
    const second = generateCredential();
    expect(first).toMatch(CREDENTIAL_PATTERN);
    expect(second).toMatch(CREDENTIAL_PATTERN);
    expect(first).not.toBe(second);
  });

  it('readOrCreateCredential 在凭据文件不存在时创建并写入新凭据', async () => {
    const dir = await makeTempDir('credential-core-create-');
    try {
      const tokenPath = path.join(dir, 'token');
      const credential = await readOrCreateCredential(tokenPath);
      expect(credential).toMatch(CREDENTIAL_PATTERN);
      const onDisk = await fs.readFile(tokenPath, 'utf8');
      expect(onDisk).toBe(credential);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('readOrCreateCredential 对已存在的凭据文件复用原值且不覆盖', async () => {
    const dir = await makeTempDir('credential-core-existing-');
    try {
      const tokenPath = path.join(dir, 'token');
      const existing = 'existing-credential-value';
      await fs.writeFile(tokenPath, existing, 'utf8');
      const credential = await readOrCreateCredential(tokenPath);
      expect(credential).toBe(existing);
      const onDisk = await fs.readFile(tokenPath, 'utf8');
      expect(onDisk).toBe(existing);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('readOrCreateCredential 并发调用同一路径时结果一致', async () => {
    const dir = await makeTempDir('credential-core-concurrent-');
    try {
      const tokenPath = path.join(dir, 'token');
      const results = await Promise.all([
        readOrCreateCredential(tokenPath),
        readOrCreateCredential(tokenPath),
        readOrCreateCredential(tokenPath),
        readOrCreateCredential(tokenPath),
      ]);
      expect(new Set(results).size).toBe(1);
      const onDisk = await fs.readFile(tokenPath, 'utf8');
      expect(onDisk).toBe(results[0]);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
