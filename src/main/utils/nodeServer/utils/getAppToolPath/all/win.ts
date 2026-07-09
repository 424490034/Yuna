/* eslint-disable no-console */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { cleanSoftwareName } from '../cleanSoftwareName';
import { isSystemApp } from '../isSystemApp';
import { SearchOptions, SoftwarePathInfo } from '..';

/**
 * Windows系统下获取所有软件
 */
export function getAllWindowsSoftware(
  options: SearchOptions,
): SoftwarePathInfo[] {
  const { includeSystemApps = false, maxResults = 100 } = options;
  const softwareList: SoftwarePathInfo[] = [];
  const searchPaths = [
    'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  ];

  for (const searchPath of searchPaths) {
    try {
      const cmd = `chcp 65001 > nul && reg query "${searchPath}"`;
      const output = execSync(cmd, {
        stdio: 'pipe',
        encoding: 'utf8',
      }).toString();
      const keyMatches = output.match(/HKEY_[^\r\n]+/g) || [];

      for (const key of keyMatches) {
        if (softwareList.length >= maxResults) break;

        try {
          const detailCmd = `chcp 65001 > nul && reg query "${key}"`;
          const detailOutput = execSync(detailCmd, {
            stdio: 'pipe',
            encoding: 'utf8',
          }).toString();

          let displayName = detailOutput
            .match(/DisplayName\s+REG_SZ\s+(.+)/)?.[1]
            ?.trim();
          if (!displayName) continue;

          displayName = cleanSoftwareName(displayName);
          if (!displayName) continue;

          if (!includeSystemApps && isSystemApp(displayName)) continue;

          const installLocation = detailOutput
            .match(/InstallLocation\s+REG_SZ\s+(.+)/)?.[1]
            ?.trim();
          const installPath = detailOutput
            .match(/InstallPath\s+REG_SZ\s+(.+)/)?.[1]
            ?.trim();
          const version = detailOutput
            .match(/DisplayVersion\s+REG_SZ\s+(.+)/)?.[1]
            ?.trim();

          let softwarePath = installLocation || installPath;

          if (!softwarePath) {
            const uninstallString = detailOutput
              .match(/UninstallString\s+REG_SZ\s+"?([^"]+)/)?.[1]
              ?.trim();
            if (uninstallString) {
              const extractedPath = path.dirname(uninstallString);
              if (fs.existsSync(extractedPath)) {
                softwarePath = extractedPath;
              }
            }
          }

          if (
            softwarePath &&
            !softwareList.some((item) => item.name === displayName)
          ) {
            softwareList.push({
              name: displayName,
              path: softwarePath,
              version: version || undefined,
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
