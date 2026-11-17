import type { DownloadPluginManifest } from '../types';
import {
  buildConsentSnapshot,
  createDefaultGrants,
  diffConsentSnapshots,
  effectivePermissions,
  mergeGrants,
  pruneGrants,
  requiresPermissionConfirmation,
} from '../permissions';

/** 创建清单 */
const createManifest = (
  overrides: Partial<DownloadPluginManifest> = {},
): DownloadPluginManifest => ({
  id: 'example.permissions',
  name: '权限示例',
  version: '1.0.0',
  description: '',
  author: 'test',
  builtin: false,
  enabled: true,
  hooks: ['beforeCreate'],
  permissions: ['log'],
  optionalPermissions: ['notify'],
  config: [],
  commands: [{ id: 'refresh', title: '刷新' }],
  main: 'main.js',
  ...overrides,
});

describe('插件权限模型', () => {
  it('计算新增权限、命令、钩子与脚本入口', () => {
    const previous = buildConsentSnapshot(createManifest());
    const next = buildConsentSnapshot(
      createManifest({
        permissions: ['log', 'http'],
        optionalPermissions: ['notify', 'storage'],
        hooks: ['beforeCreate', 'afterComplete'],
        commands: [
          { id: 'refresh', title: '刷新' },
          { id: 'cleanup', title: '清理' },
        ],
        main: 'next.js',
      }),
    );

    const diff = diffConsentSnapshots(previous, next);

    expect(diff.permissionsAdded).toEqual(['http']);
    expect(diff.optionalPermissionsAdded).toEqual(['storage']);
    expect(diff.commandsAdded).toEqual(['cleanup']);
    expect(diff.hooksAdded).toEqual(['afterComplete']);
    expect(diff.scriptEntryChanged).toEqual({
      from: 'main.js',
      to: 'next.js',
    });
    expect(requiresPermissionConfirmation(diff)).toBe(true);
  });

  it('信任面差异包含网络作用域与风险等级', () => {
    const previous = buildConsentSnapshot(
      createManifest({
        hostPermissions: ['https://example.com/api/*'],
      }),
    );
    const next = buildConsentSnapshot(
      createManifest({
        hostPermissions: [
          'https://example.com/api/*',
          'https://*.example.com/*',
          '<all_urls>',
        ],
      }),
    );
    const diff = diffConsentSnapshots(previous, next);
    expect(diff.hostPermissionsAdded).toEqual([
      '<all_urls>',
      'https://*.example.com/*',
    ]);
    expect(diff.hostPermissionsRemoved).toEqual([]);
    expect(diff.hostPermissionRiskChanged).toEqual({
      from: 'low',
      to: 'high',
    });
    expect(requiresPermissionConfirmation(diff)).toBe(true);
  });

  it('无新增信任面时不需要二次确认', () => {
    const snapshot = buildConsentSnapshot(createManifest());
    expect(
      requiresPermissionConfirmation(
        diffConsentSnapshots(snapshot, snapshot),
      ),
    ).toBe(false);
  });

  it('可选权限默认拒绝并保留用户拒绝记录', () => {
    const manifest = createManifest({
      optionalPermissions: ['notify', 'storage'],
    });
    const initial = mergeGrants(manifest, undefined, {
      notify: 'denied',
      storage: 'granted',
    });
    expect(initial).toEqual({ notify: 'denied', storage: 'granted' });

    const nextManifest = createManifest({
      optionalPermissions: ['notify', 'http'],
    });
    const next = mergeGrants(nextManifest, initial);
    expect(next).toEqual({ notify: 'denied', http: 'denied' });
  });

  it('拒绝授予必需权限', () => {
    const manifest = createManifest();
    expect(() => mergeGrants(manifest, undefined, { log: 'granted' })).toThrow(
      '不是可选权限',
    );
  });

  it('默认授予记录全部拒绝', () => {
    expect(
      createDefaultGrants(
        createManifest({ optionalPermissions: ['notify', 'http'] }),
      ),
    ).toEqual({ notify: 'denied', http: 'denied' });
  });

  it('仅保留当前清单声明的可选权限', () => {
    expect(
      pruneGrants(createManifest({ optionalPermissions: ['notify'] }), {
        notify: 'granted',
        http: 'granted',
      }),
    ).toEqual({ notify: 'granted' });
  });

  it('生效权限为必需权限加上已授予的可选权限', () => {
    const manifest = createManifest({ optionalPermissions: ['notify', 'http'] });
    expect(effectivePermissions(manifest, undefined)).toEqual(['log']);
    expect(
      effectivePermissions(manifest, {
        notify: 'granted',
        http: 'denied',
      }),
    ).toEqual(['log', 'notify']);
  });

  it('文件与密钥权限默认拒绝且可单独授予', () => {
    const manifest = createManifest({
      optionalPermissions: ['fs.storage.read', 'fs.storage.write', 'secret.write'],
    });
    expect(effectivePermissions(manifest, undefined)).toEqual(['log']);
    expect(
      effectivePermissions(manifest, {
        'fs.storage.read': 'granted',
        'fs.storage.write': 'denied',
        'secret.write': 'granted',
      }),
    ).toEqual(['log', 'fs.storage.read', 'secret.write']);
  });

  it('内置插件默认拥有全部声明权限', () => {
    const manifest = createManifest({
      builtin: true,
      optionalPermissions: ['notify'],
    });
    expect(effectivePermissions(manifest, undefined)).toEqual([
      'log',
      'notify',
    ]);
  });
});
