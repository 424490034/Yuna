/**
 * @jest-environment node
 */
// info 插件生态全链路集成：安装 → 运行时贡献 → 升级 → 启停 → 签名信任 → 卸载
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
  buildPluginRuntimeState,
  clearIdePluginStore,
  installFromMarketplace,
  setPluginEnabled,
  setUserPluginsRoot,
  uninstallPlugin,
  upgradeMarketplacePlugin,
} from '../PluginManagerService';
import { addLocalDirectoryMarketplace } from '../marketplaceStore';
import { buildPluginSignaturePayload } from '../pluginSignatureCore';
import { computePluginDigestSync, type PluginTrustedKey } from '../pluginIntegrityCore';
import { invalidatePluginRuntimeCache } from '../pluginRuntimeService';
import { readYunaPluginInstallMetaSync, writeJsonAtomic } from '../pluginFs';

// info 用例临时目录集合
const tempDirs: string[] = [];

/** 创建并登记临时目录 */
async function createTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/** 生成测试密钥对 */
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

/** 为插件目录写签名文件 */
async function signPluginDir(params: {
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

/** 写插件目录（技能文件内容带版本便于断言） */
async function writePluginDir(dir: string, name: string, version: string): Promise<void> {
  await fs.mkdir(path.join(dir, 'skills', 'demo'), { recursive: true });
  await fs.writeFile(
    path.join(dir, 'plugin.json'),
    JSON.stringify({ name, version, description: '端到端测试插件', skills: ['skills'] }),
    'utf-8',
  );
  await fs.writeFile(path.join(dir, 'skills', 'demo', 'SKILL.md'), `# ${name} ${version}`, 'utf-8');
}

/** 写本地市场清单 */
async function writeMarketplace(root: string, name: string, plugins: Array<Record<string, unknown>>): Promise<void> {
  await fs.writeFile(path.join(root, 'marketplace.json'), JSON.stringify({ name, plugins }), 'utf-8');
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

describe('插件生态全链路', () => {
  test('签名插件：安装贡献 → 升级 → 启停 → 卸载', async () => {
    const userRoot = await createTempDir('yuna-e2e-user-');
    const marketRoot = await createTempDir('yuna-e2e-mkt-');
    setUserPluginsRoot(userRoot);
    const keys = createTestKeyPair('e2e-key');
    const pluginDir = path.join(marketRoot, 'demo');
    await writePluginDir(pluginDir, 'demo', '1.0.0');
    await signPluginDir({ dir: pluginDir, id: 'demo', version: '1.0.0', keyId: 'e2e-key', privateKey: keys.privateKey });
    await writeMarketplace(marketRoot, 'e2e-market', [{ name: 'demo', source: './demo' }]);
    await addLocalDirectoryMarketplace(marketRoot);

    // info 安装并校验签名元数据
    const installed = await installFromMarketplace({
      marketplaceName: 'e2e-market',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
      trustedKeys: [keys.trusted],
    });
    expect(installed.ok).toBe(true);
    const installDir = installed.installDir ?? '';
    expect(readYunaPluginInstallMetaSync(installDir)).toMatchObject({
      pluginName: 'demo',
      marketplaceName: 'e2e-market',
      version: '1.0.0',
      signatureStatus: 'verified',
      signatureKeyId: 'e2e-key',
    });

    // info 运行时贡献可见
    invalidatePluginRuntimeCache();
    const runtime = await buildPluginRuntimeState(null);
    expect(runtime.plugins).toHaveLength(1);
    expect(runtime.plugins[0]).toMatchObject({ installDir, scope: 'user' });
    expect(runtime.plugins[0].skills.map((skill) => skill.slug)).toContain('demo');

    // info 升级到 2.0.0（重新登记市场清单后按目录版本升级）
    const upgradedDir = path.join(marketRoot, 'demo');
    await writePluginDir(upgradedDir, 'demo', '2.0.0');
    await signPluginDir({ dir: upgradedDir, id: 'demo', version: '2.0.0', keyId: 'e2e-key', privateKey: keys.privateKey });
    await writeMarketplace(marketRoot, 'e2e-market', [{ name: 'demo', source: './demo' }]);
    await addLocalDirectoryMarketplace(marketRoot);
    const upgraded = await upgradeMarketplacePlugin({
      marketplaceName: 'e2e-market',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
      trustedKeys: [keys.trusted],
    });
    expect(upgraded.ok).toBe(true);
    expect(readYunaPluginInstallMetaSync(installDir)?.version).toBe('2.0.0');
    expect(await fs.readFile(path.join(installDir, 'skills', 'demo', 'SKILL.md'), 'utf-8')).toContain('2.0.0');

    // info 停用后运行时不再贡献
    await expect(setPluginEnabled(installDir, false)).resolves.toEqual({ ok: true });
    invalidatePluginRuntimeCache();
    const disabledRuntime = await buildPluginRuntimeState(null);
    expect(disabledRuntime.plugins).toHaveLength(0);

    // info 重新启用恢复贡献
    await expect(setPluginEnabled(installDir, true)).resolves.toEqual({ ok: true });
    invalidatePluginRuntimeCache();
    const enabledRuntime = await buildPluginRuntimeState(null);
    expect(enabledRuntime.plugins.map((plugin) => plugin.installDir)).toEqual([installDir]);

    // info 卸载后目录删除且运行时清空
    await expect(uninstallPlugin(installDir)).resolves.toMatchObject({ ok: true });
    await expect(fs.stat(installDir)).rejects.toBeTruthy();
    invalidatePluginRuntimeCache();
    const removedRuntime = await buildPluginRuntimeState(null);
    expect(removedRuntime.plugins).toHaveLength(0);
  });

  test('未信任签名默认拒绝，显式确认后可安装', async () => {
    const userRoot = await createTempDir('yuna-e2e-user-');
    const marketRoot = await createTempDir('yuna-e2e-mkt-');
    setUserPluginsRoot(userRoot);
    const unknown = createTestKeyPair('unknown-key');
    const pluginDir = path.join(marketRoot, 'untrusted');
    await writePluginDir(pluginDir, 'untrusted', '1.0.0');
    await signPluginDir({ dir: pluginDir, id: 'untrusted', version: '1.0.0', keyId: 'unknown-key', privateKey: unknown.privateKey });
    await writeMarketplace(marketRoot, 'untrusted-market', [{ name: 'untrusted', source: './untrusted' }]);
    await addLocalDirectoryMarketplace(marketRoot);

    const rejected = await installFromMarketplace({
      marketplaceName: 'untrusted-market',
      pluginName: 'untrusted',
      scope: 'user',
      workspaceRoot: null,
      trustedKeys: [],
    });
    expect(rejected).toMatchObject({ ok: false, error: 'plugin-signature-untrusted' });
    const rejectedDir = path.join(userRoot, 'untrusted');
    await expect(fs.stat(rejectedDir)).rejects.toBeTruthy();

    const accepted = await installFromMarketplace({
      marketplaceName: 'untrusted-market',
      pluginName: 'untrusted',
      scope: 'user',
      workspaceRoot: null,
      trustedKeys: [],
      allowUntrusted: true,
    });
    expect(accepted.ok).toBe(true);
    expect(readYunaPluginInstallMetaSync(accepted.installDir ?? '')?.signatureStatus).toBe('untrusted');
  });
});
