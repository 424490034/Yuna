import { SoftwareInfo, SoftwareOptions } from '..';
import { execSync } from 'child_process';
import { isNameMatch } from '../isNameMatch';
import fs from 'fs';
import path from 'path';
import { cleanSoftwareName } from '../cleanSoftwareName';

/**
 * 在Linux目录中查找可执行文件
 */
function findLinuxExecutable(
  installPath: string,
  softwareName: string,
): string | null {
  if (!installPath || !fs.existsSync(installPath)) {
    return null;
  }

  try {
    const items = fs.readdirSync(installPath);
    const cleanName = cleanSoftwareName(softwareName).toLowerCase();

    for (const item of items) {
      const itemPath = path.join(installPath, item);
      try {
        const stats = fs.statSync(itemPath);
        if (stats.isFile() && stats.mode & parseInt('111', 8)) {
          const itemLower = item.toLowerCase();
          if (
            itemLower === cleanName ||
            itemLower === softwareName.toLowerCase() ||
            itemLower.includes(cleanName) ||
            cleanName.includes(itemLower)
          ) {
            return itemPath;
          }
        }
      } catch {
        continue;
      }
    }

    const binPath = path.join(installPath, 'bin');
    if (fs.existsSync(binPath)) {
      return findLinuxExecutable(binPath, softwareName);
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Linux系统下获取软件详细信息
 */
export function getLinuxSoftwareInfo(
  softwareName: string,
  options: SoftwareOptions,
): SoftwareInfo | null {
  const { exactMatch, caseSensitive } = options;
  const searchPaths = ['/usr/bin', '/usr/local/bin', '/opt', '/snap/bin'];

  for (const searchPath of searchPaths) {
    try {
      if (!fs.existsSync(searchPath)) continue;

      const items = fs.readdirSync(searchPath);
      for (const item of items) {
        if (isNameMatch(item, softwareName, { exactMatch, caseSensitive })) {
          const fullPath = path.join(searchPath, item);
          const stats = fs.statSync(fullPath);
          if (stats.isFile() && stats.mode & parseInt('111', 8)) {
            return {
              name: item,
              installPath: searchPath,
              exePath: fullPath,
              version: undefined,
            };
          } else if (stats.isDirectory()) {
            const executablePath = findLinuxExecutable(fullPath, softwareName);
            return {
              name: item,
              installPath: fullPath,
              exePath: executablePath,
              version: undefined,
            };
          }
        }
      }
    } catch {
      continue;
    }
  }

  try {
    const result = execSync(`which ${softwareName}`, { stdio: 'pipe' })
      .toString()
      .trim();
    if (result && fs.existsSync(result)) {
      return {
        name: softwareName,
        installPath: path.dirname(result),
        exePath: result,
        version: undefined,
      };
    }
  } catch {
    // ignore
  }

  return null;
}

/**
 * Linux系统下获取软件安装路径
 */
export function getLinuxInstallPath(
  softwareName: string,
  options: SoftwareOptions,
): string | null {
  const { exactMatch, caseSensitive } = options;
  const searchPaths = ['/usr/bin', '/usr/local/bin', '/opt', '/snap/bin'];

  for (const searchPath of searchPaths) {
    try {
      if (!fs.existsSync(searchPath)) continue;

      const items = fs.readdirSync(searchPath);
      for (const item of items) {
        if (isNameMatch(item, softwareName, { exactMatch, caseSensitive })) {
          const fullPath = path.join(searchPath, item);
          const stats = fs.statSync(fullPath);
          if (stats.isFile() && stats.mode & parseInt('111', 8)) {
            return fullPath;
          } else if (stats.isDirectory()) {
            return fullPath;
          }
        }
      }
    } catch {
      continue;
    }
  }

  try {
    const result = execSync(`which ${softwareName}`, { stdio: 'pipe' })
      .toString()
      .trim();
    if (result && fs.existsSync(result)) {
      return result;
    }
  } catch {
    // ignore
  }

  return null;
}
