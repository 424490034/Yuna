/* eslint-disable no-console */
import { getWindowsInstallPath, getWindowsSoftwareInfo } from './only/win';
import { getMacInstallPath, getMacSoftwareInfo } from './only/macos';
import { getLinuxInstallPath, getLinuxSoftwareInfo } from './only/linux';
import { getAllWindowsSoftware } from './all/win';
import { getAllLinuxSoftware } from './all/linux';
import { getAllMacSoftware } from './all/macos';

export type SoftwareOptions = {
  exactMatch?: boolean;
  caseSensitive?: boolean;
};

export type SoftwareInfo = {
  installPath: string;
  exePath: string | null;
  name: string;
  version?: string;
};

export type SearchOptions = SoftwareOptions & {
  fuzzyMatch?: boolean;
  includeSystemApps?: boolean;
  maxResults?: number;
};

export type SoftwarePathInfo = {
  name: string;
  path: string;
  version?: string;
};

export type ScoredSoftwarePath = SoftwarePathInfo & {
  score: number;
};

/**
 * 获取已安装软件的安装路径
 */
function getSoftwareInstallPath(
  softwareName: string,
  options: SoftwareOptions = {},
): string | null {
  const { exactMatch = false, caseSensitive = false } = options;
  const isWindows = process.platform === 'win32';
  const isMac = process.platform === 'darwin';
  const isLinux = process.platform === 'linux';

  try {
    if (isWindows) {
      return getWindowsInstallPath(softwareName, { exactMatch, caseSensitive });
    } else if (isMac) {
      return getMacInstallPath(softwareName, { exactMatch, caseSensitive });
    } else if (isLinux) {
      return getLinuxInstallPath(softwareName, { exactMatch, caseSensitive });
    }

    throw new Error('Unsupported operating system');
  } catch (error) {
    console.error(
      `[Error] Failed to locate ${softwareName}: ${(error as Error).message}`,
    );
    return null;
  }
}

/**
 * 获取已安装软件的详细信息
 */
function getSoftwareInfo(
  softwareName: string,
  options: SoftwareOptions = {},
): SoftwareInfo | null {
  const { exactMatch = false, caseSensitive = false } = options;
  const isWindows = process.platform === 'win32';
  const isMac = process.platform === 'darwin';
  const isLinux = process.platform === 'linux';

  try {
    if (isWindows) {
      return getWindowsSoftwareInfo(softwareName, {
        exactMatch,
        caseSensitive,
      });
    } else if (isMac) {
      return getMacSoftwareInfo(softwareName, { exactMatch, caseSensitive });
    } else if (isLinux) {
      return getLinuxSoftwareInfo(softwareName, { exactMatch, caseSensitive });
    }

    throw new Error('Unsupported operating system');
  } catch (error) {
    console.error(
      `[Error] Failed to get software info for ${softwareName}: ${(error as Error).message}`,
    );
    return null;
  }
}

/**
 * 获取系统中所有已安装软件的路径列表
 */
function getAllSoftwarePaths(options: SearchOptions = {}): SoftwarePathInfo[] {
  const { includeSystemApps = false, maxResults = 100 } = options;
  const isWindows = process.platform === 'win32';
  const isMac = process.platform === 'darwin';
  const isLinux = process.platform === 'linux';

  try {
    if (isWindows) {
      return getAllWindowsSoftware({ includeSystemApps, maxResults });
    } else if (isMac) {
      return getAllMacSoftware({ includeSystemApps, maxResults });
    } else if (isLinux) {
      return getAllLinuxSoftware({ includeSystemApps, maxResults });
    }

    return [];
  } catch (error) {
    console.error(
      `[Error] Failed to get all software paths: ${(error as Error).message}`,
    );
    return [];
  }
}

/**
 * 智能搜索软件路径
 */
function searchSoftware(
  searchTerm: string,
  options: SearchOptions = {},
): ScoredSoftwarePath[] {
  const {
    fuzzyMatch = true,
    includeSystemApps = false,
    maxResults = 10,
  } = options;

  if (!searchTerm || typeof searchTerm !== 'string') {
    return [];
  }

  const allSoftware = getAllSoftwarePaths({
    includeSystemApps,
    maxResults: 200,
  });
  const searchTermLower = searchTerm.toLowerCase();
  const results: ScoredSoftwarePath[] = [];

  for (const software of allSoftware) {
    const nameLower = software.name.toLowerCase();
    let score = 0;

    if (nameLower === searchTermLower) {
      score = 100;
    } else if (nameLower.startsWith(searchTermLower)) {
      score = 90;
    } else if (nameLower.includes(searchTermLower)) {
      score = 80;
    } else if (fuzzyMatch) {
      score = calculateFuzzyScore(searchTermLower, nameLower);
    }

    if (score > 0) {
      results.push({
        ...software,
        score,
      });
    }
  }

  return results.sort((a, b) => b.score - a.score).slice(0, maxResults);
}

/**
 * 计算模糊匹配分数
 */
function calculateFuzzyScore(search: string, target: string): number {
  if (!search || !target) return 0;

  let score = 0;
  let searchIndex = 0;

  for (let i = 0; i < target.length && searchIndex < search.length; i++) {
    if (target[i] === search[searchIndex]) {
      score += 10;
      searchIndex++;
    }
  }

  if (searchIndex === search.length) {
    score += 20;
  }

  const matchRatio = searchIndex / search.length;
  score *= matchRatio;

  return Math.min(score, 70);
}

/**
 * 获取AI工具路径（向后兼容）
 */
function getToolPath(toolName: string): string | null {
  const toolMap: Record<string, string> = {
    trae: 'Trae',
    cursor: 'Cursor',
  };

  const searchName = toolMap[toolName.toLowerCase()] || toolName;
  return getSoftwareInstallPath(searchName);
}

export {
  getSoftwareInstallPath,
  getSoftwareInfo,
  getToolPath,
  getAllSoftwarePaths,
  searchSoftware,
};
