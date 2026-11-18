/**
 * @jest-environment node
 */
// info PL9 真实市场包全生命周期：真实打包（zip）+ Ed25519 签名 → 安装 → 贡献 → 检查更新 → 自动升级 → 禁用/启用 → 卸载
import { generateKeyPairSync, sign } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import JSZip from 'jszip';

jest.mock('../../../../nodeServer/server/ideAsync/workspaceRpc', () => ({
  readIdeWorkspaceRoot: () => null,
  readIdeRootForWindow: () => null,
}));

jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastToYunaWindows: () => undefined,
  getYunaWindowById: () => null,
}));

// info 自动升级走默认可信密钥来源：测试期用内存密钥表注入，签名校验仍走真实实现
const mockTrustedKeysHolder: { keys: Array<{ keyId: string; publicKey: string }> } = { keys: [] };
jest.mock('../../../../downloadPlugins/external/signature', () => ({
  loadTrustedPluginKeys: () => mockTrustedKeysHolder.keys,
}));

import {
  buildPluginRuntimeState,
  clearIdePluginStore,
  installFromMarketplace,
  listMarketplaceUpdates,
  runMarketplaceUpdates,
  setPluginEnabled,
  setUserPluginsRoot,
  uninstallPlugin,
} from '../PluginManagerService';
import { addLocalDirectoryMarketplace } from '../marketplaceStore';
import { buildPluginSignaturePayload } from '../pluginSignatureCore';
import { computePluginDigestSync, type PluginTrustedKey } from '../pluginIntegrityCore';
import { invalidatePluginRuntimeCache } from '../pluginRuntimeService';
import { readYunaPluginInstallMetaSync } from '../pluginFs';

/** 临时目录集合 */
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

/** 写插件包（技能内容带版本便于断言） */
async function writePackage(dir: string, version: string): Promise<void> {
  await fs.mkdir(path.join(dir, 'skills', 'demo'), { recursive: true });
  await fs.writeFile(
    path.join(dir, 'plugin.json'),
    JSON.stringify({ name: 'demo', version, description: '打包产出的市场插件', skills: ['skills'] }),
    'utf8',
  );
  await fs.writeFile(path.join(dir, 'skills', 'demo', 'SKILL.md'), `# demo ${version}`, 'utf8');
}

/** 为插件目录写真实 Ed25519 签名文件（摘要不含 plugin.sig） */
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
  await fs.writeFile(
    path.join(params.dir, 'plugin.sig'),
    JSON.stringify({
      version: 1,
      algorithm: 'ed25519',
      keyId: params.keyId,
      signature: sign(null, Buffer.from(payload), params.privateKey).toString('base64'),
    }),
    'utf8',
  );
}

/** 递归把目录写入 zip（rootName 为空时按文件相对路径落根） */
async function addDirectoryToZip(zip: JSZip, dir: string, rootName: string): Promise<void> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const absolute = path.join(dir, entry.name);
    const relative = rootName ? `${rootName}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      await addDirectoryToZip(zip, absolute, relative);
    } else if (entry.isFile()) {
      zip.file(relative, await fs.readFile(absolute));
    }
  }
}

/** 打成真实 zip 产物 */
async function packDirectory(sourceDir: string, zipFile: string, rootName: string): Promise<void> {
  const zip = new JSZip();
  await addDirectoryToZip(zip, sourceDir, rootName);
  await fs.writeFile(zipFile, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
}

/** 解压真实 zip 产物（拒绝越界路径） */
async function extractZip(zipFile: string, destDir: string): Promise<void> {
  const zip = await JSZip.loadAsync(await fs.readFile(zipFile));
  const resolvedRoot = path.resolve(destDir);
  for (const [name, entry] of Object.entries(zip.files)) {
    const target = path.resolve(resolvedRoot, name);
    const relative = path.relative(resolvedRoot, target);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error(`zip 条目越界: ${name}`);
    }
    if (entry.dir) {
      await fs.mkdir(target, { recursive: true });
      continue;
    }
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, await entry.async('nodebuffer'));
  }
}

/** 生产一份带签名与摘要的真实打包产物，并解压到独立市场目录 */
async function publishPackage(params: {
  version: string;
  keyId: string;
  privateKey: ReturnType<typeof generateKeyPairSync>['privateKey'];
}): Promise<{ marketRoot: string; artifactZip: string; digest: string }> {
  const bundleRoot = await createTempDir('yuna-pkg-bundle-');
  const pluginDir = path.join(bundleRoot, 'demo');
  await writePackage(pluginDir, params.version);
  await signPluginDir({
    dir: pluginDir,
    id: 'demo',
    version: params.version,
    keyId: params.keyId,
    privateKey: params.privateKey,
  });
  const digest = computePluginDigestSync(pluginDir);
  await fs.writeFile(
    path.join(bundleRoot, 'marketplace.json'),
    JSON.stringify({
      name: 'packaged-market',
      plugins: [{ name: 'demo', source: './demo', version: params.version, integrity: `sha256:${digest}` }],
    }),
    'utf8',
  );

  const artifactDir = await createTempDir('yuna-pkg-artifact-');
  const artifactZip = path.join(artifactDir, `demo-marketplace-${params.version}.zip`);
  await packDirectory(bundleRoot, artifactZip, '');
  const marketRoot = await createTempDir('yuna-pkg-market-');
  await extractZip(artifactZip, marketRoot);
  return { marketRoot, artifactZip, digest };
}

beforeEach(() => {
  clearIdePluginStore();
  invalidatePluginRuntimeCache();
  mockTrustedKeysHolder.keys = [];
});

afterEach(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
  tempDirs.length = 0;
});

describe('市场包全生命周期', () => {
  test('真实打包签名：安装 → 自动检查更新与升级 → 禁用/启用 → 卸载', async () => {
    const userRoot = await createTempDir('yuna-pkg-user-');
    setUserPluginsRoot(userRoot);
    const keys = createTestKeyPair('packaged-key');
    mockTrustedKeysHolder.keys = [keys.trusted];

    // info 1.0.0 走真实 zip 产物解压后的市场目录安装
    const v1 = await publishPackage({ version: '1.0.0', keyId: 'packaged-key', privateKey: keys.privateKey });
    await addLocalDirectoryMarketplace(v1.marketRoot);
    const installed = await installFromMarketplace({
      marketplaceName: 'packaged-market',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
      trustedKeys: [keys.trusted],
    });
    expect(installed.ok).toBe(true);
    const installDir = installed.installDir ?? '';
    expect(readYunaPluginInstallMetaSync(installDir)).toMatchObject({
      pluginName: 'demo',
      marketplaceName: 'packaged-market',
      version: '1.0.0',
      signatureStatus: 'verified',
      signatureKeyId: 'packaged-key',
      digest: v1.digest,
    });

    invalidatePluginRuntimeCache();
    const runtime = await buildPluginRuntimeState(null);
    expect(runtime.plugins[0]?.skills.map((skill) => skill.slug)).toContain('demo');

    // info 2.0.0 重新真实打包签名，自动升级仍走默认可信密钥来源（测试期注入）
    const v2 = await publishPackage({ version: '2.0.0', keyId: 'packaged-key', privateKey: keys.privateKey });
    await addLocalDirectoryMarketplace(v2.marketRoot);
    const updates = await listMarketplaceUpdates();
    expect(updates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ marketplaceName: 'packaged-market', pluginName: 'demo', to: '2.0.0' }),
      ]),
    );
    const auto = await runMarketplaceUpdates({ mode: 'auto', workspaceRoot: null });
    expect(auto.upgraded.length).toBeGreaterThanOrEqual(1);
    expect(auto.failed).toHaveLength(0);
    expect(readYunaPluginInstallMetaSync(installDir)?.version).toBe('2.0.0');
    expect(readYunaPluginInstallMetaSync(installDir)?.digest).toBe(v2.digest);
    expect(await fs.readFile(path.join(installDir, 'skills', 'demo', 'SKILL.md'), 'utf8')).toContain('2.0.0');

    // info 禁用 → 无贡献；重新启用 → 恢复
    await expect(setPluginEnabled(installDir, false)).resolves.toEqual({ ok: true });
    invalidatePluginRuntimeCache();
    expect((await buildPluginRuntimeState(null)).plugins).toHaveLength(0);
    await expect(setPluginEnabled(installDir, true)).resolves.toEqual({ ok: true });
    invalidatePluginRuntimeCache();
    expect((await buildPluginRuntimeState(null)).plugins).toHaveLength(1);

    // info 卸载 → 目录删除、运行态清空
    await expect(uninstallPlugin(installDir)).resolves.toMatchObject({ ok: true });
    await expect(fs.stat(installDir)).rejects.toBeTruthy();
    invalidatePluginRuntimeCache();
    expect((await buildPluginRuntimeState(null)).plugins).toHaveLength(0);
  });
});
