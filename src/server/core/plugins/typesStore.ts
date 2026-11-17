import type { DownloadPluginConfig, DownloadPluginLogEntry } from '../../../main/utils/downloadPlugins/types';
import type { TrustedPluginKey } from '../../../main/utils/downloadPlugins/external/trustKeys';
import type {
  HeadlessPluginManifest,
  PluginInstallRecord,
} from './typesManifest';

/** 持久化插件条目 */
export interface StoredPluginEntry {
  /** 插件清单 */
  manifest: HeadlessPluginManifest;
  /** 安装记录 */
  record: PluginInstallRecord;
  /** 是否启用 */
  enabled: boolean;
  /** 当前配置 */
  config: DownloadPluginConfig;
  /** 键值存储 */
  storage: Record<string, string>;
  /** 最近日志 */
  logs: DownloadPluginLogEntry[];
}

/** 持久化状态 */
export interface PluginState {
  /** 状态版本 */
  version: 1;
  /** 插件条目集合 */
  plugins: Record<string, StoredPluginEntry>;
}

/** 插件状态存储 */
export interface PluginStore {
  /** 读取状态 */
  load(): PluginState;
  /** 写入状态 */
  save(state: PluginState): void;
}

/** 插件路径集合 */
export interface PluginPaths {
  /** 插件根目录 */
  baseDir: string;
  /** 安装包根目录 */
  packageRoot: string;
  /** 暂存根目录 */
  stagingRoot: string;
  /** 插件数据根目录 */
  dataRoot: string;
  /** 状态文件 */
  stateFile: string;
}

/** 插件摘要 */
export interface PluginDescriptor {
  /** 插件清单 */
  manifest: HeadlessPluginManifest;
  /** 是否启用 */
  enabled: boolean;
  /** 当前配置 */
  config: DownloadPluginConfig;
  /** 最近日志 */
  logs: DownloadPluginLogEntry[];
  /** 安装记录 */
  record: PluginInstallRecord;
}

/** 信任根状态 */
export interface TrustRootStatus {
  /** 解析状态 */
  status: 'ok' | 'missing' | 'invalid';
  /** 来源 */
  source: 'builtin' | 'injected';
  /** 密钥标识 */
  keyIds: string[];
  /** 失败原因 */
  error?: string;
}

/** 信任根解析结果 */
export interface TrustRootResolution extends TrustRootStatus {
  /** 可信公钥 */
  keys: TrustedPluginKey[];
}

/** 签名策略 */
export interface PluginSignaturePolicy {
  /** 是否允许未签名插件 */
  allowUnsigned: boolean;
  /** 开关来源 */
  source: 'option' | 'environment' | 'default';
}

/** 诊断条目 */
export interface PluginDiagnosticsItem {
  /** 插件标识 */
  id: string;
  /** 插件名称 */
  name: string;
  /** 插件版本 */
  version: string;
  /** 是否启用 */
  enabled: boolean;
  /** 来源类型 */
  sourceType: PluginInstallRecord['sourceType'];
  /** 原始来源路径 */
  sourcePath: string;
  /** 安装目录 */
  packageDir: string;
  /** 包摘要 */
  digest: string;
  /** 完整性状态 */
  integrity: 'ok' | 'mismatch' | 'missing' | 'error';
  /** 实际摘要 */
  actualDigest?: string;
  /** 签名状态 */
  signature: PluginInstallRecord['signatureStatus'];
  /** 签名密钥标识 */
  signatureKeyId?: string;
  /** 安装时间 */
  installedAt: number;
  /** 更新时间 */
  updatedAt: number;
  /** 清单错误 */
  manifestErrors: string[];
  /** 加载错误 */
  loadError?: string;
  /** 命令列表 */
  commands: string[];
  /** 网络作用域 */
  hostPermissions: string[];
  /** 网络作用域风险 */
  hostPermissionRisk: 'low' | 'medium' | 'high';
  /** 最近日志 */
  recentLogs: DownloadPluginLogEntry[];
}

/** 诊断快照 */
export interface PluginDiagnostics {
  /** 生成时间 */
  generatedAt: number;
  /** 安装包根目录 */
  packagesRoot: string;
  /** 信任根状态 */
  trustRoot: TrustRootStatus;
  /** 签名策略 */
  signaturePolicy: PluginSignaturePolicy;
  /** 统计信息 */
  totals: {
    /** 已安装数量 */
    installed: number;
    /** 已启用数量 */
    enabled: number;
    /** 加载错误数量 */
    loadErrors: number;
  };
  /** 诊断条目 */
  plugins: PluginDiagnosticsItem[];
}
