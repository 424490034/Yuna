import { parseExternalManifest } from '../../external/manifestValidator';
import { assertValidManifest } from '../../manifest';
import {
  createDefaultGrants,
  effectivePermissions,
} from '../../permissions';
import type { DownloadPluginManifest } from '../../types';

/** 创建声明 FFmpeg 可选权限的清单 */
const createManifest = (): DownloadPluginManifest => ({
  id: 'example.ffmpeg',
  name: 'FFmpeg 示例',
  version: '1.0.0',
  description: '',
  author: 'test',
  builtin: false,
  enabled: true,
  hooks: ['beforeCreate'],
  permissions: ['log'],
  optionalPermissions: ['ffmpeg'],
  config: [],
});

describe('FFmpeg 权限', () => {
  it('可选权限默认拒绝，授予后生效', () => {
    const manifest = createManifest();
    expect(createDefaultGrants(manifest)).toEqual({ ffmpeg: 'denied' });
    expect(effectivePermissions(manifest, undefined)).toEqual(['log']);
    expect(
      effectivePermissions(manifest, { ffmpeg: 'granted' }),
    ).toEqual(['log', 'ffmpeg']);
  });

  it('内置插件声明为可选时同样默认拒绝', () => {
    const builtin = { ...createManifest(), builtin: true };
    expect(effectivePermissions(builtin, undefined)).toEqual(['log']);
  });

  it('内置与外部清单均可声明', () => {
    expect(() => assertValidManifest(createManifest())).not.toThrow();
    expect(() =>
      parseExternalManifest({
        apiVersion: 2,
        id: 'example.ffmpeg',
        name: 'FFmpeg 示例',
        version: '1.0.0',
        hooks: ['beforeCreate'],
        permissions: [],
        optionalPermissions: ['ffmpeg'],
        main: 'main.js',
      }),
    ).not.toThrow();
  });
});
