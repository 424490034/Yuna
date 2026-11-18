import type { DownloadPluginManifest } from '../../../main/utils/downloadPlugins/types';

/** 命令参数与结果约束类型 */
export type PluginJsonSchemaType =
  | 'object'
  | 'array'
  | 'string'
  | 'number'
  | 'integer'
  | 'boolean';

/** 命令参数与结果约束 */
export interface PluginJsonSchema {
  /** 约束类型 */
  type: PluginJsonSchemaType;
  /** 对象属性约束 */
  properties?: Record<string, PluginJsonSchema>;
  /** 对象必填字段 */
  required?: string[];
  /** 是否允许额外字段 */
  additionalProperties?: boolean;
  /** 数组元素约束 */
  items?: PluginJsonSchema;
  /** 数组最小长度 */
  minItems?: number;
  /** 数组最大长度 */
  maxItems?: number;
  /** 字符串最小长度 */
  minLength?: number;
  /** 字符串最大长度 */
  maxLength?: number;
  /** 数值最小值 */
  minimum?: number;
  /** 数值最大值 */
  maximum?: number;
  /** 枚举值 */
  enum?: Array<string | number | boolean>;
}

/** 外部插件命令 */
export interface HeadlessPluginCommand {
  /** 命令标识 */
  id: string;
  /** 命令标题 */
  title: string;
  /** 命令说明 */
  description?: string;
  /** 是否允许路由直接调用 */
  public: boolean;
  /** 参数约束 */
  params?: PluginJsonSchema;
  /** 结果约束 */
  result?: PluginJsonSchema;
}

/** Headless 外部插件清单 */
export interface HeadlessPluginManifest
  extends Omit<DownloadPluginManifest, 'commands'> {
  /** 扩展命令列表 */
  commands?: HeadlessPluginCommand[];
}

/** 插件来源类型 */
export type PluginSourceType = 'directory' | 'zip' | 'yunaext';

/** 包签名状态 */
export type PluginSignatureStatus =
  | 'verified'
  | 'missing'
  | 'invalid'
  | 'untrusted'
  | 'revoked'
  | 'expired'
  | 'error';

/** 包完整性状态 */
export type PluginIntegrityStatus = 'ok' | 'mismatch' | 'missing' | 'error';

/** 签名策略来源 */
export type PluginUnsignedPolicySource = 'option' | 'environment' | 'default';

/** 解包后的插件包 */
export interface HeadlessPluginPackage {
  /** 插件清单 */
  manifest: HeadlessPluginManifest;
  /** 来源类型 */
  sourceType: PluginSourceType;
  /** 原始来源路径 */
  sourcePath: string;
  /** 暂存目录 */
  stagingDir: string;
  /** 包摘要 */
  digest: string;
  /** 签名状态 */
  signatureStatus: PluginSignatureStatus;
  /** 签名密钥标识 */
  signatureKeyId?: string;
  /** 文件数量 */
  fileCount: number;
  /** 总字节数 */
  totalBytes: number;
}

/** 插件安装归属 */
export interface PluginInstallOwner {
  /** 归属身份标识 */
  id: string;
  /** 归属租户标识 */
  tenantId: string;
}

/** 插件安装记录 */
export interface PluginInstallRecord {
  /** 插件标识 */
  id: string;
  /** 插件版本 */
  version: string;
  /** 来源类型 */
  sourceType: PluginSourceType;
  /** 原始来源路径 */
  sourcePath: string;
  /** 安装目录 */
  packageDir: string;
  /** 包摘要 */
  digest: string;
  /** 签名状态 */
  signatureStatus: PluginSignatureStatus;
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
  grants: Record<string, 'granted' | 'denied'>;
  /** 最近一次加载错误 */
  lastError?: string;
}

/** 插件安装选项 */
export interface PluginInstallOptions {
  /** 是否要求权限确认 */
  requireConsent?: boolean;
  /** 调用方是否已确认 */
  confirm?: boolean;
  /** 可选权限授予补丁 */
  grants?: Record<string, 'granted' | 'denied'>;
  /** 安装归属，缺省归内置操作员 */
  owner?: PluginInstallOwner;
  /** 来源展示标签，仅内部下载来源使用 */
  sourceLabel?: string;
  /** 期望安装的插件身份，用于注册表来源校验 */
  expectedIdentity?: {
    /** 期望插件标识 */
    id: string;
    /** 期望版本，缺省表示不限制 */
    version?: string;
  };
}

/** 插件安装结果 */
export interface PluginInstallResult {
  /** 插件摘要 */
  plugin: import('./typesStore').PluginDescriptor;
  /** 安装记录 */
  record: PluginInstallRecord;
}
