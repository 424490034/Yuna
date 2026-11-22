/** @jest-environment node */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createHeadlessPluginManager } from '../core/plugins/manager';
import { createMemoryPluginStore } from '../core/plugins/store';
import {
  createManifest,
  createTempDir,
  createTestKeyPair,
  signPluginDirectory,
  toTrustedKey,
  writePluginDirectory,
  zipPluginDirectory,
} from './helpers/pluginFixtures';

describe('headless plugin lifecycle', () => {
  let root = '';
  const pair = createTestKeyPair();
  const createManager = (allowUnsigned = false) =>
    createHeadlessPluginManager({
      baseDir: path.join(root, 'plugins'),
      store: createMemoryPluginStore(),
      trustedKeys: [toTrustedKey(pair)],
      allowUnsigned,
      now: () => 1_700_000_000_000,
    });

  beforeEach(async () => {
    root = await createTempDir('plugin-lifecycle');
  });

  afterEach(async () => {
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('安装、列表、详情、启用禁用、更新与卸载', async () => {
    const manager = createManager();
    const manifest = createManifest({
      permissions: ['log', 'notify'],
      optionalPermissions: ['http'],
      hostPermissions: ['https://example.com/files/*'],
    });
    const directory = await writePluginDirectory(
      path.join(root, 'v1'),
      manifest,
    );
    await signPluginDirectory(
      directory,
      { id: String(manifest.id), version: String(manifest.version) },
      pair,
    );
    const installed = await manager.install(directory);
    expect(installed.plugin.manifest.id).toBe('example.plugin');
    expect(installed.plugin.enabled).toBe(true);
    expect(manager.list()).toHaveLength(1);
    expect(manager.get('example.plugin')?.manifest.version).toBe('1.0.0');
    expect(manager.getCapabilities('example.plugin')).not.toContain('http');

    const disabled = manager.setEnabled('example.plugin', false);
    expect(disabled.enabled).toBe(false);
    expect(manager.setEnabled('example.plugin', true).enabled).toBe(true);

    const nextManifest = createManifest({ version: '1.1.0' });
    const nextDirectory = await writePluginDirectory(
      path.join(root, 'v2'),
      nextManifest,
    );
    await signPluginDirectory(
      nextDirectory,
      {
        id: String(nextManifest.id),
        version: String(nextManifest.version),
      },
      pair,
    );
    const updated = await manager.update('example.plugin', nextDirectory);
    expect(updated.plugin.manifest.version).toBe('1.1.0');

    const diagnostics = manager.getDiagnostics();
    expect(diagnostics.totals.installed).toBe(1);
    expect(diagnostics.plugins[0].integrity).toBe('ok');
    expect(diagnostics.plugins[0].signature).toBe('verified');
    expect(diagnostics.plugins[0].hostPermissionRisk).toBe('low');

    await manager.uninstall('example.plugin');
    expect(manager.list()).toHaveLength(0);
    expect(manager.getDiagnostics().totals.installed).toBe(0);
    manager.dispose();
  });

  it('拒绝非 Yuna 引擎清单并返回专用错误码', async () => {
    const manager = createManager();
    const directory = await writePluginDirectory(
      path.join(root, 'non-yuna-engine'),
      createManifest({
        id: 'example.non-yuna',
        engines: { host: '>=1.0.0' },
      }),
    );
    await expect(manager.install(directory)).rejects.toMatchObject({
      code: 'PLUGIN_ENGINE_UNSUPPORTED',
    });
    manager.dispose();
  });

  it('拒绝不兼容 engines、缺失签名与低版本更新', async () => {
    const manager = createManager();
    const incompatible = createManifest({
      id: 'example.incompatible',
      engines: { yuna: '>=99.0.0' },
    });
    const incompatibleDir = await writePluginDirectory(
      path.join(root, 'incompatible'),
      incompatible,
    );
    await signPluginDirectory(
      incompatibleDir,
      {
        id: String(incompatible.id),
        version: String(incompatible.version),
      },
      pair,
    );
    await expect(manager.install(incompatibleDir)).rejects.toMatchObject({
      code: 'PLUGIN_ENGINE_INCOMPATIBLE',
    });

    const unsignedDir = await writePluginDirectory(
      path.join(root, 'unsigned'),
      createManifest({ id: 'example.unsigned' }),
    );
    await expect(manager.install(unsignedDir)).rejects.toMatchObject({
      code: 'PLUGIN_SIGNATURE_MISSING',
    });

    const manifest = createManifest({ id: 'example.versioned' });
    const directory = await writePluginDirectory(
      path.join(root, 'versioned'),
      manifest,
    );
    await signPluginDirectory(
      directory,
      { id: String(manifest.id), version: String(manifest.version) },
      pair,
    );
    await manager.install(directory);
    const downgrade = createManifest({
      id: 'example.versioned',
      version: '0.9.0',
    });
    const downgradeDir = await writePluginDirectory(
      path.join(root, 'downgrade'),
      downgrade,
    );
    await signPluginDirectory(
      downgradeDir,
      {
        id: String(downgrade.id),
        version: String(downgrade.version),
      },
      pair,
    );
    await expect(
      manager.update('example.versioned', downgradeDir),
    ).rejects.toMatchObject({ code: 'PLUGIN_VERSION_CONFLICT' });
    manager.dispose();
  });

  it('支持 zip 安装并允许显式未签名兼容', async () => {
    const manager = createManager(true);
    const manifest = createManifest({ id: 'example.zip' });
    const directory = await writePluginDirectory(
      path.join(root, 'zip-source'),
      manifest,
    );
    const zipPath = path.join(root, 'plugin.zip');
    await zipPluginDirectory(directory, zipPath);
    const installed = await manager.install(zipPath);
    expect(installed.record.sourceType).toBe('zip');
    expect(installed.record.signatureStatus).toBe('missing');
    expect(manager.getDiagnostics().signaturePolicy.allowUnsigned).toBe(true);
    manager.dispose();
  });
});
