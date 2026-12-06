/**
 * @jest-environment node
 */
/**
 * 插件安装链完整性测试：签名信任、哈希锁定、失败不产生部分安装。
 */
import { generateKeyPairSync, sign } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

jest.mock('../../../../nodeServer/server/ideAsync/workspaceRpc', () => ({
  readIdeWorkspaceRoot: () => null,
  readIdeRootForWindow: () => null,
}));

jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastToYunaWindows: () => undefined,
  getYunaWindowById: () => null,
}));

import {
  clearIdePluginStore,
  installFromMarketplace,
  installPluginFromDirectoryWithTrust,
  setUserPluginsRoot,
} from '../PluginManagerService';
import { addLocalDirectoryMarketplace } from '../marketplaceStore';
import { computePluginDigestSync, type PluginTrustedKey } from '../pluginIntegrityCore';
import { buildPluginSignaturePayload } from '../pluginSignatureCore';
import { readYunaPluginInstallMetaSync, writeJsonAtomic } from '../pluginFs';
import { getPluginRuntimeState, invalidatePluginRuntimeCache } from '../pluginRuntimeService';

/** 临时目录集合（afterEach 统一清理） */
const tempDirs: string[] = [];

/** 创建临时目录并登记清理 */
async function createTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/** 生成临时测试密钥（禁止使用真实密钥） */
function createTestKeyPair(keyId: string): {
  trusted: PluginTrustedKey;
  privateKey: ReturnType<typeof generateKeyPairSync>['privateKey'];
} {
  const pair = generateKeyPairSync('ed25519');
  return {
    trusted: {
      keyId,
      publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    },
    privateKey: pair.privateKey,
  };
}

/** 为插件源目录写入签名文件 */
async function signPluginSource(params: {
  dir: string;
  id: string;
  version: string;
  keyId: string;
  privateKey: ReturnType<typeof generateKeyPairSync>['privateKey'];
}): Promise<void> {
  const digest = computePluginDigestSync(params.dir);
  const payload = buildPluginSignaturePayload({
    keyId: params.keyId,
    id: params.id,
    version: params.version,
    digest,
  });
  writeJsonAtomic(path.join(params.dir, 'plugin.sig'), {
    version: 1,
    algorithm: 'ed25519',
    keyId: params.keyId,
    signature: sign(null, Buffer.from(payload), params.privateKey).toString('base64'),
  });
}

/** 写入插件目录与清单 */
async function writePluginDir(dir: string, name: string, body = 'v1'): Promise<void> {
  await fs.mkdir(path.join(dir, 'skills', 'demo'), { recursive: true });
  await fs.writeFile(
    path.join(dir, 'plugin.json'),
    JSON.stringify({ name, version: '1.0.0', skills: ['skills'] }),
    'utf-8',
  );
  await fs.writeFile(path.join(dir, 'skills', 'demo', 'SKILL.md'), body, 'utf-8');
}

/** 创建本地市场并返回市场根与内容根内的插件源目录 */
async function createMarketplace(params: {
  name: string;
  pluginName: string;
  pluginDir: string;
  integrity?: string;
}): Promise<{ marketRoot: string; sourceDir: string }> {
  const marketRoot = await createTempDir('yuna-integrity-mkt-');
  const sourceDir = path.join(marketRoot, params.pluginName);
  await fs.cp(params.pluginDir, sourceDir, { recursive: true });
  await fs.writeFile(
    path.join(marketRoot, 'marketplace.json'),
    JSON.stringify({
      name: params.name,
      plugins: [
        {
          name: params.pluginName,
          source: `./${params.pluginName}`,
          ...(params.integrity ? { integrity: params.integrity } : {}),
        },
      ],
    }),
    'utf-8',
  );
  await addLocalDirectoryMarketplace(marketRoot);
  return { marketRoot, sourceDir };
}

beforeEach(() => {
  clearIdePluginStore();
  invalidatePluginRuntimeCache();
});

afterEach(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
  tempDirs.length = 0;
});

describe('市场安装签名与信任', () => {
  it('可信密钥签名安装成功并写入校验状态与摘要', async () => {
    const userRoot = await createTempDir('yuna-integrity-user-');
    setUserPluginsRoot(userRoot);
    const keys = createTestKeyPair('trusted-key');
    const pluginDir = await createTempDir('yuna-integrity-src-');
    await writePluginDir(pluginDir, 'signed');
    await signPluginSource({ dir: pluginDir, id: 'signed', version: '1.0.0', keyId: 'trusted-key', privateKey: keys.privateKey });
    await createMarketplace({ name: 'signed-mkt', pluginName: 'signed', pluginDir });

    const result = await installFromMarketplace({
      marketplaceName: 'signed-mkt',
      pluginName: 'signed',
      scope: 'user',
      workspaceRoot: null,
      trustedKeys: [keys.trusted],
    });
    expect(result.ok).toBe(true);
    const meta = readYunaPluginInstallMetaSync(path.join(userRoot, 'signed'));
    expect(meta).toMatchObject({ signatureStatus: 'verified', signatureKeyId: 'trusted-key' });
    expect(meta?.digest).toMatch(/^[a-f0-9]{64}$/);
  });

  it('未信任来源拒绝安装，确认后放行并标记 untrusted', async () => {
    const userRoot = await createTempDir('yuna-integrity-user-');
    setUserPluginsRoot(userRoot);
    const keys = createTestKeyPair('unknown-key');
    const pluginDir = await createTempDir('yuna-integrity-src-');
    await writePluginDir(pluginDir, 'untrusted');
    await signPluginSource({ dir: pluginDir, id: 'untrusted', version: '1.0.0', keyId: 'unknown-key', privateKey: keys.privateKey });
    await createMarketplace({ name: 'untrusted-mkt', pluginName: 'untrusted', pluginDir });

    const denied = await installFromMarketplace({
      marketplaceName: 'untrusted-mkt',
      pluginName: 'untrusted',
      scope: 'user',
      workspaceRoot: null,
      trustedKeys: [],
    });
    expect(denied.ok).toBe(false);
    expect(denied.error).toBe('plugin-signature-untrusted');
    await expect(fs.stat(path.join(userRoot, 'untrusted'))).rejects.toThrow();

    const allowed = await installFromMarketplace({
      marketplaceName: 'untrusted-mkt',
      pluginName: 'untrusted',
      scope: 'user',
      workspaceRoot: null,
      trustedKeys: [],
      allowUntrusted: true,
    });
    expect(allowed.ok).toBe(true);
    expect(readYunaPluginInstallMetaSync(path.join(userRoot, 'untrusted'))?.signatureStatus).toBe('untrusted');
  });

  it('签名无效时拒绝并保留旧安装', async () => {
    const userRoot = await createTempDir('yuna-integrity-user-');
    setUserPluginsRoot(userRoot);
    const keys = createTestKeyPair('trusted-key');
    const pluginDir = await createTempDir('yuna-integrity-src-');
    await writePluginDir(pluginDir, 'tampered', 'old');
    const { sourceDir } = await createMarketplace({ name: 'tampered-mkt', pluginName: 'tampered', pluginDir });

    const first = await installFromMarketplace({
      marketplaceName: 'tampered-mkt',
      pluginName: 'tampered',
      scope: 'user',
      workspaceRoot: null,
    });
    expect(first.ok).toBe(true);

    await signPluginSource({ dir: sourceDir, id: 'tampered', version: '1.0.0', keyId: 'trusted-key', privateKey: keys.privateKey });
    await fs.writeFile(path.join(sourceDir, 'skills', 'demo', 'SKILL.md'), 'tampered', 'utf-8');

    const second = await installFromMarketplace({
      marketplaceName: 'tampered-mkt',
      pluginName: 'tampered',
      scope: 'user',
      workspaceRoot: null,
      trustedKeys: [keys.trusted],
    });
    expect(second.ok).toBe(false);
    expect(second.error).toBe('plugin-signature-invalid');
    await expect(fs.readFile(path.join(userRoot, 'tampered', 'skills', 'demo', 'SKILL.md'), 'utf-8')).resolves.toBe('old');
  });

  it('声明摘要不符时拒绝且不落部分安装', async () => {
    const userRoot = await createTempDir('yuna-integrity-user-');
    setUserPluginsRoot(userRoot);
    const pluginDir = await createTempDir('yuna-integrity-src-');
    await writePluginDir(pluginDir, 'hashed');
    await createMarketplace({
      name: 'hash-mkt',
      pluginName: 'hashed',
      pluginDir,
      integrity: `sha256:${'c'.repeat(64)}`,
    });

    const result = await installFromMarketplace({
      marketplaceName: 'hash-mkt',
      pluginName: 'hashed',
      scope: 'user',
      workspaceRoot: null,
    });
    expect(result.ok).toBe(false);
    expect(result.error).toBe('plugin-integrity-hash-mismatch');
    await expect(fs.stat(path.join(userRoot, 'hashed'))).rejects.toThrow();
  });
});

describe('安装后哈希锁定', () => {
  it('内容篡改后运行态拒绝贡献，直接安装也需信任确认', async () => {
    const userRoot = await createTempDir('yuna-integrity-user-');
    setUserPluginsRoot(userRoot);
    const pluginDir = await createTempDir('yuna-integrity-src-');
    await writePluginDir(pluginDir, 'locked');
    const installed = await installPluginFromDirectoryWithTrust({ sourceDir: pluginDir, scope: 'user' });
    expect(installed.ok).toBe(true);

    const before = await getPluginRuntimeState(null, { userPluginsRoot: userRoot, overrides: {} });
    const installedPlugin = before.plugins.find((plugin) => plugin.pluginName === 'locked');
    expect(installedPlugin).toBeDefined();
    const installDir = installedPlugin?.installDir ?? path.join(userRoot, 'locked');

    await fs.writeFile(path.join(installDir, 'skills', 'demo', 'SKILL.md'), 'changed', 'utf-8');
    invalidatePluginRuntimeCache();
    const after = await getPluginRuntimeState(null, { userPluginsRoot: userRoot, overrides: {} });
    expect(after.plugins.some((plugin) => plugin.pluginName === 'locked')).toBe(false);
  });

  it('本地直装未信任签名默认拒绝，确认后安装', async () => {
    const userRoot = await createTempDir('yuna-integrity-user-');
    setUserPluginsRoot(userRoot);
    const keys = createTestKeyPair('local-key');
    const pluginDir = await createTempDir('yuna-integrity-src-');
    await writePluginDir(pluginDir, 'local-signed');
    await signPluginSource({ dir: pluginDir, id: 'local-signed', version: '1.0.0', keyId: 'local-key', privateKey: keys.privateKey });

    const denied = await installPluginFromDirectoryWithTrust({
      sourceDir: pluginDir,
      scope: 'user',
      trustedKeys: [],
    });
    expect(denied).toEqual({ ok: false, error: 'plugin-signature-untrusted' });
    await expect(fs.stat(path.join(userRoot, 'local-signed'))).rejects.toThrow();

    const allowed = await installPluginFromDirectoryWithTrust({
      sourceDir: pluginDir,
      scope: 'user',
      trustedKeys: [],
      allowUntrusted: true,
    });
    expect(allowed.ok).toBe(true);
  });
});

describe('新版 dsh.bundle 形态插件安装', () => {
  it('仅有 dsh.bundle.patch 声明的插件可正常安装并被运行时识别', async () => {
    // info 该形态不声明 @deepseek-ai/cordis 对等依赖（对等依赖改为按具体能力包声明），
    // info 此前会被判为非插件目录而拒绝安装；此处验证整条安装入口已贯通
    const userRoot = await createTempDir('yuna-bundle-user-');
    setUserPluginsRoot(userRoot);
    const sourceDir = await createTempDir('yuna-bundle-src-');
    await fs.mkdir(path.join(sourceDir, 'lib'), { recursive: true });
    await fs.writeFile(
      path.join(sourceDir, 'package.json'),
      JSON.stringify({
        name: 'dsh-vendor-bundle',
        version: '0.7.2',
        main: 'lib/index.js',
        peerDependencies: { '@deepseek-ai/dsh-mcp-client': '>=0.2.1-rc.2 <0.3.0' },
        dsh: { bundle: { patch: './cordis.patch.yml' } },
      }),
      'utf-8',
    );
    await fs.writeFile(
      path.join(sourceDir, 'cordis.patch.yml'),
      "- insert:\n    - id: demo\n      name: dsh-vendor-bundle\n",
      'utf-8',
    );
    await fs.writeFile(
      path.join(sourceDir, 'lib', 'index.js'),
      'export const name = "demo"\nexport function apply() {}\n',
      'utf-8',
    );

    const installed = await installPluginFromDirectoryWithTrust({
      sourceDir,
      scope: 'user',
      allowUntrusted: true,
    });
    expect(installed.ok).toBe(true);

    invalidatePluginRuntimeCache();
    const state = await getPluginRuntimeState(null, { userPluginsRoot: userRoot, overrides: {} });
    expect(state.plugins.some((plugin) => plugin.pluginName === 'dsh-vendor-bundle')).toBe(true);
  });
});
