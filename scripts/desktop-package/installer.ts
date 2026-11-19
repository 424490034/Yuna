import { readFile } from 'node:fs/promises';
import {
  findMissingTokens,
  type DesktopPackageCheck,
  type InstallerScriptCheckOptions,
} from './types';

/**
 * 追加一条包含性检查
 * @param checks 结果集合
 * @param id 检查标识
 * @param source 源码
 * @param tokens 必需片段
 * @param description 缺失说明
 */
const addContains = (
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
        ? `${description}：已配置`
        : `${description}：缺少 ${missing.join(' | ')}`,
  });
};

/**
 * 校验 NSIS 安装与卸载脚本
 * @param source installer.nsh 内容
 * @param options 校验选项
 * @returns 检查结果
 */
export const verifyInstallerScript = (
  source: string,
  options: InstallerScriptCheckOptions,
): DesktopPackageCheck[] => {
  const checks: DesktopPackageCheck[] = [];
  const exe = `${options.executableName}.exe`;

  addContains(
    checks,
    'nsis-install-macro',
    source,
    ['!macro customInstall'],
    'NSIS 安装宏',
  );
  addContains(
    checks,
    'nsis-uninstall-macro',
    source,
    ['!macro customUnInstall'],
    'NSIS 卸载宏',
  );
  addContains(
    checks,
    'nsis-protocol-install-yuna',
    source,
    [
      'WriteRegStr HKCR "yuna" "" "URL:yuna"',
      'WriteRegStr HKCR "yuna" "URL Protocol" ""',
      `WriteRegStr HKCR "yuna\\shell\\open\\command" "" '"$INSTDIR\\${exe}" "%1"'`,
    ],
    'NSIS 注册 yuna 协议',
  );
  addContains(
    checks,
    'nsis-protocol-install-magnet',
    source,
    [
      'WriteRegStr HKCR "magnet" "" "URL:magnet"',
      'WriteRegStr HKCR "magnet" "URL Protocol" ""',
      `WriteRegStr HKCR "magnet\\shell\\open\\command" "" '"$INSTDIR\\${exe}" "%1"'`,
    ],
    'NSIS 注册 magnet 协议',
  );
  addContains(
    checks,
    'nsis-torrent-openwith-install',
    source,
    [
      'WriteRegStr HKCR ".torrent\\OpenWithProgids" "Yuna.torrent" ""',
    ],
    'NSIS 注册 .torrent OpenWithProgids',
  );
  addContains(
    checks,
    'nsis-current-user-protocol-repair',
    source,
    [
      'ReadRegStr $R9 HKCU "Software\\Classes\\yuna\\shell\\open\\command" ""',
      'WriteRegStr HKCU "Software\\Classes\\yuna" "" "URL:yuna"',
      `WriteRegStr HKCU "Software\\Classes\\yuna\\shell\\open\\command" "" '"$INSTDIR\\${exe}" "%1"'`,
    ],
    'NSIS 覆盖开发环境写入的当前用户 yuna 协议',
  );
  addContains(
    checks,
    'nsis-protocol-uninstall-yuna',
    source,
    [
      'ReadRegStr $R9 HKCR "yuna\\shell\\open\\command" ""',
      'DeleteRegKey HKCR "yuna"',
    ],
    'NSIS 卸载仅删除指向本安装目录的 yuna 协议',
  );
  addContains(
    checks,
    'nsis-protocol-uninstall-magnet',
    source,
    [
      'ReadRegStr $R9 HKCR "magnet\\shell\\open\\command" ""',
      'DeleteRegKey HKCR "magnet"',
    ],
    'NSIS 卸载仅删除指向本安装目录的 magnet 协议',
  );
  addContains(
    checks,
    'nsis-torrent-openwith-uninstall',
    source,
    ['DeleteRegValue HKCR ".torrent\\OpenWithProgids" "Yuna.torrent"'],
    'NSIS 卸载清理 .torrent OpenWithProgids',
  );
  addContains(
    checks,
    'nsis-current-user-protocol-cleanup',
    source,
    [
      'ReadRegStr $R9 HKCU "Software\\Classes\\yuna\\shell\\open\\command" ""',
      'DeleteRegKey HKCU "Software\\Classes\\yuna"',
    ],
    'NSIS 卸载清理当前用户 yuna 协议',
  );
  addContains(
    checks,
    'nsis-native-host-cleanup',
    source,
    [
      'SOFTWARE\\Google\\Chrome\\NativeMessagingHosts\\com.yuna.download_host',
      'SOFTWARE\\Microsoft\\Edge\\NativeMessagingHosts\\com.yuna.download_host',
      'SOFTWARE\\Mozilla\\NativeMessagingHosts\\com.yuna.download_host',
    ],
    'NSIS 卸载清理浏览器原生消息主机注册',
  );
  addContains(
    checks,
    'nsis-run-autostart-cleanup',
    source,
    [
      '!insertmacro yuanDeleteOwnedRunValue "Yuna"',
      '!insertmacro yuanDeleteOwnedRunValue "yuna"',
    ],
    'NSIS 卸载清理自启注册表值',
  );
  addContains(
    checks,
    'nsis-open-with-cleanup',
    source,
    [
      `DeleteRegKey HKCR "Applications\\${exe}"`,
      'DeleteRegKey HKCR "Directory\\shell\\Yuna"',
    ],
    'NSIS 卸载清理打开方式与文件资源管理器入口',
  );
  addContains(
    checks,
    'nsis-install-dir-guard',
    source,
    ['Call un.YuanCheckProductInstallDir', 'RMDir /r "$INSTDIR"'],
    'NSIS 卸载删除安装目录前校验归属',
  );
  addContains(
    checks,
    'nsis-executable-reference',
    source,
    [`$INSTDIR\\${exe}`],
    'NSIS 使用 package.json 中的 Windows 可执行文件名',
  );
  return checks;
};

/**
 * 读取并校验 NSIS 脚本
 * @param scriptPath installer.nsh 路径
 * @param options 校验选项
 * @returns 检查结果
 */
export const verifyInstallerFile = async (
  scriptPath: string,
  options: InstallerScriptCheckOptions,
): Promise<DesktopPackageCheck[]> => {
  const source = await readFile(scriptPath, 'utf8');
  return verifyInstallerScript(source, options);
};
