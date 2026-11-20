/** NAT 首选映射协议 */
export type NatPreferredProtocol = 'auto' | 'upnp' | 'natpmp' | 'pcp';

/** NAT 类型分类（单次 STUN 探测无法完全区分锥形与对称型，未知时保持 unknown） */
export type NatType =
  | 'unknown'
  | 'open'
  | 'full-cone'
  | 'restricted-cone'
  | 'port-restricted-cone'
  | 'symmetric';

/** NAT 诊断健康度 */
export type NatHealthScore = 'good' | 'fair' | 'poor';

/** 端口可达性 */
export type PortReachability = 'unknown' | 'reachable' | 'unreachable';

/** 诊断状态机阶段 */
export type NatDiagnosticPhase =
  | 'idle'
  | 'scheduled'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'disabled';

/** GeoIP 数据来源 */
export type GeoIpSource =
  | 'ip-location-db'
  | 'dbip-lite'
  | 'dbip-mmdb'
  | 'custom';

/** GeoIP 数据格式 */
export type GeoIpSourceFormat = 'csv' | 'mmdb';

/** NAT 设置域 */
export interface NatSettings {
  /** 是否启用端口映射 */
  enabled: boolean;
  /** 首选协议 */
  preferredProtocol: NatPreferredProtocol;
  /** 映射 TTL（秒） */
  mappingTtl: number;
  /** 手动网关地址，空字符串表示自动发现 */
  gateway: string;
  /** 网络变化时自动重映射 */
  remapOnNetworkChange: boolean;
  /** STUN 服务列表 */
  stunServers: string[];
  /** 是否启用 NAT 类型检测 */
  natTypeDetectionEnabled: boolean;
  /** 是否启用端口可达检查 */
  portReachabilityCheckEnabled: boolean;
  /** 端口检查端点列表 */
  portCheckerEndpoints: string[];
  /** 是否启用自动诊断 */
  autoDiagnostic: boolean;
  /** 自动诊断间隔（秒） */
  diagnosticIntervalSec: number;
}

/** GeoIP 设置域 */
export interface GeoIpSettings {
  /** 是否启用本地 GeoIP 查询 */
  enabled: boolean;
  /** 数据来源 */
  source: GeoIpSource;
  /** 自定义下载地址 */
  customUrl: string;
  /** 是否自动更新 */
  autoUpdate: boolean;
  /** 自动更新间隔（天） */
  autoUpdateIntervalDays: number;
  /** 最近更新时间戳 */
  lastUpdatedAt: number;
  /** 数据库版本标识 */
  databaseVersion: string;
  /** 本地库未命中时是否允许外发公网 API */
  allowRemoteLookup: boolean;
}

/** 设置域版本信息 */
export interface Aria2SettingsMeta {
  /** 设置结构版本 */
  version: number;
}

/** 完整设置域快照 */
export interface Aria2SettingsDomains {
  /** 设置版本 */
  version: number;
  /** NAT 设置 */
  nat: NatSettings;
  /** GeoIP 设置 */
  geoip: GeoIpSettings;
}

/** NAT 能力标记 */
export interface NatCapabilities {
  /** 是否支持 UPnP */
  upnp: boolean;
  /** 是否支持 NAT-PMP */
  natpmp: boolean;
  /** 是否支持 PCP */
  pcp: boolean;
  /** 是否支持 STUN 探测 */
  stun: boolean;
  /** 是否支持端口可达检查 */
  portReachability: boolean;
  /** 是否支持手动网关 */
  gatewayOverride: boolean;
  /** 是否支持映射 TTL */
  mappingTtl: boolean;
  /** TTL 允许范围 */
  mappingTtlRange: { min: number; max: number };
}

/** 端口可达检查结果 */
export interface NatPortCheckResult {
  /** 检查端点 */
  endpoint: string;
  /** 是否可达 */
  reachability: PortReachability;
  /** 耗时（毫秒） */
  elapsedMs: number;
  /** 失败原因 */
  error: string;
}

/** 单次 NAT 诊断结果 */
export interface NatDiagnosticResult {
  /** 运行时间戳 */
  runAt: number;
  /** 诊断耗时（毫秒） */
  elapsedMs: number;
  /** NAT 类型 */
  natType: NatType;
  /** 外网地址 */
  externalIp: string;
  /** 外网端口 */
  externalPort: number;
  /** 网关地址 */
  gateway: string;
  /** 端口映射协议能力 */
  protocolAvailability: {
    /** UPnP */
    upnp: boolean;
    /** NAT-PMP */
    natpmp: boolean;
    /** PCP */
    pcp: boolean;
  };
  /** 端口可达性 */
  portReachability: {
    /** BT 监听端口 */
    btListenPort: PortReachability;
    /** DHT 监听端口 */
    dhtListenPort: PortReachability;
  };
  /** 端口检查明细 */
  portChecks: NatPortCheckResult[];
  /** STUN 探测样本数 */
  stunSampleCount: number;
  /** 健康度 */
  healthScore: NatHealthScore;
  /** 建议 */
  recommendations: string[];
  /** 失败原因 */
  errors: string[];
}

/** NAT 诊断快照 */
export interface NatDiagnosticsSnapshot {
  /** 当前阶段 */
  phase: NatDiagnosticPhase;
  /** 是否启用自动诊断 */
  autoDiagnostic: boolean;
  /** 自动诊断间隔（毫秒） */
  intervalMs: number;
  /** 最近运行时间 */
  lastRunAt: number;
  /** 下次计划运行时间 */
  nextRunAt: number;
  /** 最近一次诊断 */
  lastDiagnostic: NatDiagnosticResult | null;
  /** 最近错误 */
  lastError: string;
  /** 历史诊断（最多 20 条） */
  history: NatDiagnosticResult[];
  /** 能力标记 */
  capabilities: NatCapabilities;
}

/** NAT 诊断导出包 */
export interface NatDiagnosticsBundle {
  /** 文件名 */
  filename: string;
  /** JSON 内容 */
  content: string;
}

/** GeoIP 状态 */
export interface GeoIpStatus {
  /** 是否启用 */
  enabled: boolean;
  /** 是否已安装数据库 */
  hasDatabase: boolean;
  /** 是否已加载到内存 */
  loaded: boolean;
  /** 最近更新时间 */
  lastUpdatedAt: number;
  /** 数据库版本 */
  databaseVersion: string;
  /** 数据库大小（字节） */
  sizeBytes: number;
  /** 条目数量 */
  entryCount: number;
  /** 是否正在下载 */
  isDownloading: boolean;
  /** 是否回退到旧库 */
  fallbackActive: boolean;
  /** 最近错误 */
  lastError: string;
  /** 数据格式 */
  databaseFormat?: GeoIpSourceFormat;
  /** 数据库类型 */
  databaseType?: string;
  /** 数据来源 */
  source: GeoIpSource;
  /** 是否允许外发公网 API */
  allowRemoteLookup: boolean;
}

/** 本地 GeoIP 查询结果 */
export interface GeoIpLookupResult {
  /** IP 地址 */
  ip: string;
  /** 国家代码 */
  countryCode: string;
  /** 数据来源：local=本地库；remote=公网 API；none=未命中 */
  origin: 'local' | 'remote' | 'none';
}
