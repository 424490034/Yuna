/**
 * 分享包上传测试
 *
 * 覆盖：校验和二次核对、默认本地、gist 显式开启、断网回退、令牌密文存储。
 */

import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createSharePackage } from '../sharePackageCore';
import { createShareGistTokenStore } from '../shareGistTokenStore';
import { uploadSharePackage } from '../shareUploadCore';
import type { ShareUploadDeps } from '../shareUploadTypes';
import { ShareGistUploadError } from '../shareUploadTypes';

/** 构造测试密封包 */
function createPackage(): { text: string; checksum: string } {
  const created = createSharePackage({
    schema: 'yuna-session-share',
    schemaVersion: 1,
    title: '测试会话',
    createdAt: 1_700_000_000_000,
    context: {},
    messages: [{ role: 'user', content: '你好' }],
  });
  return { text: created.text, checksum: created.checksum };
}

/** 构造上传依赖 */
function createDeps(overrides: Partial<ShareUploadDeps> = {}): {
  deps: ShareUploadDeps;
  written: string[];
  state: { gistCalls: number };
} {
  const written: string[] = [];
  const state = { gistCalls: 0 };
  const deps: ShareUploadDeps = {
    writeLocal: async ({ text }) => {
      written.push(text);
      return '/tmp/share.yshare';
    },
    uploadGist: async () => {
      state.gistCalls += 1;
      return 'https://gist.github.com/abc123';
    },
    readGistToken: async () => undefined,
    ...overrides,
  };
  return { deps, written, state };
}

describe('分享包上传', () => {
  it('默认写入本地并通过校验和核对', async () => {
    const pkg = createPackage();
    const harness = createDeps();
    const result = await uploadSharePackage(
      { packageText: pkg.text, expectedChecksum: pkg.checksum },
      harness.deps,
    );

    expect(result).toMatchObject({ ok: true, method: 'local', path: '/tmp/share.yshare' });
    expect(result.checksum).toBe(pkg.checksum);
    expect(harness.written).toHaveLength(1);
  });

  it('加密包携带口令可上传，缺口令拒绝上传', async () => {
    const created = createSharePackage(
      {
        schema: 'yuna-session-share',
        schemaVersion: 1,
        title: '加密会话',
        createdAt: 1_700_000_000_000,
        context: {},
        messages: [{ role: 'user', content: '加密内容' }],
      },
      { passphrase: '上传口令' },
    );
    const harness = createDeps();
    const ok = await uploadSharePackage(
      { packageText: created.text, expectedChecksum: created.checksum, passphrase: '上传口令' },
      harness.deps,
    );
    const missing = await uploadSharePackage(
      { packageText: created.text, expectedChecksum: created.checksum },
      harness.deps,
    );

    expect(ok).toMatchObject({ ok: true, method: 'local' });
    expect(missing).toMatchObject({ ok: false, code: 'MISSING_PASSPHRASE' });
    expect(harness.written).toHaveLength(1);
  });

  it('校验和被篡改时拒绝上传且不落盘', async () => {
    const pkg = createPackage();
    const harness = createDeps();
    const lines = pkg.text.split('\n');
    lines[1] = `${lines[1].slice(0, -2)}AA`;
    const result = await uploadSharePackage({ packageText: lines.join('\n') }, harness.deps);

    expect(result.ok).toBe(false);
    expect(result.code).toBe('CHECKSUM_MISMATCH');
    expect(harness.written).toHaveLength(0);
  });

  it('调用方预期校验和不匹配时拒绝上传', async () => {
    const pkg = createPackage();
    const harness = createDeps();
    const result = await uploadSharePackage(
      { packageText: pkg.text, expectedChecksum: 'deadbeef' },
      harness.deps,
    );

    expect(result.ok).toBe(false);
    expect(result.code).toBe('CHECKSUM_MISMATCH');
    expect(harness.written).toHaveLength(0);
  });

  it('gist 未显式开启时回退本地', async () => {
    const pkg = createPackage();
    const harness = createDeps({ readGistToken: async () => 'token' });
    const result = await uploadSharePackage(
      { packageText: pkg.text, method: 'gist', gistEnabled: false },
      harness.deps,
    );

    expect(result).toMatchObject({ ok: true, method: 'local', fallback: true });
    expect(result.warnings.map((item) => item.code)).toContain('GIST_NOT_ENABLED');
    expect(harness.state.gistCalls).toBe(0);
  });

  it('gist 缺少令牌时回退本地', async () => {
    const pkg = createPackage();
    const harness = createDeps();
    const result = await uploadSharePackage(
      { packageText: pkg.text, method: 'gist', gistEnabled: true },
      harness.deps,
    );

    expect(result).toMatchObject({ ok: true, method: 'local', fallback: true });
    expect(result.warnings.map((item) => item.code)).toContain('GIST_TOKEN_MISSING');
  });

  it('断网上传失败时明确告警并回退本地', async () => {
    const pkg = createPackage();
    const harness = createDeps({
      readGistToken: async () => 'token',
      uploadGist: async () => {
        throw new ShareGistUploadError('network', '请求超时');
      },
    });
    const result = await uploadSharePackage(
      { packageText: pkg.text, method: 'gist', gistEnabled: true },
      harness.deps,
    );

    expect(result).toMatchObject({ ok: true, method: 'local', fallback: true });
    expect(result.warnings.map((item) => item.code)).toContain('GIST_NETWORK_FAILED');
  });

  it('gist 成功时返回 gist 地址', async () => {
    const pkg = createPackage();
    const harness = createDeps({ readGistToken: async () => 'token' });
    const result = await uploadSharePackage(
      { packageText: pkg.text, method: 'gist', gistEnabled: true },
      harness.deps,
    );

    expect(result).toMatchObject({
      ok: true,
      method: 'gist',
      url: 'https://gist.github.com/abc123',
      fallback: false,
    });
  });
});

describe('gist 令牌安全存储', () => {
  it('落盘为密文且可读回、可清除', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'gist-token-'));
    const filePath = path.join(root, 'gist-token.bin');
    const store = createShareGistTokenStore({
      filePath,
      crypto: {
        isAvailable: () => true,
        encrypt: (plain) => Buffer.from(`cipher:${plain}`).toString('base64'),
        decrypt: (cipher) => Buffer.from(cipher, 'base64').toString('utf8').replace(/^cipher:/, ''),
      },
    });

    await store.write('ghp_secret_token');
    const raw = await fs.readFile(filePath, 'utf8');
    expect(raw).not.toContain('ghp_secret_token');
    expect(await store.read()).toBe('ghp_secret_token');

    await store.clear();
    expect(await store.read()).toBeUndefined();
    await fs.rm(root, { recursive: true, force: true });
  });

  it('安全存储不可用时拒绝写入明文', async () => {
    const store = createShareGistTokenStore({
      filePath: path.join(os.tmpdir(), 'unused-token.bin'),
      crypto: {
        isAvailable: () => false,
        encrypt: (plain) => plain,
        decrypt: (cipher) => cipher,
      },
    });

    await expect(store.write('token')).rejects.toThrow('安全存储不可用');
  });
});

