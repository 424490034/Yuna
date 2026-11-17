/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createExternalPluginRecordStore } from '../external/recordStore';
import type { DownloadPluginManifest } from '../types';
import {
  createPluginPermissionResolver,
  readPluginPermissions,
  updatePluginPermissions,
} from '../permissionsStore';

/** 创建清单 */
const createManifest = (): DownloadPluginManifest => ({
  id: 'example.grants',
  name: '授权示例',
  version: '1.0.0',
  description: '',
  author: 'test',
  builtin: false,
  enabled: true,
  hooks: ['beforeCreate'],
  permissions: ['log'],
  optionalPermissions: ['notify', 'http'],
  config: [],
});

/** 创建安装记录 */
const createRecord = () => ({
  id: 'example.grants',
  version: '1.0.0',
  sourceType: 'directory' as const,
  sourcePath: '/tmp/plugin',
  packageDir: '/tmp/package',
  digest: 'a'.repeat(64),
  installedAt: 1,
  updatedAt: 1,
  grants: { notify: 'denied' as const, http: 'denied' as const },
});

describe('权限授予持久化', () => {
  let baseDir = '';

  beforeEach(async () => {
    baseDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-grants-'));
    const store = createExternalPluginRecordStore(baseDir);
    store.save({
      version: 1,
      plugins: { 'example.grants': createRecord() },
    });
  });

  afterEach(async () => {
    await fsp.rm(baseDir, { recursive: true, force: true });
  });

  it('默认拒绝并持久化授予与撤销', () => {
    const manifest = createManifest();
    expect(readPluginPermissions(manifest, { baseDir }).grants).toEqual({
      notify: 'denied',
      http: 'denied',
    });

    const granted = updatePluginPermissions(
      manifest,
      { notify: 'granted' },
      { baseDir },
    );
    expect(granted.grants).toEqual({ notify: 'granted', http: 'denied' });

    const reloaded = readPluginPermissions(manifest, {
      store: createExternalPluginRecordStore(baseDir),
    });
    expect(reloaded.grants.notify).toBe('granted');

    updatePluginPermissions(manifest, { notify: 'denied' }, { baseDir });
    expect(
      createExternalPluginRecordStore(baseDir).load().plugins[
        'example.grants'
      ].grants,
    ).toEqual({ notify: 'denied', http: 'denied' });
  });

  it('拒绝修改未声明的可选权限', () => {
    expect(() =>
      updatePluginPermissions(
        createManifest(),
        { storage: 'granted' },
        { baseDir },
      ),
    ).toThrow('不是可选权限');
  });

  it('运行时解析器仅返回已授予的可选权限', () => {
    const manifest = createManifest();
    updatePluginPermissions(manifest, { http: 'granted' }, { baseDir });
    const resolve = createPluginPermissionResolver({ baseDir });
    expect(resolve(manifest.id, manifest)).toEqual(['log', 'http']);
  });
});
