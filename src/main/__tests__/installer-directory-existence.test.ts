import fs from 'node:fs';
import path from 'node:path';

/** 安装器脚本绝对路径 */
const installerPath = path.join(__dirname, '../../../assets/installer.nsh');
/** 解压模板补丁脚本绝对路径 */
const extractPatchPath = path.join(__dirname, '../../../scripts/patch-nsis-extract.mjs');

describe('NSIS 目录存在性判断', () => {
  it('installer.nsh 使用通配符判断目录，避免尾反斜杠被 IfFileExists 判成不存在', () => {
    // 安装器脚本源码
    const source = fs.readFileSync(installerPath, 'utf8');
    // 尾反斜杠形式在 NSIS 3.0.4 实测返回 false，目录必须用 \*.* 判断
    expect(source).not.toMatch(/IfFileExists\s+"[^"]*\\"\s/);
    expect(source).toContain('IfFileExists "$INSTDIR\\*.*" 0 _instdir_clean');
    expect(source).toContain('IfFileExists "$INSTDIR\\*.*" 0 _recreate_clean_instdir');
    expect(source).toContain('IfFileExists "$R6\\*.*" 0 _yuan_legacy_move_done');
  });

  it('解压失败回滚判断同样使用目录通配符，确保旧目录可恢复', () => {
    // 解压补丁脚本源码
    const source = fs.readFileSync(extractPatchPath, 'utf8');
    expect(source).toContain('IfFileExists "$yuanRollbackDir\\\\*.*" 0 yuan_extract_show_error');
  });
});
