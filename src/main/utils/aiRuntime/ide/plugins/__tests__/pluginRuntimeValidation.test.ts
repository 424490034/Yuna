/**
 * @jest-environment node
 */
/**
 * pluginRuntimeValidation 用例：热重载摘要基线刷新（摘要未变化时不重写安装元数据）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import * as pluginFs from '../pluginFs';
import { computePluginDigestSync } from '../pluginIntegrityCore';
import { refreshInstalledPluginIntegrityLock } from '../pluginRuntimeValidation';

/** 临时插件目录 */
let pluginDir: string;

/** 写插件目录的基础文件与安装元数据 */
function writePluginFixture(digest?: string): void {
  fs.writeFileSync(path.join(pluginDir, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0' }), 'utf8');
  fs.writeFileSync(
    path.join(pluginDir, pluginFs.YUNA_PLUGIN_META_FILE),
    JSON.stringify({ pluginName: 'demo', ...(digest !== undefined ? { digest } : {}) }, null, 2),
    'utf8',
  );
}

beforeEach(() => {
  pluginDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-runtime-validation-'));
});

afterEach(() => {
  jest.restoreAllMocks();
  fs.rmSync(pluginDir, { recursive: true, force: true });
});

describe('refreshInstalledPluginIntegrityLock', () => {
  it('摘要与锁定值不一致时更新安装元数据并失效目录快照', () => {
    writePluginFixture('stale-digest');
    refreshInstalledPluginIntegrityLock(pluginDir);
    const meta = JSON.parse(fs.readFileSync(path.join(pluginDir, pluginFs.YUNA_PLUGIN_META_FILE), 'utf8')) as { digest?: string };
    expect(meta.digest).toBe(computePluginDigestSync(pluginDir));
  });

  it('摘要未变化时不重写安装元数据（避免触发目录监听自重载）', () => {
    const digest = computePluginDigestSync(pluginDir);
    writePluginFixture(digest);
    const currentDigest = computePluginDigestSync(pluginDir);
    // info 元数据被写入后目录内容不变：摘要应与写入前一致
    writePluginFixture(currentDigest);
    const writeSpy = jest.spyOn(pluginFs, 'writeJsonAtomic');
    refreshInstalledPluginIntegrityLock(pluginDir);
    expect(writeSpy).not.toHaveBeenCalled();
  });
});
