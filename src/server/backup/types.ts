/** 备份格式标识 */
export const BACKUP_FORMAT = 'yuna-download-backup';

/** 备份清单版本 */
export const BACKUP_MANIFEST_VERSION = 1;

/** 备份归档内清单路径 */
export const BACKUP_MANIFEST_FILE = 'manifest.json';

/** 备份载荷根目录 */
export const BACKUP_PAYLOAD_DIR = 'payload';

/** 备份文件条目 */
export interface BackupFileEntry {
  /** 归档内相对路径 */
  path: string;
  /** 文件字节数 */
  size: number;
  /** SHA-256 摘要 */
  sha256: string;
}

/** 备份清单 */
export interface BackupManifest {
  /** 格式标识 */
  format: typeof BACKUP_FORMAT;
  /** 清单版本 */
  manifestVersion: number;
  /** 创建时间 ISO 字符串 */
  createdAt: string;
  /** 应用版本 */
  appVersion: string;
  /** 归档结构版本 */
  schema: {
    /** 归档格式版本 */
    archive: number;
    /** SQLite 结构版本 */
    sqlite: number;
  };
  /** 已包含的数据域 */
  includes: string[];
  /** 明确排除的数据域 */
  excludes: string[];
  /** 文件清单 */
  files: BackupFileEntry[];
  /** 警告 */
  warnings: string[];
}

/** 备份路径映射 */
export interface BackupPaths {
  /** 数据目录 */
  dataDir: string;
  /** 服务设置文件 */
  settingsFile: string;
  /** 历史 JSON 文件 */
  historyFile: string;
  /** 历史数据库文件 */
  historyDbFile: string;
  /** 媒体任务文件 */
  mediaTasksFile: string;
  /** 插件目录 */
  pluginsDir: string;
  /** NAT 诊断文件 */
  natDiagnosticsFile: string;
  /** GeoIP 数据文件 */
  geoipDbFile: string;
  /** NAS 目录配置 */
  nasConfigFile: string;
  /** 操作员令牌文件 */
  operatorTokenFile: string;
  /** 设备令牌文件 */
  deviceTokensFile: string;
  /** 会话文件 */
  sessionFile: string;
  /** 用户文件 */
  userFile: string;
  /** 任务归属文件 */
  ownershipFile: string;
  /** 审计日志文件 */
  auditFile: string;
  /** 桥接数据目录 */
  bridgeDataDir: string;
}

/** 备份创建选项 */
export interface CreateBackupOptions {
  /** 归档输出路径 */
  archivePath: string;
  /** 路径映射 */
  paths: BackupPaths;
  /** 是否包含插件秘密 */
  includeSecrets?: boolean;
  /** 是否包含认证状态 */
  includeAuth?: boolean;
  /** 是否包含审计日志 */
  includeAudit?: boolean;
  /** 是否包含桥接凭据 */
  includeBridge?: boolean;
  /** 时间源 */
  now?: () => number;
}

/** 备份创建结果 */
export interface CreateBackupResult {
  /** 归档路径 */
  archivePath: string;
  /** 归档字节数 */
  archiveBytes: number;
  /** 清单 */
  manifest: BackupManifest;
}

/** 备份恢复选项 */
export interface RestoreBackupOptions {
  /** 归档路径 */
  archivePath: string;
  /** 目标路径映射 */
  paths: BackupPaths;
  /** 是否实际写入 */
  apply?: boolean;
  /** 时间源 */
  now?: () => number;
}

/** 备份恢复计划 */
export interface RestorePlanEntry {
  /** 归档内路径 */
  source: string;
  /** 目标绝对路径 */
  target: string;
}

/** 备份恢复结果 */
export interface RestoreBackupResult {
  /** 是否实际写入 */
  applied: boolean;
  /** 清单 */
  manifest: BackupManifest;
  /** 恢复计划 */
  plan: RestorePlanEntry[];
  /** 是否需要重启 */
  restartRequired: boolean;
}
