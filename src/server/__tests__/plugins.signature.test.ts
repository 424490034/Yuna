/** @jest-environment node */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { computePackageDigest } from '../../main/utils/downloadPlugins/external/packageDigest';
import {
  PLUGIN_SIGNATURE_FILE,
  verifyPluginSignature,
} from '../core/plugins/signature';
import {
  BUILTIN_TRUST_ANCHOR,
  resolveHeadlessTrustRoot,
} from '../core/plugins/trustRoot';
import {
  createManifest,
  createTempDir,
  createTestKeyPair,
  createTrustAnchor,
  signPluginDirectory,
  toTrustedKey,
  writePluginDirectory,
} from './helpers/pluginFixtures';

describe('headless plugin trust root and signature', () => {
  it('默认仅使用只读内置信任锚', () => {
    const resolution = resolveHeadlessTrustRoot();
    expect(resolution.status).toBe('ok');
    expect(resolution.source).toBe('builtin');
    expect(resolution.keyIds).toEqual(['yuna-official-2026-01']);
    expect(BUILTIN_TRUST_ANCHOR.keys).toHaveLength(1);
  });

  it('支持显式注入信任锚并失败关闭', () => {
    const pair = createTestKeyPair();
    const injected = resolveHeadlessTrustRoot({
      anchor: createTrustAnchor([pair]),
    });
    expect(injected.status).toBe('ok');
    expect(injected.source).toBe('injected');
    expect(injected.keyIds).toEqual([pair.keyId]);
    const invalid = resolveHeadlessTrustRoot({ anchor: { version: 1 } });
    expect(invalid.status).toBe('invalid');
    expect(invalid.keys).toHaveLength(0);
  });

  it('校验签名、未信任密钥与摘要篡改', async () => {
    const root = await createTempDir('plugin-signature');
    const pair = createTestKeyPair();
    const manifest = createManifest();
    const directory = await writePluginDirectory(
      path.join(root, 'plugin'),
      manifest,
    );
    await signPluginDirectory(
      directory,
      { id: String(manifest.id), version: String(manifest.version) },
      pair,
    );
    const digest = await computePackageDigest(directory, {
      exclude: [PLUGIN_SIGNATURE_FILE],
    });
    const verified = await verifyPluginSignature({
      packageDir: directory,
      manifest: { id: String(manifest.id), version: String(manifest.version) },
      digest,
      trustedKeys: [toTrustedKey(pair)],
    });
    expect(verified.status).toBe('verified');

    const untrusted = await verifyPluginSignature({
      packageDir: directory,
      manifest: { id: String(manifest.id), version: String(manifest.version) },
      digest,
      trustedKeys: [toTrustedKey(createTestKeyPair('other-key'))],
    });
    expect(untrusted.status).toBe('untrusted');

    await fsp.appendFile(
      path.join(directory, 'main.js'),
      '\n// tampered',
      'utf8',
    );
    const tamperedDigest = await computePackageDigest(directory, {
      exclude: [PLUGIN_SIGNATURE_FILE],
    });
    const invalid = await verifyPluginSignature({
      packageDir: directory,
      manifest: { id: String(manifest.id), version: String(manifest.version) },
      digest: tamperedDigest,
      trustedKeys: [toTrustedKey(pair)],
    });
    expect(invalid.status).toBe('invalid');
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('缺失签名时返回 missing', async () => {
    const root = await createTempDir('plugin-missing-signature');
    const manifest = createManifest();
    const directory = await writePluginDirectory(
      path.join(root, 'plugin'),
      manifest,
    );
    const digest = await computePackageDigest(directory);
    const result = await verifyPluginSignature({
      packageDir: directory,
      manifest: { id: String(manifest.id), version: String(manifest.version) },
      digest,
      trustedKeys: [],
    });
    expect(result.status).toBe('missing');
    await fsp.rm(root, { recursive: true, force: true });
  });
});
