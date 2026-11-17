// info Relay 扩展升级判定测试：脚本版本戳、版本比较、能力协商与动作规划

import {
  compareRelayExtensionVersions,
  isRelayExtensionVersionOlder,
  parseRelayExtensionScriptVersion,
  parseRelayVersionParts,
  planRelayExtensionUpgrade,
  RELAY_EXTENSION_RELOAD_MIN_VERSION,
  stampRelayExtensionScript,
} from '../browserRelayUpgrade';

describe('browserRelayUpgrade 脚本版本戳', () => {
  it('解析脚本顶部的版本戳', () => {
    const script = 'const OMP_INSTALL_VERSION = "18.18.9";\nconsole.log(1);\n';
    expect(parseRelayExtensionScriptVersion(script)).toBe('18.18.9');
  });

  it('缺失或损坏的版本戳返回 undefined', () => {
    expect(parseRelayExtensionScriptVersion('console.log(1);')).toBeUndefined();
    expect(parseRelayExtensionScriptVersion('const OMP_INSTALL_VERSION = ;')).toBeUndefined();
    expect(parseRelayExtensionScriptVersion('const OMP_INSTALL_VERSION = "";')).toBeUndefined();
  });

  it('盖章时原位替换旧版本戳且不重复添加', () => {
    const stamped = stampRelayExtensionScript(
      'const OMP_INSTALL_VERSION = "18.18.8";\nbody();\n',
      '18.18.9',
    );
    expect(stamped).toBe('const OMP_INSTALL_VERSION = "18.18.9";\nbody();\n');
    expect(stampRelayExtensionScript(stamped, '18.18.10')).toBe(
      'const OMP_INSTALL_VERSION = "18.18.10";\nbody();\n',
    );
  });

  it('未盖章脚本在顶部新增版本戳', () => {
    expect(stampRelayExtensionScript('body();\n', '18.18.9')).toBe(
      'const OMP_INSTALL_VERSION = "18.18.9";\nbody();\n',
    );
  });
});

describe('browserRelayUpgrade 版本比较', () => {
  it('按数字段比较且容忍段数不同', () => {
    expect(compareRelayExtensionVersions('18.18.9', '18.18.9')).toBe(0);
    expect(compareRelayExtensionVersions('18.18.8', '18.18.9')).toBe(-1);
    expect(compareRelayExtensionVersions('18.19', '18.18.9')).toBe(1);
    expect(compareRelayExtensionVersions('v18.18.9', '18.18.9')).toBe(0);
  });

  it('不可解析版本按相等处理', () => {
    expect(parseRelayVersionParts('18.18.9-beta')).toBeNull();
    expect(compareRelayExtensionVersions('18.x', '18.18.9')).toBe(0);
    expect(isRelayExtensionVersionOlder('18.x', '18.18.9')).toBe(false);
  });
});

describe('browserRelayUpgrade 升级规划', () => {
  it('未安装时要求重新安装', () => {
    expect(
      planRelayExtensionUpgrade({ engineVersion: '18.18.9', connected: false }),
    ).toMatchObject({ action: 'reinstall', reason: 'extension-not-installed' });
  });

  it('安装文件落后且扩展可自更新时交给 relay 自动重载', () => {
    expect(
      planRelayExtensionUpgrade({
        engineVersion: '18.18.9',
        installedVersion: '18.18.8',
        runningVersion: '18.18.8',
        connected: true,
        extensionProtocol: 1,
      }),
    ).toMatchObject({
      action: 'upgrade',
      reason: 'installed-older-reloadable',
      autoReload: true,
      reloadCapable: true,
    });
  });

  it('扩展低于自更新最低版本时降级为应用侧改写', () => {
    expect(
      planRelayExtensionUpgrade({
        engineVersion: '18.18.9',
        installedVersion: '18.12.0',
        runningVersion: '18.12.0',
        connected: true,
        extensionProtocol: 1,
      }),
    ).toMatchObject({
      action: 'upgrade',
      autoReload: false,
      reloadCapable: false,
    });
    expect(RELAY_EXTENSION_RELOAD_MIN_VERSION).toBe('18.13.0');
  });

  it('安装文件已新但运行版本落后时提示重载', () => {
    expect(
      planRelayExtensionUpgrade({
        engineVersion: '18.18.9',
        installedVersion: '18.18.9',
        runningVersion: '18.18.8',
        connected: true,
        extensionProtocol: 1,
      }),
    ).toMatchObject({ action: 'reload', reason: 'extension-running-older', autoReload: false });
  });

  it('运行版本缺失（旧版未盖章）时提示手动重载', () => {
    expect(
      planRelayExtensionUpgrade({
        engineVersion: '18.18.9',
        installedVersion: '18.18.9',
        connected: true,
        extensionProtocol: 1,
      }),
    ).toMatchObject({ action: 'reload', reason: 'extension-running-unstamped' });
  });

  it('协议不兼容时要求重新安装', () => {
    expect(
      planRelayExtensionUpgrade({
        engineVersion: '18.18.9',
        installedVersion: '18.18.9',
        runningVersion: '18.18.9',
        connected: true,
        extensionProtocol: 0,
      }),
    ).toMatchObject({ action: 'reinstall', reason: 'extension-protocol-incompatible' });
  });

  it('安装文件比引擎更新时不降级', () => {
    expect(
      planRelayExtensionUpgrade({
        engineVersion: '18.18.8',
        installedVersion: '18.18.9',
        runningVersion: '18.18.9',
        connected: true,
        extensionProtocol: 1,
      }),
    ).toMatchObject({ action: 'none', reason: 'installed-newer' });
  });

  it('引擎版本未知时不安排动作', () => {
    expect(
      planRelayExtensionUpgrade({ engineVersion: '', installedVersion: '18.18.9', connected: false }),
    ).toMatchObject({ action: 'none', reason: 'engine-version-unknown' });
  });
});
