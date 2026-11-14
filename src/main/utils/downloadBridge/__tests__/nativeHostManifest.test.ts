import fs from 'node:fs';
import path from 'node:path';
import {
  assertNativeHostSafePath,
  buildAllowedOrigins,
  buildNativeHostLauncher,
  buildNativeHostLauncherConfig,
  buildNativeHostShellLauncher,
  buildRegistryAddArgs,
  buildRegistryDeleteArgs,
  buildRegistryQueryArgs,
  hasExecutableBits,
  isNativeHostAbsolutePath,
  isNativeHostPlatformSupported,
  normalizeExtensionIds,
  normalizeNativeHostIds,
  readManifestExtensionIds,
  renderNativeHostManifest,
  resolveBundledNativeHostLauncherCandidates,
  resolveNativeHostExeLauncherPath,
  resolveNativeHostInstallDirectory,
  resolveNativeHostLauncherKind,
  resolveNativeHostLauncherPath,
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

  it('按平台生成清单目录', () => {
    const darwin = {
      platform: 'darwin' as const,
      homeDir: '/Users/me',
    };
    expect(resolveNativeHostManifestPath('chrome', darwin)).toBe(
      '/Users/me/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.yuna.download_host.chrome.json',
    );
    expect(resolveNativeHostManifestPath('firefox', darwin)).toBe(
      '/Users/me/Library/Application Support/Mozilla/NativeMessagingHosts/com.yuna.download_host.firefox.json',
    );

    const linux = {
      platform: 'linux' as const,
      homeDir: '/home/me',
      env: { XDG_CONFIG_HOME: '/home/me/.config-custom' },
    };
    expect(resolveNativeHostManifestPath('chrome', linux)).toBe(
      '/home/me/.config-custom/google-chrome/NativeMessagingHosts/com.yuna.download_host.chrome.json',
    );
    expect(
      resolveNativeHostManifestPath('firefox', {
        platform: 'linux',
        homeDir: '/home/me',
        env: {},
      }),
    ).toBe(
      '/home/me/.mozilla/native-messaging-hosts/com.yuna.download_host.firefox.json',
    );
  });

  it('支持三平台并生成 POSIX 启动器', () => {
    expect(isNativeHostPlatformSupported('win32')).toBe(true);
    expect(isNativeHostPlatformSupported('darwin')).toBe(true);
    expect(isNativeHostPlatformSupported('linux')).toBe(true);
    expect(isNativeHostPlatformSupported('freebsd')).toBe(false);

    const shell = buildNativeHostShellLauncher(
      { nodePath: '/usr/bin/node', useElectronRunAsNode: true },
      '/opt/yuna/host.mjs',
    );
    expect(shell).toContain('#!/bin/sh');
    expect(shell).toContain('ELECTRON_RUN_AS_NODE=1');
    expect(shell).toContain('exec "/usr/bin/node" "/opt/yuna/host.mjs" "$@"');
    expect(hasExecutableBits(0o755)).toBe(true);
    expect(hasExecutableBits(0o644)).toBe(false);
  });
});

describe('原生消息主机路径参数注入', () => {
  it('按注入的 userDataDir 解析安装目录与 POSIX 启动器', () => {
    const userDataDir = 'C:\\Users\\me\\AppData\\Roaming\\Yuna';
    expect(resolveNativeHostInstallDirectory({ userDataDir })).toBe(
      path.join(userDataDir, 'download-bridge', 'native-host'),
    );
    expect(resolveNativeHostLauncherKind({ platform: 'linux', userDataDir })).toBe(
      'sh',
    );
    expect(resolveNativeHostLauncherPath({ platform: 'linux', userDataDir })).toBe(
      path.join(
        userDataDir,
        'download-bridge',
        'native-host',
        'yuna-native-host.sh',
      ),
    );
  });

  it('Windows 优先选择可执行启动器，缺失时回退命令脚本', () => {
    const userDataDir = 'C:\\Users\\me\\AppData\\Roaming\\Yuna';
    expect(
      resolveNativeHostLauncherKind({
        platform: 'win32',
        userDataDir,
        exists: () => true,
      }),
    ).toBe('exe');
    expect(
      resolveNativeHostLauncherKind({
        platform: 'win32',
        userDataDir,
        exists: (target) => target.endsWith('.exe'),
      }),
    ).toBe('exe');
    expect(
      resolveNativeHostLauncherKind({
        platform: 'win32',
        userDataDir,
        exists: () => false,
      }),
    ).toBe('cmd');
    expect(resolveNativeHostExeLauncherPath({ userDataDir })).toBe(
      path.join(
        userDataDir,
        'download-bridge',
        'native-host',
        'yuna-native-host.exe',
      ),
    );
  });

  it('按目标平台解析 Node 运行时与内置启动器候选', () => {
    expect(
      resolveNativeHostNodeRuntime({
        platform: 'linux',
        resourcesPath: '/opt/yuna/resources',
        exists: (target) => target.endsWith('node'),
      }),
    ).toEqual({
      nodePath: path.join('/opt/yuna/resources', 'bin', 'node'),
      useElectronRunAsNode: false,
    });
    expect(
      resolveNativeHostNodeRuntime({
        platform: 'darwin',
        arch: 'arm64',
        repoRoot: '/repo',
        resourcesPath: '/missing-root',
        exists: (target) =>
          target.includes('darwin-arm64') && target.endsWith('node'),
      }),
    ).toEqual({
      nodePath: path.join(
        '/repo',
        'resources',
        'bin',
        'darwin-arm64',
        'node',
      ),
      useElectronRunAsNode: false,
    });
    expect(
      resolveBundledNativeHostLauncherCandidates({
        platform: 'win32',
        arch: 'x64',
        isPackaged: true,
        resourcesPath: 'C:\\app\\resources',
      }),
    ).toEqual([
      path.join(
        'C:\\app\\resources',
        'native-host',
        'bin',
        'win32-x64',
        'yuna-native-host.exe',
      ),
      path.join('C:\\app\\resources', 'native-host', 'yuna-native-host.exe'),
    ]);
    expect(
      resolveBundledNativeHostLauncherCandidates({
        platform: 'linux',
        homeDir: '/home/me',
      }),
    ).toEqual([]);
  });

  it('生成 Windows 可执行启动器配置', () => {
    expect(
      buildNativeHostLauncherConfig({
        nodePath: 'C:\\app\\yuna.exe',
        useElectronRunAsNode: true,
      }),
    ).toBe('node=C:\\app\\yuna.exe\nrunAsNode=1\n');
  });

  it('按目标平台校验绝对路径并拒绝父目录跳转', () => {
    expect(isNativeHostAbsolutePath('/home/me', 'linux')).toBe(true);
    expect(isNativeHostAbsolutePath('home/me', 'linux')).toBe(false);
    expect(isNativeHostAbsolutePath('C:\\Users\\me', 'win32')).toBe(true);
    expect(() =>
      assertNativeHostSafePath('/home/../root', '用户主目录', 'linux'),
    ).toThrow('不允许包含父目录跳转');
    expect(() =>
      assertNativeHostSafePath('relative', '用户主目录', 'darwin'),
    ).toThrow('必须是绝对路径');
  });
});
