import fs from 'node:fs';
import path from 'node:path';

/** 安装器脚本绝对路径 */
const INSTALLER_PATH = path.join(__dirname, '../../../assets/installer.nsh');

/** 安装器脚本源码（统一换行，便于按行切分） */
const INSTALLER_SOURCE = fs.readFileSync(INSTALLER_PATH, 'utf8').replace(/\r\n/g, '\n');

/** 截取两个标记之间的源码 */
function sliceBetween(startMarker: string, endMarker: string): string {
  const start = INSTALLER_SOURCE.indexOf(startMarker);
  const end = INSTALLER_SOURCE.indexOf(endMarker, start + startMarker.length);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return INSTALLER_SOURCE.slice(start, end);
}

describe('installer.nsh 旧目录替换安全性', () => {
  /** 改名重试到搬移成功之间的分支 */
  const renameRetryBlock = sliceBetween('        _yuan_retry_rename_install_dir:\n', '        _stale_moved:\n');

  it('改名失败时只重试，不再删除旧安装目录', () => {
    expect(renameRetryBlock).toContain('Rename "$INSTDIR" "$INSTDIR._stale_$R8"');
    expect(renameRetryBlock).not.toContain('rd /s /q "$INSTDIR"');
    expect(renameRetryBlock).not.toMatch(/RMDir(?:\s+\/r)?\s+"\$INSTDIR"/);
  });

  it('重试次数有上限，耗尽后保留旧目录并中止', () => {
    expect(renameRetryBlock).toContain('IntOp $R7 $R7 + 1');
    expect(renameRetryBlock).toContain('${if} $R7 > 2');
    expect(renameRetryBlock).toContain('Goto _yuan_install_dir_locked');

    /** 占用后的安全中止分支 */
    const lockedBlock = sliceBetween('        _yuan_install_dir_locked:\n', '        _stale_moved:\n');
    expect(lockedBlock).toContain('left unchanged');
    expect(lockedBlock).toContain('SetErrorLevel 2');
    expect(lockedBlock).toContain('Quit');
    expect(lockedBlock).not.toContain('rd /s /q');
    expect(lockedBlock).not.toContain('RMDir');
  });

  it('重试前会结束安装目录内的进程、应用与 gateway', () => {
    expect(renameRetryBlock).toContain('ExecutablePath.StartsWith(\'$INSTDIR\'');
    expect(renameRetryBlock).toContain('taskkill /F /T /IM "${APP_EXECUTABLE_FILENAME}"');
    expect(renameRetryBlock).toContain('taskkill /F /IM openclaw-gateway.exe');
    expect(renameRetryBlock).toContain('!insertmacro yuanKillUserModuleProcesses');
    expect(renameRetryBlock).toContain('Sleep 2000');
  });

  it('按用户选择的模块目录清理其进程，不硬编码模块 exe 名称', () => {
    expect(INSTALLER_SOURCE).toContain('!macro yuanKillUserModuleProcesses');
    expect(INSTALLER_SOURCE).toContain('super-agent\\config.json');
    expect(INSTALLER_SOURCE).toContain('$$cfg.activeModule.selection.path');
    expect(INSTALLER_SOURCE).toContain('StartsWith($$modulePath');
    expect(INSTALLER_SOURCE).not.toContain('taskkill /F /IM osa-server.exe');
    expect(INSTALLER_SOURCE).not.toContain('taskkill /F /IM open-agent-docs.exe');
    /** 首次清理：安装目录进程杀完后的统一收尾块 */
    const firstKillBlock = sliceBetween(
      "    nsExec::ExecToStack 'taskkill /F /IM openclaw-gateway.exe'\n",
      '    Sleep 2000\n',
    );
    expect(firstKillBlock).toContain('!insertmacro yuanKillUserModuleProcesses');
    expect(renameRetryBlock).toContain('!insertmacro yuanKillUserModuleProcesses');
  });

  it('非空且不是完整安装的目录直接中止，不提供危险的整目录清空', () => {
    /** 非 Yuna 目录的守卫分支 */
    const guardBlock = sliceBetween('            Push $INSTDIR\n', '            DetailPrint "Moving previous installation out of the way..."');
    expect(guardBlock).toContain('Call YuanCheckProductInstallDir');
    expect(guardBlock).toContain('Please choose an empty folder or an existing ${PRODUCT_NAME} folder.');
    expect(guardBlock).toContain('Quit');
    expect(guardBlock).not.toContain('rd /s /q');
    expect(guardBlock).not.toContain('MB_YESNO');
  });

  it('旧版本地遗留目录改名失败也不再强删', () => {
    /** 旧版本地目录的搬移分支 */
    const legacyBlock = sliceBetween(
      '    _yuan_legacy_found_free_stale:\n',
      '    _yuan_legacy_stale_moved:\n',
    );
    expect(legacyBlock).toContain('Rename "$R6" "$R6._stale_$R8"');
    expect(legacyBlock).not.toContain('rd /s /q');
  });

  it('不再出现“文件被锁，请关闭 Yuna 重试”的旧误导文案', () => {
    expect(INSTALLER_SOURCE).not.toContain('files are still locked');
    expect(INSTALLER_SOURCE).not.toContain('because files are still locked. Please close');
  });
});
