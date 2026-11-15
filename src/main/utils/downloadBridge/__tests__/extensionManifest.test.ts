import fs from 'node:fs';
import path from 'node:path';

/** 扩展根目录 */
const EXTENSION_ROOT = path.join(
  __dirname,
  '../../../../../resources/download-extension',
);

/** 清单结构 */
interface ManifestShape {
  /** 清单版本 */
  manifest_version: number;
  /** 必选权限 */
  permissions: string[];
  /** 必选主机权限 */
  host_permissions?: string[];
  /** 可选主机权限 */
  optional_host_permissions?: string[];
  /** 后台配置 */
  background: { service_worker?: string; scripts?: string[] };
  /** 弹窗路径 */
  action: { default_popup: string };
}

/**
 * 读取清单
 * @param fileName 文件名
 * @returns 清单对象
 */
const readManifest = (fileName: string): ManifestShape =>
  JSON.parse(
    fs.readFileSync(path.join(EXTENSION_ROOT, fileName), 'utf8'),
  ) as ManifestShape;

/** 所有清单 */
const MANIFESTS = ['manifest.chrome.json', 'manifest.firefox.json'];

describe('下载接管扩展清单', () => {
  it.each(MANIFESTS)('%s 使用 MV3 且权限最小化', (fileName) => {
    const manifest = readManifest(fileName);
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions).toEqual(
      expect.arrayContaining([
        'downloads',
        'storage',
        'contextMenus',
        'cookies',
        'nativeMessaging',
        'webRequest',
      ]),
    );
    if (fileName === 'manifest.chrome.json') {
      expect(manifest.permissions).toEqual(
        expect.arrayContaining([
          'debugger',
          'tabs',
          'tabGroups',
          'scripting',
        ]),
      );
      expect(manifest.host_permissions).toEqual(['<all_urls>']);
    } else {
      expect(manifest.permissions).toContain('webRequestBlocking');
      expect(manifest.host_permissions).toEqual([
        'http://127.0.0.1/*',
        'http://localhost/*',
      ]);
    }
    expect(manifest.optional_host_permissions).toEqual([
      'http://*/*',
      'https://*/*',
    ]);
  });

  it.each(MANIFESTS)('%s 引用的文件均存在', (fileName) => {
    const manifest = readManifest(fileName);
    const files = [
      manifest.action.default_popup,
      ...(manifest.background.service_worker
        ? [manifest.background.service_worker]
        : []),
      ...(manifest.background.scripts ?? []),
    ];
    files.forEach((file) => {
      expect(fs.existsSync(path.join(EXTENSION_ROOT, file))).toBe(true);
    });
  });

  it('扩展源码覆盖协议白名单与原生下载取消', () => {
    const constants = fs.readFileSync(
      path.join(EXTENSION_ROOT, 'shared/constants.js'),
      'utf8',
    );
    const background = fs.readFileSync(
      path.join(EXTENSION_ROOT, 'src/background.js'),
      'utf8',
    );
    const bridgeApi = fs.readFileSync(
      path.join(EXTENSION_ROOT, 'shared/bridge-api.js'),
      'utf8',
    );
    const firefoxInterception = fs.readFileSync(
      path.join(EXTENSION_ROOT, 'src/interception/firefox.js'),
      'utf8',
    );
    const hold = fs.readFileSync(
      path.join(EXTENSION_ROOT, 'src/interception/hold.js'),
      'utf8',
    );
    const nativeClient = fs.readFileSync(
      path.join(EXTENSION_ROOT, 'shared/native-client.js'),
      'utf8',
    );
    const mediaDetector = fs.readFileSync(
      path.join(EXTENSION_ROOT, 'src/media-detector.js'),
      'utf8',
    );
    expect(constants).toContain("'http:'");
    expect(constants).toContain("'https:'");
    expect(constants).toContain("'ftp:'");
    expect(constants).toContain("'magnet:'");
    expect(constants).toContain('com.yuna.download_host');
    expect(firefoxInterception).toContain('downloads.onCreated');
    expect(background).toContain('mediaDetector.register');
    expect(background).toContain('YunaNativeClient');
    expect(hold).toContain('cancelNative');
    expect(bridgeApi).toContain('Authorization');
    expect(nativeClient).toContain('connectNative');
    expect(nativeClient).toContain('postMessage');
    expect(background).toContain('YunaSubmitService');
    expect(mediaDetector).toContain('onHeadersReceived');
    expect(mediaDetector).toContain('classifyMediaUrl');
    expect(bridgeApi).not.toContain('?token=');
    expect(background).not.toContain('?token=');
  });
});
