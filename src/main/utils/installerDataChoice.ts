/**
 * @file 安装器数据目录选择（$INSTDIR\yuna-data.ini）
 * info 安装器交互页可选：系统默认 / 安装目录同级 yuna_database / 自定义数据根目录
 * info 安装器用 NSIS WriteINIStr 写入（UTF-16LE），应用启动时在 app ready 前读取。
 */
import fs from 'node:fs';
import path from 'node:path';

/** 安装器数据目录选择文件名（位于安装目录） */
export const INSTALLER_DATA_CHOICE_FILE = 'yuna-data.ini';

/** 安装器数据目录选择 */
export type InstallerDataChoice =
  | { mode: 'system' }
  | { mode: 'yuna_database' }
  | { mode: 'custom'; root: string };

/**
 * 解码安装器 INI 文本
 * @param raw INI 文件字节
 * @returns 文本内容（去掉 BOM）
 */
export function decodeInstallerDataIni(raw: Uint8Array): string {
  const buffer = Buffer.from(raw);
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return buffer.toString('utf16le', 2);
  }
  return buffer.toString('utf8').replace(/^\uFEFF/, '');
}

/**
 * 解析安装器数据目录选择
 * @param text INI 文本
 * @returns 有效选择；缺失或非法时返回 null（继续走默认逻辑）
 */
export function parseInstallerDataChoice(text: string): InstallerDataChoice | null {
  let section = '';
  let mode = '';
  let root = '';
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '') {
      continue;
    }
    if (line.startsWith('[') && line.endsWith(']')) {
      section = line.slice(1, -1).trim().toLowerCase();
      continue;
    }
    if (section !== 'data') {
      continue;
    }
    const eq = line.indexOf('=');
    if (eq < 0) {
      continue;
    }
    const key = line.slice(0, eq).trim().toLowerCase();
    const value = line.slice(eq + 1).trim();
    if (key === 'mode') {
      mode = value.toLowerCase();
    } else if (key === 'root') {
      root = value;
    }
  }
  if (mode === 'system' || mode === 'yuna_database') {
    return { mode };
  }
  if (mode === 'custom' && root !== '' && path.isAbsolute(root)) {
    return { mode: 'custom', root: path.normalize(root) };
  }
  return null;
}

/**
 * 读取安装器数据目录选择
 * @param execDir 安装目录（可执行文件所在目录）
 * @returns 有效选择；文件不存在或解析失败时返回 null
 */
export function readInstallerDataChoice(execDir: string): InstallerDataChoice | null {
  try {
    const raw = fs.readFileSync(path.join(execDir, INSTALLER_DATA_CHOICE_FILE));
    return parseInstallerDataChoice(decodeInstallerDataIni(raw));
  } catch {
    return null;
  }
}
