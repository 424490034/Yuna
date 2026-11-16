import {
  detectAppImageLauncherDrift,
  detectAppImageRuntime,
  extractLauncherRuntimePath,
  isSafeAppImagePath,
} from '../detect';

/** 测试用 AppImage 路径 */
const APPIMAGE_PATH = '/home/user/Applications/Yuna.AppImage';

/** 测试用旧挂载运行时 */
const OLD_RUNTIME = '/tmp/.mount_yuna-old/yuna';

/** 测试用新挂载运行时 */
const NEW_RUNTIME = '/tmp/.mount_yuna-new/yuna';

describe('AppImage 运行时检测', () => {
  it('Linux 且存在 APPIMAGE 时识别为 AppImage', () => {
    const runtime = detectAppImageRuntime({
      platform: 'linux',
      env: { APPIMAGE: APPIMAGE_PATH },
    });
    expect(runtime).toEqual({ isAppImage: true, appImagePath: APPIMAGE_PATH });
  });

  it('非 Linux 或缺少 APPIMAGE 时不识别', () => {
    expect(
      detectAppImageRuntime({
        platform: 'win32',
        env: { APPIMAGE: APPIMAGE_PATH },
      }),
    ).toEqual({ isAppImage: false, appImagePath: null });
    expect(detectAppImageRuntime({ platform: 'linux', env: {} })).toEqual({
      isAppImage: false,
      appImagePath: null,
    });
    expect(
      detectAppImageRuntime({
        platform: 'linux',
        env: { APPIMAGE: 'relative/Yuna.AppImage' },
      }),
    ).toEqual({ isAppImage: false, appImagePath: null });
  });

  it('校验 AppImage 绝对路径并拒绝控制字符', () => {
    expect(isSafeAppImagePath(APPIMAGE_PATH)).toBe(true);
    expect(isSafeAppImagePath('relative/Yuna.AppImage')).toBe(false);
    expect(isSafeAppImagePath('/tmp/A\nExec=sh -c id')).toBe(false);
  });
});

describe('AppImage 启动器路径漂移', () => {
  it('挂载路径变化时报告漂移', () => {
    const content = [
      '#!/bin/sh',
      'set -eu',
      `exec "${OLD_RUNTIME}" "/tmp/native-host/host.mjs" "$@"`,
      '',
    ].join('\n');
    expect(extractLauncherRuntimePath(content)).toBe(OLD_RUNTIME);
    const result = detectAppImageLauncherDrift({
      isAppImage: true,
      launcherPath: '/tmp/native-host/yuna-native-host.sh',
      launcherExists: true,
      currentRuntimePath: NEW_RUNTIME,
      readLauncher: () => content,
    });
    expect(result.drifted).toBe(true);
    expect(result.reason).toBe('runtime-mismatch');
    expect(result.launcherRuntimePath).toBe(OLD_RUNTIME);
  });

  it('路径一致时不报告漂移', () => {
    const result = detectAppImageLauncherDrift({
      isAppImage: true,
      launcherPath: '/tmp/native-host/yuna-native-host.sh',
      launcherExists: true,
      currentRuntimePath: NEW_RUNTIME,
      readLauncher: () =>
        `#!/bin/sh\nexec "${NEW_RUNTIME}" "/tmp/native-host/host.mjs" "$@"\n`,
    });
    expect(result.drifted).toBe(false);
    expect(result.reason).toBe('ok');
  });

  it('非 AppImage 不执行路径校验', () => {
    const result = detectAppImageLauncherDrift({
      isAppImage: false,
      launcherPath: '/tmp/native-host/yuna-native-host.sh',
      launcherExists: true,
      currentRuntimePath: NEW_RUNTIME,
      readLauncher: () => `exec "${OLD_RUNTIME}" "/tmp/host.mjs" "$@"`,
    });
    expect(result.drifted).toBe(false);
    expect(result.reason).toBe('not-appimage');
  });
});
