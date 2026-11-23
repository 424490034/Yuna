/** 代理协议 */
export type ProxyProtocol = 'http' | 'https' | 'socks5';

/** 代理作用域 */
export interface ProxyScopes {
  /** 下载引擎 */
  download: boolean;
  /** 应用更新 */
  updateApp: boolean;
  /** Tracker 更新 */
  updateTrackers: boolean;
  /** 插件网络 */
  plugins: boolean;
}

/** 代理设置 */
export interface ProxySettings {
  /** 是否启用 */
  enabled: boolean;
  /** 协议 */
  protocol: ProxyProtocol;
  /** 主机 */
  host: string;
  /** 端口 */
  port: number;
  /** 用户名 */
  user: string;
  /** 密码 */
  password: string;
  /** 绕过列表 */
  bypass: string[];
  /** 作用域 */
  scopes: ProxyScopes;
}

/** 代理能力 */
export interface ProxyCapabilities {
  /** 下载引擎是否可接入 */
  download: boolean;
  /** 应用更新是否可接入 */
  updateApp: boolean;
  /** Tracker 更新是否可接入 */
  updateTrackers: boolean;
  /** 插件网络是否可接入 */
  plugins: boolean;
  /** 插件不可用原因 */
  pluginsReason: string;
  /** 是否支持直接消费 PAC */
  pac: boolean;
  /** PAC 能力边界说明 */
  pacReason: string;
  /** 是否支持 SOCKS5 下载代理 */
  socks5: boolean;
  /** SOCKS5 能力边界说明 */
  socks5Reason: string;
}

/** 已应用代理快照 */
export interface AppliedProxySnapshot {
  /** 下载代理（null 表示未知，空字符串表示直连） */
  downloadProxy: string | null;
  /** 下载绕过列表 */
  downloadNoProxy: string;
  /** 应用更新代理 */
  updateAppProxy: string | null;
  /** Tracker 更新代理 */
  updateTrackersProxy: string | null;
  /** 应用时间戳 */
  appliedAt: number;
  /** 代次 */
  generation: number;
}

/** 下载代理应用结果 */
export type DownloadProxyApplyResult =
  | {
      /** 结果 */
      downloadProxy: 'applied';
      /** 已应用代理（null 表示直连） */
      appliedProxy: { allProxy: string; noProxy: string } | null;
    }
  | {
      /** 结果 */
      downloadProxy: 'unchanged';
    }
  | {
      /** 结果 */
      downloadProxy: 'unavailable';
    };

/** 代理校验错误码 */
export type ProxyValidationCode =
  | 'PROXY_DISABLED'
  | 'INVALID_PROTOCOL'
  | 'INVALID_HOST'
  | 'INVALID_PORT'
  | 'INVALID_CREDENTIALS'
  | 'INVALID_BYPASS'
  | 'NO_SCOPES'
  | 'PROXY_UNAVAILABLE';

/** 代理校验结果 */
export interface ProxyValidationResult {
  /** 是否通过 */
  ok: boolean;
  /** 可读原因 */
  reason: string;
  /** 错误码 */
  code?: ProxyValidationCode;
}

/** 系统代理结果 */
export interface SystemProxyResult {
  /** 协议 */
  protocol: ProxyProtocol;
  /** 主机 */
  host: string;
  /** 端口 */
  port: number;
  /** 用户名 */
  user?: string;
  /** 密码 */
  password?: string;
  /** 绕过列表 */
  bypass?: string[];
}

/** 系统代理来源 */
export type SystemProxySource = 'system' | 'environment' | 'none';

/** 系统代理解析结果 */
export interface SystemProxyResolution {
  /** 代理结果，null 表示回退直连 */
  result: SystemProxyResult | null;
  /** 来源 */
  source: SystemProxySource;
  /** 不可用或降级原因 */
  reason: string;
}

/** 代理失败报告 */
export interface ProxyFailureReport {
  /** 脱敏失败原因 */
  reason: string;
  /** 恢复建议 */
  hint: string;
  /** 是否可恢复 */
  recoverable: boolean;
  /** 发生时间 */
  at: number;
}

/** 代理应用请求 */
export interface ProxyApplyOutcome {
  /** 是否成功 */
  ok: boolean;
  /** 可读原因 */
  reason: string;
  /** 已应用快照 */
  snapshot: AppliedProxySnapshot | null;
}
