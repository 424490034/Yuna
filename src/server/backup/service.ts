import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { create as createTar, extract as extractTar } from 'tar';
import { CURRENT_SQLITE_SCHEMA_VERSION } from '../history/sqliteStore';
import {
  BACKUP_FORMAT,
  BACKUP_MANIFEST_FILE,
  BACKUP_MANIFEST_VERSION,
  BACKUP_PAYLOAD_DIR,
  type BackupFileEntry,
  type BackupManifest,
  type BackupPaths,
  type CreateBackupOptions,
  type CreateBackupResult,
  type RestoreBackupOptions,
  type RestoreBackupResult,
  type RestorePlanEntry,
} from './types';

/** 备份最大条目数 */
const MAX_ARCHIVE_ENTRIES = 100_000;
/** 备份最大解压字节数 */
const MAX_ARCHIVE_BYTES = 20 * 1024 * 1024 * 1024;
/** 备份临时目录前缀 */
const TEMP_PREFIX = 'yuna-backup-';

/** 备份源 */
interface BackupSource {
  /** 归档内路径 */
  archivePath: string;
  /** 源文件或目录 */
  sourcePath: string;
  /** 类型 */
  kind: 'file' | 'dir';
  /** 是否跳过相对路径 */
  skip?: (relative: string) => boolean;
}

/** 判断路径是否存在 */
const exists = async (filePath: string): Promise<boolean> => {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
};

/** 计算文件 SHA-256 */
const sha256File = async (filePath: string): Promise<string> => {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk as Buffer);
  }
  return hash.digest('hex');
};

/** 复制单个文件 */
const copyFile = async (source: string, target: string): Promise<void> => {
  await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  await fs.copyFile(source, target);
};

/**
 * 递归复制目录并跳过符号链接
 * @param source 源目录
 * @param target 目标目录
 * @param skip 跳过判定
 */
const copyDirectory = async (
  source: string,
  target: string,
  skip?: (relative: string) => boolean,
): Promise<void> => {
  const entries = await fs.readdir(source, { withFileTypes: true });
  for (const entry of entries) {
    const relative = entry.name;
    if (skip?.(relative)) {
      continue;
    }
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (entry.isSymbolicLink()) {
      continue;
    }
    if (entry.isDirectory()) {
      await copyDirectory(from, to, (child) =>
        Boolean(skip?.(`${relative}/${child}`)),
      );
      continue;
    }
    if (entry.isFile()) {
      await copyFile(from, to);
    }
  }
};

/**
 * 收集目录内文件
 * @param root 根目录
 * @param current 当前目录
 * @param output 输出
 */
const walkFiles = async (
  root: string,
  current: string,
  output: Array<{ absolute: string; relative: string }>,
): Promise<void> => {
  const entries = await fs.readdir(current, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isSymbolicLink()) {
      continue;
    }
    const absolute = path.join(current, entry.name);
    if (entry.isDirectory()) {
      await walkFiles(root, absolute, output);
      continue;
    }
    if (entry.isFile()) {
      output.push({
        absolute,
        relative: path.relative(root, absolute).split(path.sep).join('/'),
      });
    }
  }
};

/** 创建插件数据跳过判定 */
const createPluginDataSkip = (
  includeSecrets: boolean,
): ((relative: string) => boolean) => {
  return (relative) => {
    if (relative === '.staging' || relative === 'node_modules' || relative === '.git') {
      return true;
    }
    return !includeSecrets && relative.split('/').includes('secrets');
  };
};

/** 构建备份源 */
const buildSources = (
  paths: BackupPaths,
  options: CreateBackupOptions,
): { sources: BackupSource[]; includes: string[]; excludes: string[]; warnings: string[] } => {
  const sources: BackupSource[] = [
    { archivePath: 'payload/config/server-settings.json', sourcePath: paths.settingsFile, kind: 'file' },
    { archivePath: 'payload/history/server-history.json', sourcePath: paths.historyFile, kind: 'file' },
    { archivePath: 'payload/history/server-history.db', sourcePath: paths.historyDbFile, kind: 'file' },
    { archivePath: 'payload/history/server-history.db-wal', sourcePath: `${paths.historyDbFile}-wal`, kind: 'file' },
    { archivePath: 'payload/history/server-history.db-shm', sourcePath: `${paths.historyDbFile}-shm`, kind: 'file' },
    { archivePath: 'payload/media/media-tasks.json', sourcePath: paths.mediaTasksFile, kind: 'file' },
    { archivePath: 'payload/plugins/plugins-state.json', sourcePath: path.join(paths.pluginsDir, 'plugins-state.json'), kind: 'file' },
    { archivePath: 'payload/plugins/packages', sourcePath: path.join(paths.pluginsDir, 'packages'), kind: 'dir' },
    {
      archivePath: 'payload/plugins/data',
      sourcePath: path.join(paths.pluginsDir, 'data'),
      kind: 'dir',
      skip: createPluginDataSkip(Boolean(options.includeSecrets)),
    },
    { archivePath: 'payload/nat/nat-diagnostics.json', sourcePath: paths.natDiagnosticsFile, kind: 'file' },
    { archivePath: 'payload/geoip/geoip-database.txt', sourcePath: paths.geoipDbFile, kind: 'file' },
    { archivePath: 'payload/nas/nas-directories.json', sourcePath: paths.nasConfigFile, kind: 'file' },
  ];
  const includes = ['settings', 'history', 'notifications', 'media', 'plugins', 'nat', 'geoip', 'nas'];
  const excludes = ['downloads', 'aria2-session', 'plugin-staging'];
  const warnings = [
    '媒体任务源站 cookies/headers 不会写入持久化文件',
    '设置文件可能包含代理凭据',
  ];
  if (!options.includeSecrets) {
    excludes.push('plugin-secrets');
    warnings.push('插件 secrets 未包含，恢复后需要重新配置插件密钥');
  }
  if (options.includeAuth) {
    sources.push(
      { archivePath: 'payload/auth/operator-token', sourcePath: paths.operatorTokenFile, kind: 'file' },
      { archivePath: 'payload/auth/device-tokens.json', sourcePath: paths.deviceTokensFile, kind: 'file' },
      { archivePath: 'payload/auth/auth-sessions.json', sourcePath: paths.sessionFile, kind: 'file' },
      { archivePath: 'payload/auth/auth-users.json', sourcePath: paths.userFile, kind: 'file' },
      { archivePath: 'payload/auth/task-ownership.json', sourcePath: paths.ownershipFile, kind: 'file' },
    );
    includes.push('auth');
    warnings.push('归档包含认证状态，请按高敏数据保管');
  } else {
    excludes.push('operator-token', 'device-tokens', 'sessions', 'users', 'ownership');
  }
  if (options.includeAudit) {
    sources.push({ archivePath: 'payload/auth/audit.jsonl', sourcePath: paths.auditFile, kind: 'file' });
    includes.push('audit');
  } else {
    excludes.push('audit');
  }
  if (options.includeBridge) {
    sources.push(
      { archivePath: 'payload/bridge/instance-id', sourcePath: path.join(paths.bridgeDataDir, 'instance-id'), kind: 'file' },
      { archivePath: 'payload/bridge/credentials.json', sourcePath: path.join(paths.bridgeDataDir, 'credentials.json'), kind: 'file' },
    );
    includes.push('bridge');
    warnings.push('归档包含桥接凭据，请按高敏数据保管');
  } else {
    excludes.push('bridge-credentials');
  }
  return { sources, includes, excludes, warnings };
};

/**
 * 解压备份归档到临时目录
 * @param archivePath 归档路径
 * @returns 临时目录
 */
const extractArchive = async (archivePath: string): Promise<string> => {
  const staging = await fs.mkdtemp(path.join(os.tmpdir(), TEMP_PREFIX));
  let entries = 0;
  let totalBytes = 0;
  try {
    await extractTar({
      file: archivePath,
      cwd: staging,
      preservePaths: false,
      strict: true,
      filter: (entryPath, entry) => {
        const normalized = entryPath.replace(/\\/g, '/');
        if (
          path.isAbsolute(normalized) ||
          normalized.includes('\0') ||
          normalized.split('/').includes('..')
        ) {
          throw new Error(`备份包含不安全路径：${entryPath}`);
        }
        const entryType =
          'type' in entry
            ? entry.type
            : entry.isFile()
              ? 'File'
              : entry.isDirectory()
                ? 'Directory'
                : 'Other';
        if (entryType !== 'File' && entryType !== 'Directory') {
          throw new Error(`备份包含不支持的条目类型：${entryType}`);
        }
        entries += 1;
        totalBytes += entry.size;
        if (entries > MAX_ARCHIVE_ENTRIES) {
          throw new Error('备份条目数量超过限制');
        }
        if (totalBytes > MAX_ARCHIVE_BYTES) {
          throw new Error('备份解压总量超过限制');
        }
        return true;
      },
    });
    return staging;
  } catch (error) {
    await fs.rm(staging, { recursive: true, force: true });
    throw error;
  }
};

/**
 * 读取并校验备份清单
 * @param staging 解压目录
 * @returns 清单
 */
const readManifest = async (staging: string): Promise<BackupManifest> => {
  const raw = await fs.readFile(path.join(staging, BACKUP_MANIFEST_FILE), 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('备份清单不是合法 JSON');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('备份清单格式无效');
  }
  const manifest = parsed as BackupManifest;
  if (
    manifest.format !== BACKUP_FORMAT ||
    manifest.manifestVersion !== BACKUP_MANIFEST_VERSION ||
    !manifest.schema ||
    !Array.isArray(manifest.files)
  ) {
    throw new Error('备份清单版本或格式不受支持');
  }
  const seen = new Set<string>();
  for (const file of manifest.files) {
    if (
      typeof file.path !== 'string' ||
      !file.path.startsWith(`${BACKUP_PAYLOAD_DIR}/`) ||
      file.path.includes('..') ||
      typeof file.size !== 'number' ||
      typeof file.sha256 !== 'string'
    ) {
      throw new Error('备份文件清单包含非法条目');
    }
    if (seen.has(file.path)) {
      throw new Error(`备份文件清单重复：${file.path}`);
    }
    seen.add(file.path);
    const absolute = path.join(staging, ...file.path.split('/'));
    const stat = await fs.stat(absolute);
    if (!stat.isFile() || stat.size !== file.size) {
      throw new Error(`备份文件大小不匹配：${file.path}`);
    }
    const digest = await sha256File(absolute);
    if (digest !== file.sha256) {
      throw new Error(`备份文件摘要不匹配：${file.path}`);
    }
  }
  return manifest;
};

/**
 * 创建备份归档
 * @param options 备份选项
 * @returns 备份结果
 */
export const createBackup = async (
  options: CreateBackupOptions,
): Promise<CreateBackupResult> => {
  const staging = await fs.mkdtemp(path.join(os.tmpdir(), TEMP_PREFIX));
  const payloadRoot = path.join(staging, BACKUP_PAYLOAD_DIR);
  try {
    const { sources, includes, excludes, warnings } = buildSources(
      options.paths,
      options,
    );
    for (const source of sources) {
      if (!(await exists(source.sourcePath))) {
        continue;
      }
      const target = path.join(staging, ...source.archivePath.split('/'));
      if (source.kind === 'file') {
        await copyFile(source.sourcePath, target);
        continue;
      }
      await copyDirectory(source.sourcePath, target, source.skip);
    }

    const files: Array<{ absolute: string; relative: string }> = [];
    await walkFiles(staging, payloadRoot, files);
    const entries: BackupFileEntry[] = [];
    for (const file of files) {
      const stat = await fs.stat(file.absolute);
      entries.push({
        path: file.relative,
        size: stat.size,
        sha256: await sha256File(file.absolute),
      });
    }
    const now = options.now ?? Date.now;
    const manifest: BackupManifest = {
      format: BACKUP_FORMAT,
      manifestVersion: BACKUP_MANIFEST_VERSION,
      createdAt: new Date(now()).toISOString(),
      appVersion: process.env.npm_package_version ?? 'unknown',
      schema: {
        archive: BACKUP_MANIFEST_VERSION,
        sqlite: CURRENT_SQLITE_SCHEMA_VERSION,
      },
      includes,
      excludes,
      files: entries,
      warnings,
    };
    await fs.writeFile(
      path.join(staging, BACKUP_MANIFEST_FILE),
      `${JSON.stringify(manifest, null, 2)}\n`,
      { encoding: 'utf8', mode: 0o600 },
    );
    await fs.mkdir(path.dirname(options.archivePath), {
      recursive: true,
      mode: 0o700,
    });
    await createTar(
      {
        gzip: true,
        file: options.archivePath,
        cwd: staging,
        portable: true,
      },
      [BACKUP_MANIFEST_FILE, BACKUP_PAYLOAD_DIR],
    );
    const stat = await fs.stat(options.archivePath);
    return {
      archivePath: options.archivePath,
      archiveBytes: stat.size,
      manifest,
    };
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
};

/**
 * 读取备份清单并校验文件摘要
 * @param archivePath 归档路径
 * @returns 清单
 */
export const inspectBackup = async (
  archivePath: string,
): Promise<BackupManifest> => {
  const staging = await extractArchive(archivePath);
  try {
    return await readManifest(staging);
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
};

/**
 * 构建恢复计划
 * @param manifest 清单
 * @param paths 目标路径
 * @returns 恢复计划
 */
const buildRestorePlan = (
  manifest: BackupManifest,
  paths: BackupPaths,
): RestorePlanEntry[] => {
  const plan: RestorePlanEntry[] = [];
  for (const file of manifest.files) {
    const parts = file.path.split('/');
    const relative = parts.slice(2).join('/');
    let target: string;
    if (file.path === 'payload/config/server-settings.json') {
      target = paths.settingsFile;
    } else if (file.path === 'payload/history/server-history.json') {
      target = paths.historyFile;
    } else if (file.path === 'payload/history/server-history.db') {
      target = paths.historyDbFile;
    } else if (file.path === 'payload/history/server-history.db-wal') {
      target = `${paths.historyDbFile}-wal`;
    } else if (file.path === 'payload/history/server-history.db-shm') {
      target = `${paths.historyDbFile}-shm`;
    } else if (file.path === 'payload/media/media-tasks.json') {
      target = paths.mediaTasksFile;
    } else if (file.path.startsWith('payload/plugins/')) {
      target = path.join(paths.pluginsDir, ...relative.split('/'));
    } else if (file.path === 'payload/nat/nat-diagnostics.json') {
      target = paths.natDiagnosticsFile;
    } else if (file.path === 'payload/geoip/geoip-database.txt') {
      target = paths.geoipDbFile;
    } else if (file.path === 'payload/nas/nas-directories.json') {
      target = paths.nasConfigFile;
    } else if (file.path === 'payload/auth/operator-token') {
      target = paths.operatorTokenFile;
    } else if (file.path === 'payload/auth/device-tokens.json') {
      target = paths.deviceTokensFile;
    } else if (file.path === 'payload/auth/auth-sessions.json') {
      target = paths.sessionFile;
    } else if (file.path === 'payload/auth/auth-users.json') {
      target = paths.userFile;
    } else if (file.path === 'payload/auth/task-ownership.json') {
      target = paths.ownershipFile;
    } else if (file.path === 'payload/auth/audit.jsonl') {
      target = paths.auditFile;
    } else if (file.path === 'payload/bridge/instance-id') {
      target = path.join(paths.bridgeDataDir, 'instance-id');
    } else if (file.path === 'payload/bridge/credentials.json') {
      target = path.join(paths.bridgeDataDir, 'credentials.json');
    } else {
      throw new Error(`备份包含未知路径：${file.path}`);
    }
    plan.push({ source: file.path, target });
  }
  return plan;
};

/**
 * 预览或恢复备份
 * @param options 恢复选项
 * @returns 恢复结果
 */
export const restoreBackup = async (
  options: RestoreBackupOptions,
): Promise<RestoreBackupResult> => {
  const staging = await extractArchive(options.archivePath);
  try {
    const manifest = await readManifest(staging);
    const plan = buildRestorePlan(manifest, options.paths);
    if (!options.apply) {
      return { applied: false, manifest, plan, restartRequired: true };
    }
    for (const entry of plan) {
      const source = path.join(staging, ...entry.source.split('/'));
      await copyFile(source, entry.target);
      if (process.platform !== 'win32') {
        try {
          await fs.chmod(entry.target, 0o600);
        } catch {
          // 权限收紧失败不阻断恢复
        }
      }
    }
    return { applied: true, manifest, plan, restartRequired: true };
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
};
