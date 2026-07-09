import path from 'node:path';
import fs from 'node:fs/promises';
import { dynamicLogCreate } from '../../logger';

const securityLogger = dynamicLogCreate('ai-security');

export type ScanResult = {
  path: string;
  type: 'file' | 'directory' | 'symlink';
  size?: number;
  permissions?: string;
  modifiedAt?: number;
  issues: SecurityIssue[];
};

export type SecurityIssue = {
  severity: 'low' | 'medium' | 'high' | 'critical';
  category: string;
  message: string;
  details?: Record<string, unknown>;
};

export type PathScanConfig = {
  allowedPaths?: string[];
  deniedPaths?: string[];
  deniedExtensions?: string[];
  maxFileSize?: number;
  scanHidden?: boolean;
  followSymlinks?: boolean;
  checkPermissions?: boolean;
  checkOwnership?: boolean;
};

const DEFAULT_CONFIG: PathScanConfig = {
  deniedPaths: [
    '/etc',
    '/root',
    '/sys',
    '/proc',
    'C:\\Windows',
    'C:\\Program Files',
  ],
  deniedExtensions: ['.exe', '.dll', '.bat', '.cmd', '.ps1', '.sh'],
  maxFileSize: 100 * 1024 * 1024,
  scanHidden: false,
  followSymlinks: false,
  checkPermissions: true,
  checkOwnership: false,
};

let currentConfig: PathScanConfig = { ...DEFAULT_CONFIG };

export function configurePathScanner(config: Partial<PathScanConfig>): void {
  currentConfig = { ...DEFAULT_CONFIG, ...config };
  securityLogger.info(
    `[path-scanner] configured: ${JSON.stringify(Object.keys(currentConfig))}`,
  );
}

export function getPathScannerConfig(): PathScanConfig {
  return { ...currentConfig };
}

export function isPathAllowed(filePath: string): {
  allowed: boolean;
  reason?: string;
} {
  const normalized = path.normalize(filePath);

  if (currentConfig.allowedPaths && currentConfig.allowedPaths.length > 0) {
    let isAllowed = false;
    for (const allowed of currentConfig.allowedPaths) {
      if (normalized.startsWith(path.normalize(allowed))) {
        isAllowed = true;
        break;
      }
    }
    if (!isAllowed) {
      return { allowed: false, reason: 'Path not in allowed list' };
    }
  }

  if (currentConfig.deniedPaths) {
    for (const denied of currentConfig.deniedPaths) {
      if (normalized.startsWith(path.normalize(denied))) {
        return { allowed: false, reason: `Path in denied list: ${denied}` };
      }
    }
  }

  return { allowed: true };
}

export function hasDeniedExtension(filePath: string): boolean {
  if (!currentConfig.deniedExtensions) {
    return false;
  }
  const ext = path.extname(filePath).toLowerCase();
  return currentConfig.deniedExtensions.includes(ext);
}

export async function scanPath(filePath: string): Promise<ScanResult> {
  const normalized = path.normalize(filePath);
  const issues: SecurityIssue[] = [];

  const allowed = isPathAllowed(normalized);
  if (!allowed.allowed) {
    issues.push({
      severity: 'critical',
      category: 'access_denied',
      message: allowed.reason || 'Path not allowed',
    });
  }

  let stats;
  try {
    stats = await fs.stat(normalized);
  } catch (err) {
    issues.push({
      severity: 'critical',
      category: 'not_found',
      message: `Cannot access path: ${String(err)}`,
    });
    return { path: normalized, type: 'file', issues };
  }

  const isSymlink = stats.isSymbolicLink();
  if (isSymlink && !currentConfig.followSymlinks) {
    issues.push({
      severity: 'medium',
      category: 'symlink',
      message: 'Symbolic links are not followed by default',
    });
  }

  if (stats.isFile()) {
    if (currentConfig.maxFileSize && stats.size > currentConfig.maxFileSize) {
      issues.push({
        severity: 'high',
        category: 'size_limit',
        message: `File size (${stats.size}) exceeds limit (${currentConfig.maxFileSize})`,
      });
    }

    if (hasDeniedExtension(normalized)) {
      issues.push({
        severity: 'high',
        category: 'denied_extension',
        message: 'File extension is in deny list',
      });
    }

    const basename = path.basename(normalized);
    if (currentConfig.scanHidden === false && basename.startsWith('.')) {
      issues.push({
        severity: 'low',
        category: 'hidden_file',
        message: 'Hidden files may be scanned',
      });
    }
  }

  return {
    path: normalized,
    type: stats.isDirectory()
      ? 'directory'
      : stats.isSymbolicLink()
        ? 'symlink'
        : 'file',
    size: stats.size,
    modifiedAt: stats.mtimeMs,
    issues,
  };
}

export async function scanDirectory(
  dirPath: string,
  options?: {
    maxDepth?: number;
    onScan?: (path: string, depth: number) => void;
  },
): Promise<ScanResult[]> {
  const results: ScanResult[] = [];
  const maxDepth = options?.maxDepth ?? 10;

  const scan = async (currentPath: string, depth: number) => {
    if (depth > maxDepth) {
      return;
    }

    options?.onScan?.(currentPath, depth);

    const scanResult = await scanPath(currentPath);
    results.push(scanResult);

    if (scanResult.issues.some((i) => i.severity === 'critical')) {
      return;
    }

    if (scanResult.type === 'directory') {
      try {
        const entries = await fs.readdir(currentPath);
        for (const entry of entries) {
          const entryPath = path.join(currentPath, entry);
          await scan(entryPath, depth + 1);
        }
      } catch (err) {
        results.push({
          path: currentPath,
          type: 'directory',
          issues: [
            {
              severity: 'medium',
              category: 'read_error',
              message: String(err),
            },
          ],
        });
      }
    }
  };

  await scan(dirPath, 0);
  return results;
}

export function checkSecurityIssues(paths: string[]): {
  safe: boolean;
  issues: SecurityIssue[];
} {
  const allIssues: SecurityIssue[] = [];

  for (const filePath of paths) {
    const allowed = isPathAllowed(filePath);
    if (!allowed.allowed) {
      allIssues.push({
        severity: 'critical',
        category: 'access_denied',
        message: allowed.reason || 'Path not allowed',
        details: { path: filePath },
      });
    }

    if (hasDeniedExtension(filePath)) {
      allIssues.push({
        severity: 'high',
        category: 'denied_extension',
        message: 'File extension is not allowed',
        details: { path: filePath },
      });
    }
  }

  return {
    safe: allIssues.length === 0,
    issues: allIssues,
  };
}

export function sanitizeFileName(name: string): string {
  const invalidChars = /[<>:"|?*]/g;
  let sanitized = name.replace(invalidChars, '_');

  sanitized = sanitized.replace(/^\.+/, '');

  const maxLength = 255;
  if (sanitized.length > maxLength) {
    const ext = path.extname(sanitized);
    const basename = path.basename(sanitized, ext);
    sanitized = basename.slice(0, maxLength - ext.length) + ext;
  }

  return sanitized || 'unnamed';
}

export function isPathTraversal(filePath: string, basePath: string): boolean {
  const normalized = path.normalize(filePath);
  const normalizedBase = path.normalize(basePath);
  return !normalized.startsWith(normalizedBase);
}

export function resolveSafePath(
  filePath: string,
  basePath: string,
): string | null {
  const normalized = path.normalize(filePath);
  const resolved = path.resolve(basePath, normalized);

  if (isPathTraversal(resolved, basePath)) {
    return null;
  }

  return resolved;
}
