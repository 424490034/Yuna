/** 支持下载的协议白名单 */
export type SourceProtocol = 'http' | 'https' | 'ftp' | 'magnet';

/** 下载源诊断原因 */
export type SourceReason =
  | 'missingScheme'
  | 'invalidHost'
  | 'invalidPort'
  | 'controlCharacter'
  | 'invalidUnicode'
  | 'ambiguousBackslash'
  | 'invalidPercentEncoding'
  | 'credentialsInUrl'
  | 'unsupportedProtocol'
  | 'urlTooLong'
  | 'tooManySources'
  | 'ambiguousStructure'
  | 'unescapedCharacter'
  | 'invalidMagnet'
  | 'unsupportedInput';

/** 修正动作 */
export type SourceCorrectionAction =
  | 'useCanonicalUrl'
  | 'usePathSeparators'
  | 'encodeLiteralCharacters';

/** 单个链接允许的最大字节数 */
export const MAX_DOWNLOAD_URL_BYTES = 16 * 1024;

/** 单次输入允许的最大行数 */
export const MAX_DOWNLOAD_INPUT_LINES = 1000;

/** 单次输入允许的最大字节数 */
export const MAX_DOWNLOAD_INPUT_BYTES = 1024 * 1024;

/** 诊断定位区间 */
export interface SourceDiagnostic {
  /** 原因 */
  reason: SourceReason;
  /** 起止下标 */
  start: number;
  /** 结束下标 */
  end: number;
}

/** 可修正建议 */
export interface SourceCorrection {
  /** 修正动作 */
  action: SourceCorrectionAction;
  /** 修正后的链接 */
  url: string;
}

/** 已接受的下载源 */
export interface AcceptedDownloadSource {
  /** 状态 */
  status: 'accepted';
  /** 协议 */
  protocol: SourceProtocol;
  /** 原始展示地址 */
  sourceUrl: string;
  /** 实际请求地址 */
  requestUrl: string;
  /** 主机名 */
  host: string;
}

/** 需要用户确认修正的下载源 */
export interface NeedsCorrectionDownloadSource {
  /** 状态 */
  status: 'needsCorrection';
  /** 诊断信息 */
  diagnostic: SourceDiagnostic;
  /** 可修正建议 */
  corrections: SourceCorrection[];
}

/** 被拒绝的下载源 */
export interface RejectedDownloadSource {
  /** 状态 */
  status: 'rejected';
  /** 诊断信息 */
  diagnostic: SourceDiagnostic;
}

/** 下载源分析结果 */
export type DownloadSourceAnalysis =
  | AcceptedDownloadSource
  | NeedsCorrectionDownloadSource
  | RejectedDownloadSource;
