import type {
  DownloadPluginDescriptor,
  DownloadPluginHookName,
  DownloadPluginLogEntry,
  DownloadPluginManifest,
  PluginConsentPreview,
  PluginConsentSnapshot,
  PluginGrantsMap,
} from '../types';
import type { HostPermissionRisk } from './hostPermissions';
import type { PackageIntegrityStatus } from './packageIntegrity';
import type { PackageSignatureStatus } from './signature';
import type { PluginTrustRootStatus } from './trustRoot';

/** 外部插件安装来源 */
export type DownloadPluginSourceType =
  | 'builtin'
  | 'directory'
  | 'zip'
  | 'yunaext';

/** 插件安装归属 */
export interface DownloadPluginOwner {
  /** 归属身份标识 */
  id: string;
  /** 归属租户标识 */
  tenantId: string;
}

/** 外部插件安装记录 */
export interface DownloadPluginInstallRecord {
  /** 插件标识 */
  id: string;
  /** 插件版本 */
  version: string;
  /** 来源类型 */
  sourceType: 'directory' | 'zip' | 'yunaext';
  /** 原始来源路径 */
  sourcePath: string;
  /** 安装目录 */
  packageDir: string;
  /** 包摘要 */
  digest: string;
  /** 签名校验状态 */
  signatureStatus?: PackageSignatureStatus;
  /** 签名密钥标识 */
  signatureKeyId?: string;
  /** 归属身份标识 */
  ownerId?: string;
  /** 归属租户标识 */
  tenantId?: string;
  /** 安装时间 */
  installedAt: number;
  /** 更新时间 */
  updatedAt: number;
  /** 可选权限授予记录 */
  grants?: PluginGrantsMap;
  /** 上次确认的信任面快照 */
  consentSnapshot?: PluginConsentSnapshot;
  /** 最近一次加载错误 */
  lastError?: string;
}

/** 外部插件持久化状态 */
export interface DownloadPluginInstalledState {
  /** 状态版本 */
  version: 1;
  /** 安装记录集合 */
  plugins: Record<string, DownloadPluginInstallRecord>;
}

/** 已解包的插件包 */
export interface DownloadPluginPackage {
  /** 插件清单 */
  manifest: DownloadPluginManifest;
  /** 来源类型 */
  sourceType: 'directory' | 'zip' | 'yunaext';
  /** 原始来源路径 */
  sourcePath: string;
  /** 暂存目录 */
  stagingDir: string;
  /** 包摘要 */
  digest: string;
  /** 签名校验状态 */
  signatureStatus: PackageSignatureStatus;
  /** 签名密钥标识 */
  signatureKeyId?: string;
  /** 文件数量 */
  fileCount: number;
  /** 文件总字节数 */
  totalBytes: number;
}

/** 插件贡献规则摘要 */
export interface DownloadPluginRuleContribution {
  /** 规则标识 */
  id: string;
  /** 规则类型 */
  type: string;
  /** 规则摘要 */
  summary: string;
}

/** 插件钩子贡献 */
export interface DownloadPluginHookContribution {
  /** 钩子名称 */
  hook: DownloadPluginHookName;
  /** 规则列表 */
  rules: DownloadPluginRuleContribution[];
}

/** 插件诊断条目 */
export interface DownloadPluginDiagnosticsItem {
  /** 插件标识 */
  id: string;
  /** 插件名称 */
  name: string;
  /** 插件版本 */
  version: string;
  /** 是否内置 */
  builtin: boolean;
  /** 是否启用 */
  enabled: boolean;
  /** 来源类型 */
  sourceType: DownloadPluginSourceType;
  /** 原始来源路径 */
  sourcePath?: string;
  /** 包摘要 */
  digest?: string;
  /** 包内容完整性状态 */
  integrity?: PackageIntegrityStatus;
  /** 复核得到的实际摘要 */
  actualDigest?: string;
  /** 签名校验状态 */
  signature?: PackageSignatureStatus;
  /** 签名密钥标识 */
  signatureKeyId?: string;
  /** 安装时间 */
  installedAt?: number;
  /** 更新时间 */
  updatedAt?: number;
  /** 清单校验错误 */
  manifestErrors: string[];
  /** 加载错误 */
  loadError?: string;
  /** 钩子贡献 */
  contributions: DownloadPluginHookContribution[];
  /** 规则数量 */
  ruleCount: number;
  /** 网络作用域 */
  hostPermissions?: string[];
  /** 网络作用域风险等级 */
  hostPermissionRisk?: HostPermissionRisk;
  /** 最近日志 */
  recentLogs: DownloadPluginLogEntry[];
}

/** 调用关系节点 */
export interface DownloadPluginGraphNode {
  /** 节点标识 */
  id: string;
  /** 节点标签 */
  label: string;
  /** 节点类型 */
  kind: 'hook' | 'plugin' | 'rule';
}

/** 调用关系边 */
export interface DownloadPluginGraphEdge {
  /** 起点 */
  from: string;
  /** 终点 */
  to: string;
  /** 关系说明 */
  label: string;
}

/** 未签名兼容开关来源 */
export type DownloadPluginUnsignedPolicySource =
  | 'option'
  | 'environment'
  | 'default';

/** 插件签名策略 */
export interface DownloadPluginSignaturePolicy {
  /** 是否显式允许未签名插件 */
  allowUnsigned: boolean;
  /** 开关来源 */
  source: DownloadPluginUnsignedPolicySource;
}

/** 插件诊断快照 */
export interface DownloadPluginDiagnostics {
  /** 生成时间 */
  generatedAt: number;
  /** 插件包根目录 */
  packagesRoot: string;
  /** 信任根状态 */
  trustRoot: PluginTrustRootStatus;
  /** 签名策略 */
  signaturePolicy: DownloadPluginSignaturePolicy;
  /** 统计信息 */
  totals: {
    /** 已注册数量 */
    installed: number;
    /** 已启用数量 */
    enabled: number;
    /** 加载错误数量 */
    loadErrors: number;
  };
  /** 插件诊断条目 */
  plugins: DownloadPluginDiagnosticsItem[];
  /** 调用关系节点 */
  nodes: DownloadPluginGraphNode[];
  /** 调用关系边 */
  edges: DownloadPluginGraphEdge[];
}

/** 外部插件同步结果 */
export interface DownloadPluginSyncResult {
  /** 成功加载数量 */
  loaded: string[];
  /** 加载失败插件与原因 */
  failed: Array<{ id: string; error: string }>;
}

/** 外部插件安装选项 */
export interface DownloadPluginInstallOptions {
  /** 是否强制二次确认 */
  requireConsent?: boolean;
  /** 用户是否已确认权限差异 */
  confirm?: boolean;
  /** 用户授予的可选权限 */
  grants?: PluginGrantsMap;
  /** 安装归属，缺省归内置操作员 */
  owner?: DownloadPluginOwner;
}

/** 外部插件安装结果 */
export interface DownloadPluginInstallResult {
  /** 插件描述 */
  plugin: DownloadPluginDescriptor;
  /** 安装记录 */
  record: DownloadPluginInstallRecord;
}

/** 外部插件安装决策结果 */
export type DownloadPluginInstallOutcome =
  | { status: 'consent-required'; preview: PluginConsentPreview }
  | ({ status: 'installed' } & DownloadPluginInstallResult);
