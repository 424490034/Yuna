import fs from 'node:fs';
import path from 'node:path';

/** 安装器脚本绝对路径 */
const installerPath = path.join(__dirname, '../../../assets/installer.nsh');
/** 解压模板补丁脚本绝对路径 */
const extractPatchPath = path.join(__dirname, '../../../scripts/patch-nsis-extract.mjs');

/** 安装器脚本源码（统一换行，便于断言） */
const installerSource = fs.readFileSync(installerPath, 'utf8').replace(/\r\n/g, '\n');

describe('NSIS 目录存在性判断', () => {
  it('installer.nsh 使用通配符判断目录，避免尾反斜杠被 IfFileExists 判成不存在', () => {
    // 尾反斜杠形式在 NSIS 3.0.4 实测返回 false，目录必须用 \*.* 判断
    expect(installerSource).not.toMatch(/IfFileExists\s+"[^"]*\\"\s/);
    expect(installerSource).toContain('IfFileExists "$R6\\*.*" 0 _yuan_legacy_move_done');
  });

  it('不能用 IfFileExists "$INSTDIR\\*.*" 判空：已存在的空目录会被判成非空', () => {
    // NSIS 的 FindFirstFile 对 *.* 会命中 "." 与 ".."，空目录同样会命中
    expect(installerSource).not.toContain('IfFileExists "$INSTDIR\\*.*" 0 _instdir_clean');
  });

  it('通过 FindFirst/FindNext 跳过 . 与 .. 来判断目录是否为空', () => {
    /** 判空函数源码 */
    const fnMatch = installerSource.match(/Function YuanIsDirectoryEmpty[\s\S]*?FunctionEnd/);
    expect(fnMatch).not.toBeNull();
    const fnSource = fnMatch?.[0] ?? '';
    expect(fnSource).toContain('FindFirst $R7 $R8 "$R5\\*.*"');
    expect(fnSource).toContain('StrCmp $R8 "." _yuan_is_empty_next');
    expect(fnSource).toContain('StrCmp $R8 ".." _yuan_is_empty_next');
    expect(fnSource).toContain('FindNext $R7 $R8');
    expect(fnSource).toContain('FindClose $R7');
  });

  it('空目录走全新安装分支，非空目录才做旧安装校验', () => {
    expect(installerSource).toContain('Call YuanIsDirectoryEmpty');
    expect(installerSource).toContain('Goto _instdir_clean');
    const emptyCallIdx = installerSource.indexOf('Call YuanIsDirectoryEmpty');
    expect(emptyCallIdx).toBeGreaterThan(-1);
    const productCheckIdx = installerSource.indexOf('Call YuanCheckProductInstallDir', emptyCallIdx);
    expect(productCheckIdx).toBeGreaterThan(emptyCallIdx);
  });

  it('解压失败回滚判断同样使用目录通配符，确保旧目录可恢复', () => {
    // 解压补丁脚本源码
    const source = fs.readFileSync(extractPatchPath, 'utf8');
    expect(source).toContain('IfFileExists "$yuanRollbackDir\\\\*.*" 0 yuan_extract_show_error');
  });
});
