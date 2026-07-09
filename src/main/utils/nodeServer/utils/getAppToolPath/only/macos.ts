import { SoftwareInfo, SoftwareOptions } from '..';
import { isNameMatch } from '../isNameMatch';
import fs from 'fs';
import path from 'path';

/**
 * macOS系统下获取软件安装路径
 */
export function getMacInstallPath(
  softwareName: string,
  options: SoftwareOptions,
): string | null {
  const { exactMatch, caseSensitive } = options;
  const searchPaths = [
    '/Applications',
    '/System/Applications',
    '~/Applications',
  ];

  for (const searchPath of searchPaths) {
    try {
      const expandedPath = searchPath.startsWith('~')
        ? path.join(process.env.HOME || '', searchPath.slice(2))
        : searchPath;

      if (!fs.existsSync(expandedPath)) continue;

      const items = fs.readdirSync(expandedPath);
      for (const item of items) {
        if (item.endsWith('.app')) {
          const appName = item.replace('.app', '');
          if (
            isNameMatch(appName, softwareName, { exactMatch, caseSensitive })
          ) {
            return path.join(expandedPath, item);
          }
        }
      }
    } catch {
      continue;
    }
  }
  return null;
}

/**
 * macOS系统下获取软件详细信息
 */
export function getMacSoftwareInfo(
  softwareName: string,
  options: SoftwareOptions,
): SoftwareInfo | null {
  const { exactMatch, caseSensitive } = options;
  const searchPaths = [
    '/Applications',
    '/System/Applications',
    '~/Applications',
  ];

  for (const searchPath of searchPaths) {
    try {
      const expandedPath = searchPath.startsWith('~')
        ? path.join(process.env.HOME || '', searchPath.slice(2))
        : searchPath;

      if (!fs.existsSync(expandedPath)) continue;

      const items = fs.readdirSync(expandedPath);
      for (const item of items) {
        if (item.endsWith('.app')) {
          const appName = item.replace('.app', '');
          if (
            isNameMatch(appName, softwareName, { exactMatch, caseSensitive })
          ) {
            const appPath = path.join(expandedPath, item);
            const executablePath = path.join(
              appPath,
              'Contents',
              'MacOS',
              appName,
            );

            let version: string | undefined;
            try {
              const plistPath = path.join(appPath, 'Contents', 'Info.plist');
              if (fs.existsSync(plistPath)) {
                const plistContent = fs.readFileSync(plistPath, 'utf8');
                const versionMatch = plistContent.match(
                  /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/,
                );
                version = versionMatch?.[1];
              }
            } catch {
              // ignore
            }

            return {
              name: appName,
              installPath: appPath,
              exePath: fs.existsSync(executablePath) ? executablePath : null,
              version,
            };
          }
        }
      }
    } catch {
      continue;
    }
  }
  return null;
}
