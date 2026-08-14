import { SoftwareInfo, SoftwareOptions } from '..';
import { execSync } from 'child_process';
import { isNameMatch } from '../isNameMatch';
import fs from 'fs';
import path from 'path';
import { cleanSoftwareName } from '../cleanSoftwareName';

/**
 * 在指定目录中查找可执行文件
 */
function findExecutableInPath(
  installPath: string,
  softwareName: string,
): string | null {
  if (!installPath || !fs.existsSync(installPath)) {
    return null;
  }

  try {
    const cleanName = cleanSoftwareName(softwareName).toLowerCase();
    const originalName = softwareName.toLowerCase();

    const searchPatterns: string[] = [
      `${cleanName}.exe`,
      `${originalName}.exe`,
      `${softwareName}.exe`,
      'main.exe',
      'app.exe',
      'launcher.exe',
      'start.exe',
      'run.exe',
    ];

    if (/[\u4e00-\u9fff]/.test(softwareName)) {
      const chineseToEnglish: Record<string, string[]> = {
        Yuna: ['yuna', 'yuan', 'yuanplatform', 'ape', 'apeplatform'],
        腾讯会议: ['tencent', 'wemeet', 'meeting'],
        微信: ['wechat', 'weixin'],
      };

      const englishNames = chineseToEnglish[softwareName] || [];
      englishNames.forEach((name) => {
        searchPatterns.push(`${name}.exe`);
      });
    }

    const searchExeFiles = (dir: string, depth = 0): string | null => {
      if (depth > 3) return null;

      try {
        const items = fs.readdirSync(dir);
        const foundExes: { path: string; priority: number; name: string }[] =
          [];

        for (const item of items) {
          const itemPath = path.join(dir, item);
          const stats = fs.statSync(itemPath);

          if (stats.isFile() && item.toLowerCase().endsWith('.exe')) {
            const itemLower = item.toLowerCase();
            const exeName = itemLower.replace('.exe', '');

            let priority = 0;

            if (
              itemLower.includes('uninstall') ||
              itemLower.includes('uninst')
            ) {
              priority = 1;
            } else {
              for (const pattern of searchPatterns) {
                if (itemLower === pattern) {
                  priority = 100;
                  break;
                }
              }

              if (priority === 0) {
                if (
                  exeName.includes(cleanName) ||
                  cleanName.includes(exeName)
                ) {
                  priority = 80;
                }

                const nameWords = originalName
                  .split(/[\s\-_]+/)
                  .filter((word) => word.length > 2);
                for (const word of nameWords) {
                  if (exeName.includes(word) || word.includes(exeName)) {
                    priority = Math.max(priority, 60);
                  }
                }

                if (/[\u4e00-\u9fff]/.test(softwareName)) {
                  const possibleNames = [
                    'yuna',
                    'yuan',
                    'ape',
                    'platform',
                    'tencent',
                    'wechat',
                    'weixin',
                  ];
                  for (const name of possibleNames) {
                    if (exeName.includes(name) && cleanName.length > 0) {
                      priority = Math.max(priority, 70);
                    }
                  }
                }

                if (['main', 'app', 'launcher', 'start'].includes(exeName)) {
                  priority = Math.max(priority, 50);
                }
              }
            }

            if (priority > 0) {
              foundExes.push({ path: itemPath, priority, name: item });
            }
          }
        }

        if (foundExes.length > 0) {
          foundExes.sort((a, b) => b.priority - a.priority);
          return foundExes[0].path;
        }

        for (const item of items) {
          const itemPath = path.join(dir, item);
          try {
            const stats = fs.statSync(itemPath);
            if (stats.isDirectory() && !item.startsWith('.')) {
              const result = searchExeFiles(itemPath, depth + 1);
              if (result) return result;
            }
          } catch {
            continue;
          }
        }
      } catch {
        return null;
      }

      return null;
    };

    return searchExeFiles(installPath);
  } catch {
    return null;
  }
}

/**
 * Windows系统下获取软件安装路径
 */
export function getWindowsInstallPath(
  softwareName: string,
  options: SoftwareOptions,
): string | null {
  const { exactMatch, caseSensitive } = options;
  const searchPaths = [
    'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  ];

  for (const searchPath of searchPaths) {
    try {
      const cmd = `chcp 65001 > nul && reg query "${searchPath}" /s /f "${softwareName}"`;
      const output = execSync(cmd, {
        stdio: 'pipe',
        encoding: 'utf8',
      }).toString();

      const keyMatch = output.match(/HKEY_[^\r\n]+/g);
      if (!keyMatch) continue;

      for (const key of keyMatch) {
        try {
          const detailCmd = `chcp 65001 > nul && reg query "${key}"`;
          const detailOutput = execSync(detailCmd, {
            stdio: 'pipe',
            encoding: 'utf8',
          }).toString();

          const displayNameMatch = detailOutput
            .match(/DisplayName\s+REG_SZ\s+(.+)/)?.[1]
            ?.trim();
          const shouldProcess =
            !displayNameMatch ||
            isNameMatch(displayNameMatch, softwareName, {
              exactMatch,
              caseSensitive,
            });

          if (shouldProcess) {
            const installLocationMatch = detailOutput
              .match(/InstallLocation\s+REG_SZ\s+(.+)/)?.[1]
              ?.trim();
            if (installLocationMatch) {
              return installLocationMatch;
            }

            const installPathMatch = detailOutput
              .match(/InstallPath\s+REG_SZ\s+(.+)/)?.[1]
              ?.trim();
            if (installPathMatch) {
              return installPathMatch;
            }

            const uninstallMatch = detailOutput
              .match(/UninstallString\s+REG_SZ\s+"?([^"]+)/)?.[1]
              ?.trim();
            if (uninstallMatch) {
              const extractedPath = path.dirname(uninstallMatch);
              if (fs.existsSync(extractedPath)) {
                return extractedPath;
              }
            }
          }
        } catch {
          continue;
        }
      }
    } catch {
      continue;
    }
  }
  return null;
}

/**
 * Windows系统下获取软件详细信息
 */
export function getWindowsSoftwareInfo(
  softwareName: string,
  options: SoftwareOptions,
): SoftwareInfo | null {
  const { exactMatch, caseSensitive } = options;
  const searchPaths = [
    'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  ];

  for (const searchPath of searchPaths) {
    try {
      const cmd = `chcp 65001 > nul && reg query "${searchPath}" /s /f "${softwareName}"`;
      const output = execSync(cmd, {
        stdio: 'pipe',
        encoding: 'utf8',
      }).toString();

      const keyMatch = output.match(/HKEY_[^\r\n]+/g);
      if (!keyMatch) continue;

      for (const key of keyMatch) {
        try {
          const detailCmd = `chcp 65001 > nul && reg query "${key}"`;
          const detailOutput = execSync(detailCmd, {
            stdio: 'pipe',
            encoding: 'utf8',
          }).toString();

          const displayNameMatch = detailOutput
            .match(/DisplayName\s+REG_SZ\s+(.+)/)?.[1]
            ?.trim();
          const shouldProcess =
            !displayNameMatch ||
            isNameMatch(displayNameMatch, softwareName, {
              exactMatch,
              caseSensitive,
            });

          if (shouldProcess) {
            const installLocationMatch = detailOutput
              .match(/InstallLocation\s+REG_SZ\s+(.+)/)?.[1]
              ?.trim();
            const installPathMatch = detailOutput
              .match(/InstallPath\s+REG_SZ\s+(.+)/)?.[1]
              ?.trim();
            const version = detailOutput
              .match(/DisplayVersion\s+REG_SZ\s+(.+)/)?.[1]
              ?.trim();

            let installPath = installLocationMatch || installPathMatch;

            if (!installPath) {
              const uninstallMatch = detailOutput
                .match(/UninstallString\s+REG_SZ\s+"?([^"]+)/)?.[1]
                ?.trim();
              if (uninstallMatch) {
                const extractedPath = path.dirname(uninstallMatch);
                if (fs.existsSync(extractedPath)) {
                  installPath = extractedPath;
                }
              }
            }

            if (installPath) {
              const exePath = findExecutableInPath(installPath, softwareName);
              return {
                name: displayNameMatch || softwareName,
                installPath: installPath,
                exePath: exePath || null,
                version: version || undefined,
              };
            }
          }
        } catch {
          continue;
        }
      }
    } catch {
      continue;
    }
  }
  return null;
}
