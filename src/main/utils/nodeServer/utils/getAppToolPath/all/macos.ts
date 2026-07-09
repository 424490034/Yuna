import { SearchOptions, SoftwarePathInfo } from '..';
import fs from 'fs';
import path from 'path';

/**
 * macOS系统下获取所有软件
 */
export function getAllMacSoftware(options: SearchOptions): SoftwarePathInfo[] {
  const { includeSystemApps = false, maxResults = 100 } = options;
  const softwareList: SoftwarePathInfo[] = [];
  const searchPaths = includeSystemApps
    ? ['/Applications', '/System/Applications', '~/Applications']
    : ['/Applications', '~/Applications'];

  for (const searchPath of searchPaths) {
    try {
      const expandedPath = searchPath.startsWith('~')
        ? path.join(process.env.HOME || '', searchPath.slice(2))
        : searchPath;

      if (!fs.existsSync(expandedPath)) continue;

      const items = fs.readdirSync(expandedPath);
      for (const item of items) {
        if (softwareList.length >= maxResults) break;

        if (item.endsWith('.app')) {
          const appName = item.replace('.app', '');
          const fullPath = path.join(expandedPath, item);

          let version: string | undefined;
          try {
            const plistPath = path.join(fullPath, 'Contents', 'Info.plist');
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

          softwareList.push({
            name: appName,
            path: fullPath,
            version,
          });
        }
      }
    } catch {
      continue;
    }
  }

  return softwareList.sort((a, b) => a.name.localeCompare(b.name));
}
