/**
 * @jest-environment node
 */
import { createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDownloadPluginRegistry } from '../../registry';
import { createMemoryDownloadPluginStore } from '../../__tests__/helpers/memoryStore';
import { createExternalPluginManager } from '../manager';
import { computePackageDigest } from '../packageDigest';
import {
  PLUGIN_SIGNATURE_FILE,
  buildPluginSignaturePayload,
  parseTrustedKeys,
  verifyPluginSignature,
  type PluginSignatureFile,
  type TrustedPluginKey,
} from '../signature';

/** 生成测试密钥 */
const createKeyPair = (): {
  publicKey: string;
  privateKey: string;
  keyId: string;
} => {
  const pair = generateKeyPairSync('ed25519');
  return {
    publicKey: pair.publicKey
      .export({ type: 'spki', format: 'pem' })
      .toString(),
    privateKey: pair.privateKey
      .export({ type: 'pkcs8', format: 'pem' })
      .toString(),
    keyId: 'test-key',
  };
};

/** 写入插件目录 */
const writePlugin = async (
  root: string,
  manifest: Record<string, unknown>,
): Promise<string> => {
  await fsp.mkdir(root, { recursive: true });
  await fsp.writeFile(
    path.join(root, 'plugin.json'),
    JSON.stringify(manifest),
    'utf8',
  );
  await fsp.writeFile(path.join(root, 'main.js'), '// plugin', 'utf8');
  return root;
};

/** 为插件目录生成签名 */
const signPlugin = async ({
  root,
  manifest,
  keyId,
  privateKey,
}: {
  root: string;
  manifest: { id: string; version: string };
  keyId: string;
  privateKey: string;
}): Promise<PluginSignatureFile> => {
  const digest = await computePackageDigest(root, {
    exclude: [PLUGIN_SIGNATURE_FILE],
  });
  const payload = buildPluginSignaturePayload({
    keyId,
    id: manifest.id,
    version: manifest.version,
    digest,
  });
  const signature = sign(null, Buffer.from(payload), privateKey).toString(
    'base64',
  );
  const file: PluginSignatureFile = {
    version: 1,
    algorithm: 'ed25519',
    keyId,
    signature,
  };
  await fsp.writeFile(
    path.join(root, PLUGIN_SIGNATURE_FILE),
    JSON.stringify(file),
    'utf8',
  );
  return file;
};

/** 测试插件清单 */
const manifest = {
  apiVersion: 2,
  id: 'example.signed',
  name: 'Signed plugin',
  version: '1.0.0',
  hooks: ['beforeCreate'],
  permissions: ['log'],
  config: [],
  rules: [
    {
      id: 'mirror',
      type: 'urlRewrite',
      match: { type: 'host', value: 'example.com' },
      replacement: 'https://mirror.example.net',
    },
  ],
};

/** 创建测试注册表 */
const createRegistry = () =>
  createDownloadPluginRegistry({
    store: createMemoryDownloadPluginStore(),
    definitions: [],
    now: () => 1700000000000,
  });

describe('download plugin signature', () => {
  let root = '';
  let keys: ReturnType<typeof createKeyPair>;

  beforeEach(async () => {
    root = await fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-dplugin-sig-'));
    keys = createKeyPair();
  });

  afterEach(async () => {
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('验签通过并返回受信密钥', async () => {
    const pluginRoot = await writePlugin(path.join(root, 'plugin'), manifest);
    await signPlugin({
      root: pluginRoot,
      manifest,
      keyId: keys.keyId,
      privateKey: keys.privateKey,
    });
    const digest = await computePackageDigest(pluginRoot, {
      exclude: [PLUGIN_SIGNATURE_FILE],
    });
    const trustedKeys: TrustedPluginKey[] = [
      { keyId: keys.keyId, publicKey: keys.publicKey },
    ];

    const result = await verifyPluginSignature({
      packageDir: pluginRoot,
      manifest,
      digest,
      trustedKeys,
    });
    expect(result.status).toBe('verified');
    expect(result.keyId).toBe(keys.keyId);
  });

  it('签名文件缺失时返回 missing', async () => {
    const pluginRoot = await writePlugin(path.join(root, 'plugin'), manifest);
    const digest = await computePackageDigest(pluginRoot, {
      exclude: [PLUGIN_SIGNATURE_FILE],
    });
    const result = await verifyPluginSignature({
      packageDir: pluginRoot,
      manifest,
      digest,
      trustedKeys: [],
    });
    expect(result.status).toBe('missing');
  });

  it('内容被篡改后摘要不一致导致验签失败', async () => {
    const pluginRoot = await writePlugin(path.join(root, 'plugin'), manifest);
    await signPlugin({
      root: pluginRoot,
      manifest,
      keyId: keys.keyId,
      privateKey: keys.privateKey,
    });
    await fsp.appendFile(path.join(pluginRoot, 'main.js'), '\n// changed', 'utf8');
    const digest = await computePackageDigest(pluginRoot, {
      exclude: [PLUGIN_SIGNATURE_FILE],
    });
    const result = await verifyPluginSignature({
      packageDir: pluginRoot,
      manifest,
      digest,
      trustedKeys: [{ keyId: keys.keyId, publicKey: keys.publicKey }],
    });
    expect(result.status).toBe('invalid');
  });

  it('未知 keyId 返回 untrusted', async () => {
    const pluginRoot = await writePlugin(path.join(root, 'plugin'), manifest);
    await signPlugin({
      root: pluginRoot,
      manifest,
      keyId: keys.keyId,
      privateKey: keys.privateKey,
    });
    const digest = await computePackageDigest(pluginRoot, {
      exclude: [PLUGIN_SIGNATURE_FILE],
    });
    const result = await verifyPluginSignature({
      packageDir: pluginRoot,
      manifest,
      digest,
      trustedKeys: [],
    });
    expect(result.status).toBe('untrusted');
  });

  it('撤销密钥后签名状态为 revoked', async () => {
    const pluginRoot = await writePlugin(path.join(root, 'plugin'), manifest);
    await signPlugin({
      root: pluginRoot,
      manifest,
      keyId: keys.keyId,
      privateKey: keys.privateKey,
    });
    const digest = await computePackageDigest(pluginRoot, {
      exclude: [PLUGIN_SIGNATURE_FILE],
    });
    const result = await verifyPluginSignature({
      packageDir: pluginRoot,
      manifest,
      digest,
      trustedKeys: [
        {
          keyId: keys.keyId,
          publicKey: keys.publicKey,
          revokedAt: '2025-01-01T00:00:00.000Z',
        },
      ],
      now: Date.parse('2025-06-01T00:00:00.000Z'),
    });
    expect(result.status).toBe('revoked');
  });

  it('未生效或过期密钥返回 expired', async () => {
    const pluginRoot = await writePlugin(path.join(root, 'plugin'), manifest);
    await signPlugin({
      root: pluginRoot,
      manifest,
      keyId: keys.keyId,
      privateKey: keys.privateKey,
    });
    const digest = await computePackageDigest(pluginRoot, {
      exclude: [PLUGIN_SIGNATURE_FILE],
    });
    const future = await verifyPluginSignature({
      packageDir: pluginRoot,
      manifest,
      digest,
      trustedKeys: [
        {
          keyId: keys.keyId,
          publicKey: keys.publicKey,
          notBefore: '2025-06-01T00:00:00.000Z',
        },
      ],
      now: Date.parse('2025-01-01T00:00:00.000Z'),
    });
    expect(future.status).toBe('expired');
    const past = await verifyPluginSignature({
      packageDir: pluginRoot,
      manifest,
      digest,
      trustedKeys: [
        {
          keyId: keys.keyId,
          publicKey: keys.publicKey,
          notAfter: '2025-01-01T00:00:00.000Z',
        },
      ],
      now: Date.parse('2025-06-01T00:00:00.000Z'),
    });
    expect(past.status).toBe('expired');
  });

  it('默认拒绝未签名插件安装', async () => {
    const baseDir = path.join(root, 'data');
    const pluginRoot = await writePlugin(path.join(root, 'plugin'), manifest);
    const manager = createExternalPluginManager({
      registry: createRegistry(),
      baseDir,
      trustedKeys: [{ keyId: keys.keyId, publicKey: keys.publicKey }],
    });
    await expect(manager.install(pluginRoot)).rejects.toThrow(
      '插件包缺少签名文件',
    );
  });

  it('安装签名插件并在重启后验签加载', async () => {
    const baseDir = path.join(root, 'data');
    const pluginRoot = await writePlugin(path.join(root, 'plugin'), manifest);
    await signPlugin({
      root: pluginRoot,
      manifest,
      keyId: keys.keyId,
      privateKey: keys.privateKey,
    });
    const trustedKeys: TrustedPluginKey[] = [
      { keyId: keys.keyId, publicKey: keys.publicKey },
    ];
    const manager = createExternalPluginManager({
      registry: createRegistry(),
      baseDir,
      trustedKeys,
    });
    const installed = await manager.install(pluginRoot);
    expect(installed.record.signatureStatus).toBe('verified');
    expect(installed.record.signatureKeyId).toBe(keys.keyId);

    const registry = createRegistry();
    const nextManager = createExternalPluginManager({
      registry,
      baseDir,
      trustedKeys,
    });
    const sync = await nextManager.sync();
    expect(sync.loaded).toEqual([manifest.id]);
    expect(sync.failed).toEqual([]);
    const item = nextManager
      .getDiagnostics()
      .plugins.find((plugin) => plugin.id === manifest.id);
    expect(item?.signature).toBe('verified');
    expect(item?.signatureKeyId).toBe(keys.keyId);
    expect(registry.has(manifest.id)).toBe(true);
  });

  it('已签名插件删除签名文件后拒绝加载', async () => {
    const baseDir = path.join(root, 'data');
    const pluginRoot = await writePlugin(path.join(root, 'plugin'), manifest);
    await signPlugin({
      root: pluginRoot,
      manifest,
      keyId: keys.keyId,
      privateKey: keys.privateKey,
    });
    const trustedKeys: TrustedPluginKey[] = [
      { keyId: keys.keyId, publicKey: keys.publicKey },
    ];
    const manager = createExternalPluginManager({
      registry: createRegistry(),
      baseDir,
      trustedKeys,
    });
    await manager.install(pluginRoot);
    await fsp.rm(
      path.join(baseDir, 'packages', manifest.id, manifest.version, 'plugin.sig'),
    );

    const registry = createRegistry();
    const nextManager = createExternalPluginManager({
      registry,
      baseDir,
      trustedKeys,
    });
    const sync = await nextManager.sync();
    expect(sync.loaded).toEqual([]);
    expect(sync.failed[0]?.error).toContain('缺少 plugin.sig');
    expect(registry.has(manifest.id)).toBe(false);
  });

  it('签名安装后篡改包内容会拒绝加载', async () => {
    const baseDir = path.join(root, 'data');
    const pluginRoot = await writePlugin(path.join(root, 'plugin'), manifest);
    await signPlugin({
      root: pluginRoot,
      manifest,
      keyId: keys.keyId,
      privateKey: keys.privateKey,
    });
    const trustedKeys: TrustedPluginKey[] = [
      { keyId: keys.keyId, publicKey: keys.publicKey },
    ];
    const manager = createExternalPluginManager({
      registry: createRegistry(),
      baseDir,
      trustedKeys,
    });
    await manager.install(pluginRoot);
    const installedMain = path.join(
      baseDir,
      'packages',
      manifest.id,
      manifest.version,
      'main.js',
    );
    await fsp.appendFile(installedMain, '\n// tampered', 'utf8');

    const registry = createRegistry();
    const nextManager = createExternalPluginManager({
      registry,
      baseDir,
      trustedKeys,
    });
    const sync = await nextManager.sync();
    expect(sync.loaded).toEqual([]);
    expect(sync.failed[0]?.error).toContain('完整性校验失败');
    expect(registry.has(manifest.id)).toBe(false);
  });

  it('解析可信密钥列表', () => {
    const parsed = parseTrustedKeys({
      version: 1,
      keys: [
        {
          keyId: keys.keyId,
          algorithm: 'ed25519',
          publicKey: keys.publicKey,
        },
      ],
    });
    expect(parsed).toHaveLength(1);
    expect(parsed[0].keyId).toBe(keys.keyId);
    expect(() => createPublicKey(parsed[0].publicKey)).not.toThrow();
  });
});
