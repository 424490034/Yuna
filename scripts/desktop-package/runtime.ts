import {
  findMissingTokens,
  type DesktopPackageCheck,
  type DesktopRuntimeSources,
} from './types';

/**
 * 追加一条源码包含性检查
 * @param checks 结果集合
 * @param id 检查标识
 * @param source 源码
 * @param tokens 必需片段
 * @param description 缺失说明
 */
const addSourceCheck = (
  checks: DesktopPackageCheck[],
  id: string,
  source: string,
  tokens: readonly string[],
  description: string,
): void => {
  const missing = findMissingTokens(source, tokens);
  checks.push({
    id,
    ok: missing.length === 0,
    detail:
      missing.length === 0
        ? `${description}：已接入`
        : `${description}：缺少 ${missing.join(' | ')}`,
  });
};

/**
 * 校验桌面运行时集成
 * @param sources 源码集合
 * @returns 检查结果
 */
export const verifyRuntimeIntegration = (
  sources: DesktopRuntimeSources,
): DesktopPackageCheck[] => {
  const checks: DesktopPackageCheck[] = [];

  addSourceCheck(
    checks,
    'runtime-single-instance',
    sources.main,
    [
      'app.requestSingleInstanceLock()',
      'if (!gotTheLock)',
      'app.quit()',
    ],
    '主进程单实例锁',
  );
  addSourceCheck(
    checks,
    'runtime-second-instance',
    sources.main,
    ["app.on('second-instance'", 'enqueueDownloadIngressArgv(argv)'],
    '第二实例入口转交',
  );
  addSourceCheck(
    checks,
    'runtime-macos-open-url',
    sources.main,
    ["app.on('open-url'"],
    'macOS 协议唤起',
  );
  addSourceCheck(
    checks,
    'runtime-macos-open-file',
    sources.main,
    ["app.on('open-file'"],
    'macOS 文件打开',
  );
  addSourceCheck(
    checks,
    'runtime-torrent-ingress',
    sources.main,
    ['isTorrentFilePath', 'enqueueDownloadIngressArgv'],
    '种子文件系统入口',
  );
  addSourceCheck(
    checks,
    'runtime-tray-registration',
    sources.main,
    ['handleRegisterTray('],
    '主进程托盘注册',
  );
  addSourceCheck(
    checks,
    'runtime-tray-create',
    sources.tray,
    ['new Tray(', 'export const handleRegisterTray'],
    '托盘实例创建',
  );
  addSourceCheck(
    checks,
    'runtime-tray-close-action',
    sources.appSettingsRuntime,
    ["settings.closeAction === 'tray'", 'window.hide()'],
    '关闭按钮最小化到托盘',
  );
  addSourceCheck(
    checks,
    'runtime-autostart',
    sources.appSettingsRuntime,
    [
      'setLoginItemSettings',
      'openAtLogin: enabled',
      'OPEN_AT_LOGIN_ARGS',
    ],
    '开机自启写入系统登录项',
  );
  addSourceCheck(
    checks,
    'runtime-autostart-hidden',
    sources.appSettingsConfig,
    ["OPEN_AT_LOGIN_ARGS = ['--openAsHidden']", 'openAtLogin: false'],
    '自启默认关闭并使用隐藏启动参数',
  );
  addSourceCheck(
    checks,
    'runtime-protocol-adapter',
    sources.protocolRegistration,
    [
      'setAsDefaultProtocolClient',
      'isDefaultProtocolClient',
      'removeAsDefaultProtocolClient',
    ],
    '系统协议注册适配器',
  );
  addSourceCheck(
    checks,
    'runtime-protocol-dev-guard',
    sources.protocolRegistration,
    ['is.dev()', 'return false;'],
    '开发环境禁止修改系统协议注册',
  );
  addSourceCheck(
    checks,
    'runtime-protocol-schemes',
    sources.protocolRegistration,
    ["'yuna'", "'magnet'", 'REPAIR_PROTOCOL_SCHEMES'],
    'yuna 与 magnet 协议清单',
  );
  return checks;
};
