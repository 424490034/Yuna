import { execFile } from 'child_process';
import { shell } from 'electron';
import fs from 'fs';
import shortcutProperties, {
  WindowsShortcutPropertiesModule,
} from 'get-windows-shortcut-properties';
import lnkParser from './win-lnk-parser';
import icon from './file-icon-extractor';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { EXE_ICON_PATH } from '../config/folderAssets';
import { LnkFiles } from './nodeServer/types/desktopLnk';
import { v4 as uuidV4 } from 'uuid';
import { isExistFile, readDirectoryRecursivelySync } from './node/utils';
import { hasChineseCharacters } from './utils/isChinese';
import { runLimit } from './nodeServer/utils/runLimit';

const getWindowsShortcutProperties =
  shortcutProperties as WindowsShortcutPropertiesModule;

type CopyReturn = {
  targetPath: string;
  imagePath: string;
};

function isLikelyGarbage(str: string) {
  // 简单检测是否含有乱码字符
  // 可以根据实际需要调整检测标准
  // eslint-disable-next-line no-control-regex
  const asciiOnly = /^[\x00-\x7F]*$/;
  return !asciiOnly.test(str) && !hasChineseCharacters(str);
}

function parseIconLocation(
  iconLocation: string | undefined,
  iconIndex: number | undefined,
): { iconPath: string | undefined; index: number } {
  if (!iconLocation || iconLocation.trim().length === 0) {
    return {
      iconPath: undefined,
      index: typeof iconIndex === 'number' ? iconIndex : 0,
    };
  }
  const parts = iconLocation.split(',');
  const p = parts[0]?.trim();
  const idx = parts.length > 1 && parts[1] ? Number(parts[1]) : iconIndex;
  return {
    iconPath: p && p.length > 0 ? p : undefined,
    index: typeof idx === 'number' ? idx : 0,
  };
}

function stripQuotes(p?: string): string | undefined {
  if (!p) return undefined;
  return p.replace(/^"+|"+$/g, '').replace(/^'+|'+$/g, '');
}

function expandEnv(p?: string): string | undefined {
  if (!p) return undefined;
  return p.replace(
    /%([^%]+)%/g,
    (_m, v) => (process as unknown as NodeJS.Process).env[v] ?? _m,
  );
}

function normalizeIconCandidate(
  iconPath: string | undefined,
  lnkPath: string,
  targetPath: string | undefined,
  workingDir: string | undefined,
): string | undefined {
  const cleaned = stripQuotes(expandEnv(iconPath))?.replace(/^\\\?\\/, '');
  if (!cleaned) return undefined;
  if (path.isAbsolute(cleaned)) return cleaned;
  const baseDir =
    stripQuotes(workingDir) ||
    (targetPath
      ? path.dirname(stripQuotes(targetPath) as string)
      : path.dirname(lnkPath));
  return path.join(baseDir, cleaned);
}

function cleanupFilePath(p?: string): string | undefined {
  if (!p) return undefined;
  return stripQuotes(expandEnv(p))?.replace(/^\\\?\\/, '');
}

async function exeCacheCopyAndGetIcon(lnkPath: string): Promise<CopyReturn> {
  // 1) 异步解析 .lnk（cscript，不阻塞主线程）；失败时置空，稍后按需兜底
  let parsed: {
    targetPath: string;
    iconLocation?: string;
    workingDirectory?: string;
  } | null = null;
  try {
    parsed = await lnkParser(lnkPath, 936);
  } catch {
    parsed = null;
  }

  // 2) 依据 lnkParser 结果定位图标源（此阶段不触发任何同步外部进程）
  let iconLocParsed = parseIconLocation(parsed?.iconLocation, undefined);
  const candidateFromIconLoc = normalizeIconCandidate(
    iconLocParsed.iconPath,
    lnkPath,
    parsed?.targetPath,
    parsed?.workingDirectory,
  );
  let cleanedTargetPath = cleanupFilePath(parsed?.targetPath);
  let iconSourcePath =
    candidateFromIconLoc && isExistFile(candidateFromIconLoc)
      ? candidateFromIconLoc
      : cleanedTargetPath && isExistFile(cleanedTargetPath)
        ? cleanedTargetPath
        : undefined;

  // 按 target 目录探测同名 ico/png
  if (!iconSourcePath && cleanedTargetPath) {
    const dir = path.dirname(cleanedTargetPath);
    const base = path.basename(cleanedTargetPath).replace(/\.[^.]+$/, '');
    const probeFiles = fs
      .readdirSync(dir)
      .filter((f) => /\.(ico|png|dll|exe)$/i.test(f));
    const byName = probeFiles.find(
      (f) =>
        f.toLowerCase().includes(base.toLowerCase()) && /\.(ico|png)$/i.test(f),
    );
    const anyIco = probeFiles.find((f) => /\.(ico)$/i.test(f));
    const resolved = byName || anyIco;
    if (resolved) {
      iconSourcePath = path.join(dir, resolved);
    }
  }

  // 按 workingDir 探测（lnkParser 已提供，无需 powershell）
  if (!iconSourcePath && parsed?.workingDirectory) {
    try {
      const files = fs
        .readdirSync(parsed.workingDirectory)
        .filter((f) => /\.(ico|png)$/i.test(f));
      const resolved = files[0];
      if (resolved) {
        iconSourcePath = path.join(parsed.workingDirectory, resolved);
      }
    } catch {
      iconSourcePath = undefined;
    }
  }

  // 3) 按需兜底：仅当上述定位均失败时才同步解析一次（非无条件，避免阻塞主线程）
  if (!iconSourcePath) {
    let windowConfig: {
      TargetPath?: string;
      IconLocation?: string;
      IconIndex?: number;
      WorkingDirectory?: string;
    } | undefined;
    try {
      windowConfig = getWindowsShortcutProperties.sync([lnkPath])?.[0];
    } catch {
      windowConfig = undefined;
    }
    if (windowConfig) {
      const wd = windowConfig.WorkingDirectory as string | undefined;
      const fallbackIcon = parseIconLocation(
        windowConfig.IconLocation,
        windowConfig.IconIndex,
      );
      const fallbackCandidate = normalizeIconCandidate(
        fallbackIcon.iconPath,
        lnkPath,
        windowConfig.TargetPath,
        wd,
      );
      if (fallbackCandidate && isExistFile(fallbackCandidate)) {
        iconSourcePath = fallbackCandidate;
        iconLocParsed = fallbackIcon;
      } else if (windowConfig.TargetPath) {
        const fallbackTarget = cleanupFilePath(windowConfig.TargetPath);
        if (fallbackTarget && isExistFile(fallbackTarget)) {
          iconSourcePath = fallbackTarget;
        }
      }
      if (!iconSourcePath && wd) {
        try {
          const files = fs
            .readdirSync(wd)
            .filter((f) => /\.(ico|png)$/i.test(f));
          const resolved = files[0];
          if (resolved) {
            iconSourcePath = path.join(wd, resolved);
          }
        } catch {
          iconSourcePath = undefined;
        }
      }
      // 兜底结果回填 parsed，供 targetPath / workingDirectory 使用
      if (windowConfig.TargetPath) {
        parsed = {
          targetPath: windowConfig.TargetPath,
          iconLocation: windowConfig.IconLocation,
          workingDirectory: wd,
        };
        cleanedTargetPath = cleanupFilePath(windowConfig.TargetPath);
      }
    }
  }

  const baseName = iconSourcePath
    ? path.basename(iconSourcePath).replace(/\.[^.]+$/, '')
    : parsed?.targetPath.match(/\\([^\\]+)\.exe$/)?.[1] || '';

  const ICON_SIZE = 256;
  const hashInput = iconSourcePath
    ? `${iconSourcePath}:${iconLocParsed.index}:${ICON_SIZE}`
    : `${lnkPath}:${ICON_SIZE}`;
  const encodedString = crypto
    .createHash('md5')
    .update(hashInput)
    .digest('hex');
  const hashedName = encodedString;

  const imagePath = `${EXE_ICON_PATH}\\${hashedName}.png`;
  const invalid =
    !iconSourcePath || isLikelyGarbage(iconSourcePath) || baseName === 'Yuna';

  if (invalid) {
    return { imagePath: '', targetPath: cleanedTargetPath || '' };
  }

  // cache-first：图标已缓存直接返回，不再触发任何外部进程
  if (isExistFile(imagePath)) {
    return { imagePath, targetPath: cleanedTargetPath || '' };
  }

  return new Promise((resolve, reject) => {
    icon(
      iconSourcePath as string,
      EXE_ICON_PATH,
      (err) => {
        if (err) {
          const ext = path.extname(iconSourcePath as string).toLowerCase();
          if (ext === '.png' && !isExistFile(imagePath)) {
            try {
              fs.copyFileSync(iconSourcePath as string, imagePath);
              resolve({ imagePath, targetPath: cleanedTargetPath || '' });
              return;
            } catch {
              iconSourcePath = undefined;
            }
          }
          try {
            icon(
              lnkPath,
              EXE_ICON_PATH,
              (err2) => {
                if (!err2) {
                  resolve({ imagePath, targetPath: cleanedTargetPath || '' });
                  return;
                }
                reject(`Error extracting icon: ${err.message}`);
              },
              'png',
              hashedName,
              undefined,
              ICON_SIZE,
            );
            return;
          } catch (fallbackError) {
            reject(`Error extracting icon: ${String(fallbackError)}`);
            return;
          }
        }
        resolve({ imagePath, targetPath: cleanedTargetPath || '' });
      },
      'png',
      hashedName,
      iconLocParsed.index,
      ICON_SIZE,
    );
  });
}

// info 获取桌面路径
const desktopPath: string = path.join(os.homedir(), 'Desktop');

// 读取桌面文件
const getDesktopFiles = async (): Promise<string[]> => {
  try {
    // 公共桌面路径
    const publicDesktopPath = path.join(
      desktopPath.slice(0, desktopPath.indexOf('\\')),
      'Users',
      'Public',
      'Desktop',
    );
    const result = readDirectoryRecursivelySync(desktopPath, 1);
    const publicList = readDirectoryRecursivelySync(publicDesktopPath, 1);

    return [...result, ...publicList];
  } catch {
    return [];
  }
};

export type DesktopShortcutsResponse = {
  lnkFiles: LnkFiles[];
};

export const getDeskLnkList = async (): Promise<string[]> => {
  const files: string[] = await getDesktopFiles();

  // 过滤出所有 .lnk 文件
  const lnkFiles: string[] = files.filter(
    (file) => path.extname(file) === '.lnk',
  );

  return lnkFiles;
};

// info 主函数，用于获取桌面快捷方式的信息
export const getDesktopShortcuts =
  async (): Promise<DesktopShortcutsResponse> => {
    const lnkFiles = await getDeskLnkList();

    const lnkInfos = [];

    for (let i = 0; i < lnkFiles.length; i++) {
      const lnkPath = lnkFiles[i];
      let name;

      if (lnkPath) {
        const [lnkName] = lnkPath
          .slice(lnkPath.lastIndexOf('\\') + 1)
          .split('.lnk');

        name = lnkName;
      }

      lnkInfos.push({
        targetPath: '',
        iconPath: '',
        lnkPath,
        name,
        id: uuidV4(),
      });
    }

    return {
      lnkFiles: lnkInfos,
    };
  };

// 主函数：并发解析 .lnk 图标，按 targetPath 桌面优先去重，并上报进度
export const downloadDesktopLnkIcon = async (
  lnkFiles: LnkFiles[],
  onProgress?: (p: { done: number; total: number; currentName: string }) => void,
): Promise<LnkFiles[]> => {
  const total = lnkFiles.length;
  let done = 0;
  const results: LnkFiles[] = new Array(total);

  await runLimit(lnkFiles, 4, async (lnkFile, index) => {
    let iconPath = '';
    let targetPath = '';

    try {
      const { imagePath, targetPath: newTargetPath } =
        await exeCacheCopyAndGetIcon(lnkFile.lnkPath);
      targetPath = newTargetPath;
      iconPath = imagePath;
    } catch {
      iconPath = '';
    }

    results[index] = { ...lnkFile, iconPath, targetPath };
    done += 1;
    onProgress?.({
      done,
      total,
      currentName: lnkFile.name ?? path.basename(lnkFile.lnkPath),
    });
  });

  return dedupeByTarget(results);
};

// 按 targetPath 去重（桌面优先：保留首个出现项）；targetPath 为空不参与去重
export const dedupeByTarget = (items: LnkFiles[]): LnkFiles[] => {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (!item.targetPath) return true;
    if (seen.has(item.targetPath)) return false;
    seen.add(item.targetPath);
    return true;
  });
};

const hasUnsafePathCharacters = (value: string): boolean => {
  return Array.from(value).some((char) => {
    const codePoint = char.codePointAt(0);

    return typeof codePoint === 'number' && codePoint <= 31;
  });
};

const isSafeOpenPath = (value: string): boolean => {
  if (!value || value.length > 1000) return false;
  if (hasUnsafePathCharacters(value)) return false;
  if (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(value) && !/^[a-zA-Z]:[\\/]/.test(value))
    return false;

  return path.isAbsolute(value);
};

const splitShortcutArguments = (value?: string): string[] => {
  if (!value) return [];

  const matches = value.match(/"[^"]*"|\S+/g) ?? [];
  return matches.flatMap((item) => {
    const strippedItem = stripQuotes(item);
    return strippedItem ? [strippedItem] : [];
  });
};

export const openDesktopLnk = async (
  fullPath: string,
  args?: string,
): Promise<string> => {
  if (
    !isSafeOpenPath(fullPath) ||
    path.extname(fullPath).toLowerCase() !== '.lnk' ||
    !isExistFile(fullPath)
  ) {
    throw 'Invalid .lnk file path';
  }

  if (args && (!isSafeOpenPath(args) || !isExistFile(args))) {
    throw 'Invalid argument file path';
  }

  if (!args) {
    const errorMessage = await shell.openPath(fullPath);
    if (errorMessage) {
      throw `Error opening .lnk file: ${errorMessage}`;
    }

    return 'success';
  }

  const windowConfig = getWindowsShortcutProperties.sync([fullPath])?.[0];
  const targetPath = cleanupFilePath(windowConfig?.TargetPath);
  const workingDirectory = cleanupFilePath(windowConfig?.WorkingDirectory);
  const cwd =
    workingDirectory && isSafeOpenPath(workingDirectory) && fs.existsSync(workingDirectory)
      ? workingDirectory
      : undefined;
  if (!targetPath || !isSafeOpenPath(targetPath) || !isExistFile(targetPath)) {
    throw 'Invalid .lnk target path';
  }

  const shortcutArguments = splitShortcutArguments(windowConfig?.Arguments);

  return new Promise((resolve, reject) => {
    execFile(
      targetPath,
      [...shortcutArguments, args],
      { cwd, windowsHide: true },
      (error) => {
        if (error) {
          reject(`Error opening .lnk file: ${error.message}`);
        } else {
          resolve('success');
        }
      },
    );
  });
};
