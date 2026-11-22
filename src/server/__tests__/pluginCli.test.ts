/**
 * @jest-environment node
 */
import { sign } from 'node:crypto';
import { readFile, rm, mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { initPlugin } from '../../../tools/plugin-cli/src/init';
import { generateKeyPair } from '../../../tools/plugin-cli/src/keygen';
import {
  importMarketplaceIndex,
  verifyMarketplaceIndexFile,
} from '../../../tools/plugin-cli/src/marketplace';
import { packagePlugin, sha256File } from '../../../tools/plugin-cli/src/package';
import { signPlugin } from '../../../tools/plugin-cli/src/sign';
import { validatePlugin } from '../../../tools/plugin-cli/src/validate';

describe('插件开发工具链', () => {
  let root = '';

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'yuna-plugin-cli-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('生成脚手架并通过校验与可复现打包', async () => {
    const directory = path.join(root, 'demo-plugin');
    const id = initPlugin({ directory, template: 'minimal' });
    expect(id).toBe('demo-plugin');
    const report = await validatePlugin(directory);
    expect(report.ok).toBe(true);
    expect(report.files).toBeGreaterThanOrEqual(4);

    const first = await packagePlugin({
      directory,
      output: path.join(root, 'first.yunaext'),
    });
    const second = await packagePlugin({
      directory,
      output: path.join(root, 'second.yunaext'),
    });
    expect(first.digest).toBe(second.digest);
    expect(sha256File(first.outputPath)).toBe(sha256File(second.outputPath));
    expect((await readFile(first.outputPath)).length).toBe(first.archiveBytes);
  });

  it('签名后可按可信密钥校验', async () => {
    const directory = path.join(root, 'signed-plugin');
    initPlugin({ directory, template: 'command' });
    generateKeyPair({ directory, keyId: 'local-dev' });
    const digest = signPlugin({
      directory,
      keyFile: path.join(directory, 'private-key.pem'),
      keyId: 'local-dev',
    });
    const report = await validatePlugin(directory, {
      trustedKeysFile: path.join(directory, 'trusted-keys.json'),
    });
    expect(report.signature).toBe('verified');
    expect(report.digest).toBe(digest);
  });

  it('声明式模板无需脚本入口', async () => {
    const directory = path.join(root, 'declarative-plugin');
    initPlugin({ directory, template: 'declarative' });
    const report = await validatePlugin(directory);
    expect(report.ok).toBe(true);
  });

  it('离线市场索引验签、导入与撤销', async () => {
    const keysDir = path.join(root, 'market-keys');
    generateKeyPair({ directory: keysDir, keyId: 'market-key' });
    const privateKey = await readFile(
      path.join(keysDir, 'private-key.pem'),
      'utf8',
    );
    const raw = JSON.stringify({
      schemaVersion: 1,
      sequence: 1,
      plugins: [{ id: 'demo.market', version: '1.0.0' }],
    });
    const indexFile = path.join(root, 'market-index.json');
    const signatureFile = path.join(root, 'market-index.json.sig');
    await writeFile(indexFile, raw, 'utf8');
    await writeFile(
      signatureFile,
      JSON.stringify({
        version: 1,
        algorithm: 'ed25519',
        keyId: 'market-key',
        signature: sign(null, Buffer.from(raw, 'utf8'), privateKey).toString(
          'base64',
        ),
      }),
      'utf8',
    );
    const trustedKeysFile = path.join(keysDir, 'trusted-keys.json');
    const verified = await verifyMarketplaceIndexFile({
      indexFile,
      signatureFile,
      trustedKeysFile,
    });
    expect(verified.status).toBe('verified');

    const dataDir = path.join(root, 'market-data');
    const imported = await importMarketplaceIndex({
      indexFile,
      signatureFile,
      trustedKeysFile,
      dataDir,
      url: 'https://plugins.example.com/index.json',
      channel: 'stable',
    });
    expect(imported.plugins).toBe(1);
    const cache = JSON.parse(
      await readFile(imported.cachePath, 'utf8'),
    ) as Record<string, unknown>;
    expect(cache.signerKeyId).toBe('market-key');

    const trust = JSON.parse(
      await readFile(trustedKeysFile, 'utf8'),
    ) as { keys: Array<Record<string, unknown>> };
    trust.keys[0].revokedAt = '2025-01-01T00:00:00.000Z';
    await writeFile(trustedKeysFile, JSON.stringify(trust), 'utf8');
    const revoked = await verifyMarketplaceIndexFile({
      indexFile,
      signatureFile,
      trustedKeysFile,
      now: Date.parse('2025-06-01T00:00:00.000Z'),
    });
    expect(revoked.status).toBe('revoked');
  });

  it('仓库示例插件通过校验', async () => {
    const report = await validatePlugin(
      path.join(process.cwd(), 'examples/download-plugins/hello-world'),
    );
    expect(report.id).toBe('example.hello-world');
    expect(report.ok).toBe(true);
  });
});
