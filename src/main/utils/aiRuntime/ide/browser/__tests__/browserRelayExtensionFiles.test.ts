/**
 * @jest-environment node
 */

import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  readInstalledRelayExtensionInfo,
  writeRelayExtensionFiles,
} from '../browserRelayExtensionFiles';

describe('browserRelayExtensionFiles', () => {
  /** 临时工作根 */
  let root = '';

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(tmpdir(), 'yuna-relay-extension-'));
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('通过原子文件写入装配扩展并更新版本', async () => {
    const sourceDir = path.join(root, 'source');
    const targetDir = path.join(root, 'installed');
    await fs.mkdir(sourceDir, { recursive: true });
    await fs.writeFile(
      path.join(sourceDir, 'manifest.json'),
      JSON.stringify({ manifest_version: 3, name: 'Relay', version: '1.0.0' }),
      'utf8',
    );
    await writeRelayExtensionFiles({
      sourceDir,
      targetDir,
      engineVersion: '2.0.0',
    });
    const installed = await readInstalledRelayExtensionInfo(targetDir);
    expect(installed.installed).toBe(true);
    expect(installed.version).toBe('2.0.0');
    const leftovers = (await fs.readdir(root)).filter((name) => name.includes('.staging-'));
    expect(leftovers).toEqual([]);
  });
});
