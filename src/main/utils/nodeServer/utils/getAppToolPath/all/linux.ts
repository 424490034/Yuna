import { SearchOptions, SoftwarePathInfo } from '..';
import fs from 'fs';
import path from 'path';
import { isLinuxSystemCommand } from '../isLinuxSystemCommand';

/**
 * Linux系统下获取所有软件
 */
export function getAllLinuxSoftware(
  options: SearchOptions,
): SoftwarePathInfo[] {
  const { includeSystemApps = false, maxResults = 100 } = options;
  const softwareList: SoftwarePathInfo[] = [];
  const searchPaths = ['/usr/bin', '/usr/local/bin', '/opt', '/snap/bin'];

  for (const searchPath of searchPaths) {
    try {
      if (!fs.existsSync(searchPath)) continue;

      const items = fs.readdirSync(searchPath);
      for (const item of items) {
        if (softwareList.length >= maxResults) break;

        const fullPath = path.join(searchPath, item);
        try {
          const stats = fs.statSync(fullPath);
          if (stats.isFile() && stats.mode & parseInt('111', 8)) {
            if (!includeSystemApps && isLinuxSystemCommand(item)) continue;

            softwareList.push({
              name: item,
              path: fullPath,
            });
          }
        } catch {
          continue;
        }
      }
    } catch {
      continue;
    }
  }

  return softwareList.sort((a, b) => a.name.localeCompare(b.name));
}
