import fs from 'node:fs';
import path from 'node:path';

/** 安装器脚本路径 */
const INSTALLER_PATH = path.join(__dirname, '../../../assets/installer.nsh');

/** 安装器脚本源码 */
const INSTALLER_SOURCE = fs.readFileSync(INSTALLER_PATH, 'utf8');

/** 提取指定 NSIS 宏的宏体源码 */
function extractMacro(name: string): string {
  const pattern = new RegExp(`!macro\\s+${name}\\s([\\s\\S]*?)!macroend`);
  const matched = INSTALLER_SOURCE.match(pattern);
  return matched ? matched[1] : '';
}

describe('installer.nsh 卸载安全性', () => {
  const uninstallMacro = extractMacro('customUnInstall');

  it('存在 customUnInstall 宏', () => {
    expect(uninstallMacro.length).toBeGreaterThan(0);
  });

  it('不整键删除共享的文件扩展名注册表键', () => {
    expect(INSTALLER_SOURCE).not.toMatch(
      /DeleteRegKey(?:\s+\/ifempty)?\s+HKCR\s+"\.[^"]*"\s*$/m,
    );
  });

  it('不整键删除通配或 SystemFileAssociations 的 shell 键', () => {
    expect(INSTALLER_SOURCE).not.toMatch(
      /DeleteRegKey(?:\s+\/ifempty)?\s+HKCR\s+"\*\\shell"\s*$/m,
    );
    expect(INSTALLER_SOURCE).not.toMatch(
      /DeleteRegKey(?:\s+\/ifempty)?\s+HKCR\s+"SystemFileAssociations\\[^"]*\\shell"\s*$/m,
    );
  });

  it('不整键删除旧版 ProgID', () => {
    expect(INSTALLER_SOURCE).not.toMatch(
      /DeleteRegKey(?:\s+\/ifempty)?\s+HKCR\s+"[^"\\]+_file"\s*$/m,
    );
  });

  it('仅删除 Yuna 专属的 SystemFileAssociations 子键', () => {
    expect(uninstallMacro).toContain('SystemFileAssociations\\.mp4\\shell\\Yuna');
    expect(uninstallMacro).toContain('SystemFileAssociations\\.pdf\\shell\\Yuna');
    expect(uninstallMacro).toContain('SystemFileAssociations\\.txt\\shell\\Yuna');
  });

  it('旧版 ProgID 仅清理 Yuna 子键与归属图标', () => {
    expect(uninstallMacro).toContain('yuanDeleteOwnedProgIdKey mp4_file');
    expect(uninstallMacro).toContain('yuanDeleteOwnedProgIdKey webp_file');
    const progIdMacro = extractMacro('yuanDeleteOwnedProgIdKey');
    expect(progIdMacro).toContain('${PROG_ID}\\shell\\Yuna');
    expect(progIdMacro).toContain('ReadRegStr');
    expect(progIdMacro).toContain('$INSTDIR\\yuna.exe');
    expect(progIdMacro).not.toContain('DeleteRegKey HKCR "${PROG_ID}"');
  });

  it('清理原生消息主机注册且不误删其他主机名', () => {
    const hostMacro = extractMacro('yuanDeleteNativeMessagingHostKeys');
    expect(hostMacro).toContain('Google\\Chrome\\NativeMessagingHosts');
    expect(hostMacro).toContain('Microsoft\\Edge\\NativeMessagingHosts');
    expect(hostMacro).toContain('Mozilla\\NativeMessagingHosts');
    const deleteLines = hostMacro
      .split(/\r?\n/)
      .filter((line) => line.trim().startsWith('DeleteRegKey'));
    expect(deleteLines).toHaveLength(3);
    for (const line of deleteLines) {
      expect(line).toContain('com.yuna.download_host');
    }
  });

  it('原生消息主机清理覆盖 32 位与 64 位注册表视图', () => {
    const viewMacro = extractMacro('yuanDeleteNativeMessagingHosts');
    expect(viewMacro).toContain('SetRegView 64');
    expect(viewMacro).toContain('SetRegView 32');
    expect(viewMacro).toContain('${RunningX64}');
  });

  it('仅删除指向当前安装目录的开机启动项', () => {
    const runMacro = extractMacro('yuanDeleteOwnedRunValue');
    expect(runMacro).toContain('Software\\Microsoft\\Windows\\CurrentVersion\\Run');
    expect(runMacro).toContain('$INSTDIR\\yuna.exe');
    expect(runMacro).toContain('DeleteRegValue');
  });

  it('一次性清理受 isUpdated 保护', () => {
    const guarded = uninstallMacro.match(
      /\$\{ifNot\}\s+\$\{isUpdated\}([\s\S]*?)\$\{endIf\}/,
    );
    expect(guarded).not.toBeNull();
    expect(guarded?.[1]).toContain('yuanDeleteNativeMessagingHosts');
    expect(guarded?.[1]).toContain('yuanDeleteOwnedRunValue');
    expect(guarded?.[1]).toContain('yuanDeleteOwnedProgIdKey');
  });

  it('保留协议与种子文件关联的安全校验', () => {
    expect(uninstallMacro).toContain('yuna\\shell\\open\\command');
    expect(uninstallMacro).toContain('magnet\\shell\\open\\command');
    expect(uninstallMacro).toContain('.torrent\\OpenWithProgids');
  });
});
