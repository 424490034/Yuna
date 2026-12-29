import fs from 'node:fs';
import path from 'node:path';

/** 安装器脚本绝对路径 */
const INSTALLER_PATH = path.join(__dirname, '../../../assets/installer.nsh');

/** 安装器脚本源码（统一换行便于断言） */
const INSTALLER_SOURCE = fs.readFileSync(INSTALLER_PATH, 'utf8').replace(/\r\n/g, '\n');

describe('installer.nsh userData 路径', () => {
  it('清理模块进程时同时兼容旧 APPDATA 与新的 yuna_database 配置路径', () => {
    expect(INSTALLER_SOURCE).toContain("Join-Path $$env:APPDATA 'Yuna\\super-agent\\config.json'");
    expect(INSTALLER_SOURCE).toContain("yuna_database\\super-agent\\config.json");
    expect(INSTALLER_SOURCE).toContain('$$configPaths');
  });

  it('安装器提供数据目录选择页并读写 yuna-data.ini', () => {
    expect(INSTALLER_SOURCE).toContain('!macro customPageAfterChangeDir');
    expect(INSTALLER_SOURCE).toContain('Function YunaDataPageCreate');
    expect(INSTALLER_SOURCE).toContain('Function YunaDataPageLeave');
    expect(INSTALLER_SOURCE).toContain('nsDialogs::SelectFolderDialog');
    expect(INSTALLER_SOURCE).toContain(
      'WriteINIStr "$INSTDIR\\yuna-data.ini" "data" "mode" "$YunaDataMode"',
    );
    expect(INSTALLER_SOURCE).toContain(
      'ReadINIStr $0 "$INSTDIR\\yuna-data.ini" "data" "mode"',
    );
  });
});
