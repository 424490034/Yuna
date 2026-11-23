/**
 * @jest-environment node
 */
/**
 * pluginDirSnapshot 单测：清单/元数据一次解析、文件戳失效与大插件集扫描计数。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { writeJsonAtomic } from '../pluginFs';
import {
  getPluginDirSnapshotStats,
  readPluginDirSnapshotSync,
  resetPluginDirSnapshotCacheForTest,
} from '../pluginDirSnapshot';
import { resetPluginIntegrityCacheForTest } from '../pluginIntegrityCore';

/** 临时根目录 */
let root: string;

beforeEach(() => {
  resetPluginDirSnapshotCacheForTest();
  resetPluginIntegrityCacheForTest();
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-plugin-snapshot-'));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/** 写入一个双生态插件目录 */
function writePlugin(dirName: string, payload: Record<string, unknown>): string {
  const pluginDir = path.join(root, dirName);
  fs.mkdirSync(pluginDir, { recursive: true });
  writeJsonAtomic(path.join(pluginDir, 'plugin.json'), payload);
  return pluginDir;
}

describe('pluginDirSnapshot', () => {
  it('同一目录文件戳未变化时复用快照，不重复读取清单', () => {
    const pluginDir = writePlugin('demo', { name: 'demo', version: '1.0.0', description: 'first' });
    const first = readPluginDirSnapshotSync(pluginDir);
    const second = readPluginDirSnapshotSync(pluginDir);
    expect(second).toBe(first);
    expect(getPluginDirSnapshotStats()).toMatchObject({ misses: 1, hits: 1, diskReads: 1 });
  });

  it('清单内容变化后指纹失效并重新解析', () => {
    const pluginDir = writePlugin('demo', { name: 'demo', version: '1.0.0', description: 'first' });
    expect(readPluginDirSnapshotSync(pluginDir).rawManifest).toMatchObject({ description: 'first' });
    writeJsonAtomic(path.join(pluginDir, 'plugin.json'), {
      name: 'demo',
      version: '1.1.0',
      description: 'second-version',
    });
    const updated = readPluginDirSnapshotSync(pluginDir);
    expect(updated.rawManifest).toMatchObject({ version: '1.1.0', description: 'second-version' });
    expect(getPluginDirSnapshotStats()).toMatchObject({ misses: 2, hits: 0 });
  });

  it('安装元数据变化后快照失效并回显新的停用状态', () => {
    const pluginDir = writePlugin('demo', { name: 'demo', version: '1.0.0' });
    expect(readPluginDirSnapshotSync(pluginDir).installMeta).toBeNull();
    writeJsonAtomic(path.join(pluginDir, '.yuna-plugin.json'), { disabled: true, pluginName: 'demo' });
    expect(readPluginDirSnapshotSync(pluginDir).installMeta).toMatchObject({ disabled: true });
  });

  it('损坏清单降级为无原文快照（不抛出）', () => {
    const pluginDir = path.join(root, 'broken');
    fs.mkdirSync(pluginDir, { recursive: true });
    fs.writeFileSync(path.join(pluginDir, 'plugin.json'), '{ not json', 'utf8');
    const snapshot = readPluginDirSnapshotSync(pluginDir);
    expect(snapshot.manifestPath).not.toBeNull();
    expect(snapshot.rawManifest).toBeNull();
    expect(snapshot.legacyParsed).toBeNull();
  });

  it('50 个插件两次扫描仅各读一次清单', () => {
    const dirs: string[] = [];
    for (let index = 0; index < 50; index += 1) {
      dirs.push(writePlugin(`p${index}`, { name: `p${index}`, version: '1.0.0' }));
    }
    for (const dir of dirs) {
      readPluginDirSnapshotSync(dir);
    }
    for (const dir of dirs) {
      readPluginDirSnapshotSync(dir);
    }
    expect(getPluginDirSnapshotStats()).toMatchObject({ misses: 50, hits: 50, diskReads: 50 });
  });

  it('200 个插件两次扫描仅各读一次清单', () => {
    const dirs: string[] = [];
    for (let index = 0; index < 200; index += 1) {
      dirs.push(writePlugin(`p${index}`, { name: `p${index}`, version: '1.0.0' }));
    }
    for (const dir of dirs) {
      readPluginDirSnapshotSync(dir);
    }
    for (const dir of dirs) {
      readPluginDirSnapshotSync(dir);
    }
    expect(getPluginDirSnapshotStats()).toMatchObject({ misses: 200, hits: 200, diskReads: 200 });
  });
});
