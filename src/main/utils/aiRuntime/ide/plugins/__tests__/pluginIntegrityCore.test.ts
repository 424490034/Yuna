/**
 * @jest-environment node
 */
/**
 * 插件完整性测试：目录摘要、Ed25519 签名、信任门禁与哈希锁定。
 */
import { generateKeyPairSync, sign } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  computePluginDigestSync,
  computePluginFingerprintSync,
  getPluginIntegrityCacheStats,
  parsePluginIntegritySpec,
  resetPluginIntegrityCacheForTest,
  verifyInstalledPluginIntegrity,
  type PluginTrustedKey,
} from '../pluginIntegrityCore';
import { buildPluginSignaturePayload, verifyPluginPackageIntegrity } from '../pluginSignatureCore';
import { writeJsonAtomic } from '../pluginFs';

let root: string;
let pluginDir: string;

/** 生成临时测试密钥并导出可信公钥 */
function createTestKeyPair(keyId: string): {
  trusted: PluginTrustedKey;
  privateKey: ReturnType<typeof generateKeyPairSync>['privateKey'];
} {
  const pair = generateKeyPairSync('ed25519');
  const publicKey = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString();
  return { trusted: { keyId, publicKey }, privateKey: pair.privateKey };
}

/** 为插件目录写入签名文件（摘要覆盖除签名/元数据外的全部文件） */
function signPlugin(params: {
  dir: string;
  keyId: string;
  privateKey: ReturnType<typeof generateKeyPairSync>['privateKey'];
}): string {
  const digest = computePluginDigestSync(params.dir);
  const payload = buildPluginSignaturePayload({
    keyId: params.keyId,
    id: 'demo',
    version: '1.0.0',
    digest,
  });
  const signature = sign(null, Buffer.from(payload), params.privateKey).toString('base64');
  writeJsonAtomic(path.join(params.dir, 'plugin.sig'), {
    version: 1,
    algorithm: 'ed25519',
    keyId: params.keyId,
    signature,
  });
  return digest;
}

beforeEach(() => {
  resetPluginIntegrityCacheForTest();
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-integrity-'));
  pluginDir = path.join(root, 'demo');
  fs.mkdirSync(path.join(pluginDir, 'skills', 'alpha'), { recursive: true });
  writeJsonAtomic(path.join(pluginDir, 'plugin.json'), { name: 'demo', version: '1.0.0' });
  fs.writeFileSync(path.join(pluginDir, 'skills', 'alpha', 'SKILL.md'), 'body', 'utf8');
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('computePluginDigestSync', () => {
  it('内容变化改变摘要，元数据与签名文件不参与', () => {
    const first = computePluginDigestSync(pluginDir);
    writeJsonAtomic(path.join(pluginDir, '.yuna-plugin.json'), { disabled: true });
    writeJsonAtomic(path.join(pluginDir, 'plugin.sig'), { version: 1 });
    expect(computePluginDigestSync(pluginDir)).toBe(first);
    fs.writeFileSync(path.join(pluginDir, 'skills', 'alpha', 'SKILL.md'), 'changed', 'utf8');
    expect(computePluginDigestSync(pluginDir)).not.toBe(first);
  });

  it('解析完整性声明（sha256: 前缀或裸十六进制）', () => {
    const hex = 'a'.repeat(64);
    expect(parsePluginIntegritySpec(`sha256:${hex}`)).toBe(hex);
    expect(parsePluginIntegritySpec(hex)).toBe(hex);
    expect(parsePluginIntegritySpec('md5:abc')).toBeNull();
    expect(parsePluginIntegritySpec(123)).toBeNull();
  });
});

describe('verifyPluginPackageIntegrity', () => {
  it('可信密钥签名通过并返回摘要', () => {
    const keys = createTestKeyPair('test-key');
    const digest = signPlugin({ dir: pluginDir, keyId: 'test-key', privateKey: keys.privateKey });
    const result = verifyPluginPackageIntegrity({
      pluginDir,
      identity: { id: 'demo', version: '1.0.0' },
      trustedKeys: [keys.trusted],
    });
    expect(result).toMatchObject({ ok: true, signatureStatus: 'verified', keyId: 'test-key' });
    expect(result.digest).toBe(digest);
  });

  it('内容篡改导致签名无效', () => {
    const keys = createTestKeyPair('test-key');
    signPlugin({ dir: pluginDir, keyId: 'test-key', privateKey: keys.privateKey });
    fs.writeFileSync(path.join(pluginDir, 'skills', 'alpha', 'SKILL.md'), 'tampered', 'utf8');
    const result = verifyPluginPackageIntegrity({
      pluginDir,
      identity: { id: 'demo', version: '1.0.0' },
      trustedKeys: [keys.trusted],
    });
    expect(result.ok).toBe(false);
    expect(result.signatureStatus).toBe('invalid');
    expect(result.errorCode).toBe('plugin-signature-invalid');
  });

  it('未信任 keyId 需确认；确认后放行并标记 untrusted', () => {
    const keys = createTestKeyPair('unknown-key');
    signPlugin({ dir: pluginDir, keyId: 'unknown-key', privateKey: keys.privateKey });
    const denied = verifyPluginPackageIntegrity({
      pluginDir,
      identity: { id: 'demo', version: '1.0.0' },
      trustedKeys: [],
    });
    expect(denied).toMatchObject({ ok: false, signatureStatus: 'untrusted' });
    expect(denied.errorCode).toBe('plugin-signature-untrusted');

    const allowed = verifyPluginPackageIntegrity({
      pluginDir,
      identity: { id: 'demo', version: '1.0.0' },
      trustedKeys: [],
      allowUntrusted: true,
    });
    expect(allowed).toMatchObject({ ok: true, signatureStatus: 'untrusted' });
  });

  it('声明摘要与实际不符时拒绝', () => {
    const result = verifyPluginPackageIntegrity({
      pluginDir,
      identity: { id: 'demo', version: '1.0.0' },
      trustedKeys: [],
      expectedDigest: 'b'.repeat(64),
    });
    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe('plugin-integrity-hash-mismatch');
  });

  it('requireSignature 时缺失签名拒绝，缺省兼容未签名插件', () => {
    const compat = verifyPluginPackageIntegrity({
      pluginDir,
      identity: { id: 'demo', version: '1.0.0' },
      trustedKeys: [],
    });
    expect(compat).toMatchObject({ ok: true, signatureStatus: 'missing' });

    const strict = verifyPluginPackageIntegrity({
      pluginDir,
      identity: { id: 'demo', version: '1.0.0' },
      trustedKeys: [],
      requireSignature: true,
    });
    expect(strict).toMatchObject({ ok: false, signatureStatus: 'missing' });
    expect(strict.errorCode).toBe('plugin-signature-missing');
  });
});

describe('verifyInstalledPluginIntegrity 哈希锁定', () => {
  it('未锁定（无摘要）通过，锁定后内容变化拒绝', () => {
    expect(verifyInstalledPluginIntegrity(pluginDir, undefined)).toBe(true);
    const locked = computePluginDigestSync(pluginDir);
    expect(verifyInstalledPluginIntegrity(pluginDir, locked)).toBe(true);
    fs.writeFileSync(path.join(pluginDir, 'skills', 'alpha', 'SKILL.md'), 'changed', 'utf8');
    expect(verifyInstalledPluginIntegrity(pluginDir, locked)).toBe(false);
  });

  it('目录指纹只取 mtime+size，元数据/签名文件不参与', () => {
    const first = computePluginFingerprintSync(pluginDir);
    writeJsonAtomic(path.join(pluginDir, '.yuna-plugin.json'), { disabled: true });
    writeJsonAtomic(path.join(pluginDir, 'plugin.sig'), { version: 1 });
    expect(computePluginFingerprintSync(pluginDir)).toBe(first);
    fs.writeFileSync(path.join(pluginDir, 'skills', 'alpha', 'SKILL.md'), 'changed', 'utf8');
    expect(computePluginFingerprintSync(pluginDir)).not.toBe(first);
  });

  it('指纹未变时复用缓存结论，内容变化后缓存失效并拒绝', () => {
    const locked = computePluginDigestSync(pluginDir);
    expect(verifyInstalledPluginIntegrity(pluginDir, locked)).toBe(true);
    expect(verifyInstalledPluginIntegrity(pluginDir, locked)).toBe(true);
    expect(getPluginIntegrityCacheStats()).toMatchObject({ hits: 1, misses: 1 });
    fs.writeFileSync(path.join(pluginDir, 'skills', 'alpha', 'SKILL.md'), 'tampered-content', 'utf8');
    expect(verifyInstalledPluginIntegrity(pluginDir, locked)).toBe(false);
    expect(getPluginIntegrityCacheStats()).toMatchObject({ hits: 1, misses: 2 });
  });

  it('mtime 变化但内容未变时回退内容摘要仍放行', () => {
    const locked = computePluginDigestSync(pluginDir);
    expect(verifyInstalledPluginIntegrity(pluginDir, locked)).toBe(true);
    // info 仅触发目录指纹变化，内容摘要保持一致 → 走内容摘要回退，不应误判为篡改
    const future = new Date(Date.now() + 60_000);
    fs.utimesSync(path.join(pluginDir, 'skills', 'alpha', 'SKILL.md'), future, future);
    expect(verifyInstalledPluginIntegrity(pluginDir, locked)).toBe(true);
    expect(getPluginIntegrityCacheStats()).toMatchObject({ hits: 0, misses: 2 });
  });
});
