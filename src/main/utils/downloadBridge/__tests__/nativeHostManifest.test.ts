import fs from 'node:fs';
import path from 'node:path';
import {
  buildAllowedOrigins,
  buildNativeHostLauncher,
  buildRegistryAddArgs,
  buildRegistryDeleteArgs,
  buildRegistryQueryArgs,
  normalizeExtensionIds,
  normalizeNativeHostIds,
  readManifestExtensionIds,
  renderNativeHostManifest,
  resolveNativeHostInstallDirectory,
  resolveNativeHostManifestPath,
  resolveNativeHostNodeRuntime,
  resolveNativeHostResourceDirectory,
  resolveNativeHostScriptPath,
} from '../nativeHost';

/** 资源目录 */
const RESOURCE_DIR = path.join(__dirname, '../../../../../resources/native-host');

/** 模板路径 */
const TEMPLATES = {
  chrome: path.join(RESOURCE_DIR, 'manifests/chrome.template.json'),
  edge: path.join(RESOURCE_DIR, 'manifests/edge.template.json'),
  firefox: path.join(RESOURCE_DIR, 'manifests/firefox.template.json'),
};

/** Chromium 扩展 ID */
const EXT_ID = 'a'.repeat(32);

/**
 * 读取模板
 * @param browser 浏览器类型
 * @returns 模板文本
 */
const readTemplate = (browser: keyof typeof TEMPLATES): string =>
  fs.readFileSync(TEMPLATES[browser], 'utf8');

describe('原生消息主机清单', () => {
  it('Chromium 清单写入启动器路径与允许来源', () => {
    const manifest = renderNativeHostManifest(readTemplate('chrome'), {
      browser: 'chrome',
      launcherPath: 'C:\\Users\\me\\AppData\\Roaming\\Yuna\\native-host\\host.cmd',
      extensionIds: [EXT_ID],
    });
    expect(manifest.name).toBe('com.yuna.download_host');
    expect(manifest.type).toBe('stdio');
    expect(manifest.path).toBe(
      'C:\\Users\\me\\AppData\\Roaming\\Yuna\\native-host\\host.cmd',
    );
    expect(manifest.allowed_origins).toEqual([`chrome-extension://${EXT_ID}/`]);
    expect(manifest.allowed_extensions).toBeUndefined();
    expect(readManifestExtensionIds('chrome', manifest)).toEqual([EXT_ID]);
  });

  it('Firefox 清单写入允许扩展 ID', () => {
    const manifest = renderNativeHostManifest(readTemplate('firefox'), {
      browser: 'firefox',
      launcherPath: 'C:\\host\\host.cmd',
      extensionIds: ['download-bridge@yuna.local'],
    });
    expect(manifest.allowed_extensions).toEqual(['download-bridge@yuna.local']);
    expect(manifest.allowed_origins).toBeUndefined();
    expect(readManifestExtensionIds('firefox', manifest)).toEqual([
      'download-bridge@yuna.local',
    ]);
  });

  it('拒绝非法扩展标识并去重', () => {
    expect(normalizeExtensionIds('chrome', [EXT_ID, EXT_ID])).toEqual([EXT_ID]);
    expect(() => normalizeExtensionIds('chrome', ['bad-id'])).toThrow(
      '扩展标识格式不合法',
    );
    expect(
      normalizeNativeHostIds({ chrome: [EXT_ID], firefox: ['x@y.z'] }),
    ).toEqual({ chrome: [EXT_ID], edge: [], firefox: ['x@y.z'] });
    expect(buildAllowedOrigins([EXT_ID])).toEqual([
      `chrome-extension://${EXT_ID}/`,
    ]);
  });
});

describe('原生消息主机路径与注册表', () => {
  it('开发与生产环境解析不同资源目录', () => {
    expect(
      resolveNativeHostResourceDirectory({
        isPackaged: false,
        repoRoot: 'D:\\repo',
      }),
    ).toBe(path.join('D:\\repo', 'resources', 'native-host'));
    expect(
      resolveNativeHostResourceDirectory({
        isPackaged: true,
        resourcesPath: 'C:\\app\\resources',
        repoRoot: 'D:\\repo',
      }),
    ).toBe(path.join('C:\\app\\resources', 'native-host'));
  });

  it('安装目录与清单路径稳定落在用户数据目录', () => {
    const options = { userDataDir: 'C:\\Users\\me\\AppData\\Roaming\\Yuna' };
    expect(resolveNativeHostInstallDirectory(options)).toBe(
      path.join(options.userDataDir, 'download-bridge', 'native-host'),
    );
    expect(resolveNativeHostManifestPath('firefox', options)).toBe(
      path.join(
        options.userDataDir,
        'download-bridge',
        'native-host',
        'com.yuna.download_host.firefox.json',
      ),
    );
    expect(
      resolveNativeHostScriptPath({
        isPackaged: true,
        resourcesPath: 'C:\\app\\resources',
      }),
    ).toBe(path.join('C:\\app\\resources', 'native-host', 'host.mjs'));
  });

  it('优先使用内置 node，缺失时回退 Electron Node 模式', () => {
    expect(
      resolveNativeHostNodeRuntime({
        resourcesPath: 'C:\\app\\resources',
        exists: (target) => target.endsWith('node.exe'),
      }),
    ).toEqual({
      nodePath: path.join('C:\\app\\resources', 'bin', 'node.exe'),
      useElectronRunAsNode: false,
    });
    expect(
      resolveNativeHostNodeRuntime({
        resourcesPath: 'C:\\app\\resources',
        repoRoot: 'D:\\repo',
        execPath: 'C:\\app\\yuna.exe',
        exists: () => false,
      }),
    ).toEqual({ nodePath: 'C:\\app\\yuna.exe', useElectronRunAsNode: true });
  });

  it('生成 Windows 启动器并透传参数', () => {
    const launcher = buildNativeHostLauncher(
      { nodePath: 'C:\\Program Files\\Yuna\\node.exe', useElectronRunAsNode: false },
      'C:\\Users\\me\\host.js',
    );
    expect(launcher).toContain('"C:\\Program Files\\Yuna\\node.exe"');
    expect(launcher).toContain('"C:\\Users\\me\\host.js" %*');
    expect(launcher).not.toContain('ELECTRON_RUN_AS_NODE');
    const electron = buildNativeHostLauncher(
      { nodePath: 'C:\\app\\yuna.exe', useElectronRunAsNode: true },
      'C:\\host.js',
    );
    expect(electron).toContain('set "ELECTRON_RUN_AS_NODE=1"');
  });

  it('注册表命令只操作当前用户键', () => {
    expect(buildRegistryQueryArgs('chrome')).toEqual([
      'query',
      'HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.yuna.download_host',
      '/ve',
    ]);
    expect(buildRegistryAddArgs('edge', 'C:\\manifest.json')).toContain(
      'HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\com.yuna.download_host',
    );
    expect(buildRegistryDeleteArgs('firefox')).toContain('/f');
  });
});
