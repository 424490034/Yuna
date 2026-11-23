/**
 * @jest-environment node
 */
import { mkdtemp, readFile, rm, stat, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadServerConfig } from '../config';
import { resolveBackupPaths } from '../backup/paths';
import { createBackup, inspectBackup, restoreBackup } from '../backup/service';

describe('备份与恢复', () => {
  let root = '';

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'yuna-backup-test-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  /**
   * 创建测试数据目录
   * @param dataDir 数据目录
   * @returns 配置
   */
  const prepare = async (dataDir: string) => {
    await mkdir(path.join(dataDir, 'plugins', 'packages', 'demo', '1.0.0'), {
      recursive: true,
    });
    await mkdir(path.join(dataDir, 'plugins', 'data', 'demo', 'fs'), {
      recursive: true,
    });
    await mkdir(path.join(dataDir, 'plugins', 'data', 'demo', 'secrets'), {
      recursive: true,
    });
    await writeFile(
      path.join(dataDir, 'server-settings.json'),
      '{"notifications":{"enabled":true}}\n',
    );
    await writeFile(path.join(dataDir, 'server-history.json'), '{"version":1,"tasks":[]}\n');
    await writeFile(path.join(dataDir, 'media-tasks.json'), '{"version":1,"tasks":[]}\n');
    await writeFile(
      path.join(dataDir, 'plugins', 'plugins-state.json'),
      '{"version":1,"plugins":{}}\n',
    );
    await writeFile(
      path.join(dataDir, 'plugins', 'packages', 'demo', '1.0.0', 'plugin.json'),
      '{"id":"demo"}\n',
    );
    await writeFile(
      path.join(dataDir, 'plugins', 'data', 'demo', 'fs', 'state.txt'),
      'state\n',
    );
    await writeFile(
      path.join(dataDir, 'plugins', 'data', 'demo', 'secrets', 'secret.key'),
      'secret\n',
    );
    return loadServerConfig({
      env: { YUNA_DATA_DIR: dataDir, YUNA_AUTH_TOKEN: 'test-token' },
      cwd: dataDir,
    });
  };

  it('创建归档并默认排除插件秘密', async () => {
    const dataDir = path.join(root, 'source');
    await mkdir(dataDir, { recursive: true });
    const config = await prepare(dataDir);
    const paths = resolveBackupPaths(config, {});
    const archivePath = path.join(root, 'backup.tar.gz');
    const result = await createBackup({ archivePath, paths });
    expect(result.manifest.includes).toContain('plugins');
    expect(result.manifest.excludes).toContain('plugin-secrets');
    const manifest = await inspectBackup(archivePath);
    const names = manifest.files.map((file) => file.path);
    expect(names).toContain('payload/config/server-settings.json');
    expect(names).toContain('payload/plugins/packages/demo/1.0.0/plugin.json');
    expect(names).toContain('payload/plugins/data/demo/fs/state.txt');
    expect(names.some((name) => name.includes('secrets'))).toBe(false);
    await expect(stat(archivePath)).resolves.toBeTruthy();
  });

  it('恢复归档并保持重启提示', async () => {
    const sourceDir = path.join(root, 'source');
    await mkdir(sourceDir, { recursive: true });
    const sourceConfig = await prepare(sourceDir);
    const sourcePaths = resolveBackupPaths(sourceConfig, {});
    const archivePath = path.join(root, 'backup.tar.gz');
    await createBackup({ archivePath, paths: sourcePaths });

    const targetDir = path.join(root, 'target');
    await mkdir(targetDir, { recursive: true });
    const targetConfig = loadServerConfig({
      env: { YUNA_DATA_DIR: targetDir, YUNA_AUTH_TOKEN: 'test-token' },
      cwd: targetDir,
    });
    const targetPaths = resolveBackupPaths(targetConfig, {});
    const dryRun = await restoreBackup({ archivePath, paths: targetPaths });
    expect(dryRun.applied).toBe(false);
    await expect(stat(targetPaths.settingsFile)).rejects.toBeTruthy();

    const applied = await restoreBackup({
      archivePath,
      paths: targetPaths,
      apply: true,
    });
    expect(applied.applied).toBe(true);
    expect(applied.restartRequired).toBe(true);
    expect(
      await readFile(targetPaths.settingsFile, 'utf8'),
    ).toContain('notifications');
    expect(
      await readFile(
        path.join(targetPaths.pluginsDir, 'data', 'demo', 'fs', 'state.txt'),
        'utf8',
      ),
    ).toBe('state\n');
    await expect(
      stat(path.join(targetPaths.pluginsDir, 'data', 'demo', 'secrets', 'secret.key')),
    ).rejects.toBeTruthy();
  });
});
