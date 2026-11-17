/**
 * aria2 任务错误诊断的文案与匹配规则
 */
import type { Aria2TaskErrorCategory } from './types';

/** 分类默认文案 */
export interface ErrorTemplate {
  /** 简短标题 */
  title: string;
  /** 原因说明 */
  reason: string;
  /** 修复建议 */
  suggestion: string;
  /** 默认是否可重试 */
  retryable: boolean;
}

/** 各分类默认文案与重试策略 */
export const CATEGORY_TEMPLATES: Record<Aria2TaskErrorCategory, ErrorTemplate> = {
  network: {
    title: '网络连接异常',
    reason: '无法与下载服务器建立或保持连接，可能是网络、代理或防火墙问题。',
    suggestion: '请检查网络连接、代理和防火墙设置，确认链接可正常访问后重试。',
    retryable: true,
  },
  timeout: {
    title: '下载超时',
    reason: '连接或传输在限定时间内没有收到响应。',
    suggestion: '可稍后重试；若持续超时，请检查网络质量或适当增大连接超时。',
    retryable: true,
  },
  http: {
    title: '服务器响应异常',
    reason: '下载服务器返回了异常状态或重定向次数过多。',
    suggestion: '请稍后重试；若持续失败，请确认链接有效或更换下载源。',
    retryable: true,
  },
  auth: {
    title: '需要授权或授权已失效',
    reason: '服务器拒绝了当前访问凭据，可能需要登录，或链接签名、令牌已过期。',
    suggestion: '请重新获取有效的下载链接或访问令牌后再试；签名失效时重复重试无效。',
    retryable: false,
  },
  'not-found': {
    title: '资源不存在',
    reason: '服务器返回 404/410 或链接已失效，文件可能已被移除。',
    suggestion: '请核对链接或重新获取有效下载地址，重试不会恢复已失效的资源。',
    retryable: false,
  },
  disk: {
    title: '磁盘空间不足',
    reason: '目标磁盘没有足够空间，或写入文件时被系统拒绝。',
    suggestion: '请清理磁盘空间或更换保存目录后重试。',
    retryable: false,
  },
  resource: {
    title: '资源或文件异常',
    reason: '下载源、种子元数据或本地文件状态不满足下载条件。',
    suggestion: '请检查文件是否被占用、种子是否完整，或更换下载源后重试。',
    retryable: false,
  },
  cancelled: {
    title: '任务已取消',
    reason: '任务被用户或程序中止，下载尚未完成。',
    suggestion: '如需继续，请在任务上手动重试。',
    retryable: false,
  },
  unknown: {
    title: '下载失败',
    reason: '未能识别的下载错误。',
    suggestion: '请查看技术详情并重试；若持续失败，请重新添加任务。',
    retryable: true,
  },
};

/** aria2 退出码对应的分类 */
export const ARIA2_CODE_CATEGORY: Record<number, Aria2TaskErrorCategory> = {
  2: 'timeout',
  3: 'not-found',
  4: 'not-found',
  5: 'timeout',
  6: 'network',
  7: 'cancelled',
  8: 'resource',
  9: 'disk',
  10: 'resource',
  11: 'resource',
  12: 'resource',
  13: 'resource',
  14: 'resource',
  15: 'resource',
  16: 'resource',
  17: 'disk',
  18: 'disk',
  19: 'network',
  20: 'resource',
  21: 'network',
  22: 'http',
  23: 'http',
  24: 'auth',
  25: 'resource',
  26: 'resource',
  27: 'resource',
  28: 'resource',
  29: 'http',
  30: 'resource',
  32: 'resource',
};

/** aria2 退出码的重试策略覆盖 */
export const ARIA2_CODE_RETRYABLE: Record<number, boolean> = {
  7: true,
  23: false,
  29: false,
};

/** HTTP 状态码分类结果 */
export interface HttpStatusClassification {
  /** 错误分类 */
  category: Aria2TaskErrorCategory;
  /** 是否可重试 */
  retryable: boolean;
}

/** 常见错误文案规则 */
export interface MessageRule {
  /** 错误分类 */
  category: Aria2TaskErrorCategory;
  /** 匹配规则 */
  pattern: RegExp;
}

/** 磁盘空间不足文案 */
export const DISK_PATTERN =
  /(?:no\s+space|disk\s+(?:is\s+)?full|not\s+enough\s+(?:disk|space)|insufficient\s+(?:disk|space)|quota\s+exceeded|enospc|磁盘空间不足|空间不足)/i;

/** 用于提取 HTTP 状态码的模式 */
export const HTTP_STATUS_PATTERNS: RegExp[] = [
  /\bstatus\s*[=:]\s*(\d{3})\b/i,
  /\bstatus\s+code\s*[=:]?\s*(\d{3})\b/i,
  /\bhttp(?:\/[\d.]+)?\s+(?:status\s*(?:code)?\s*[=:]?\s*)?(\d{3})\b/i,
  /\bresponse\s+code\s*[=:]?\s*(\d{3})\b/i,
];

/** 按优先级排列的错误文案规则 */
export const MESSAGE_RULES: MessageRule[] = [
  {
    category: 'cancelled',
    pattern:
      /(?:cancel(?:l)?ed?|aborted|stopped by user|unfinished downloads?|user (?:paused|stopped)|任务已取消|已取消|已中止)/i,
  },
  {
    category: 'auth',
    pattern:
      /(?:unauthori[sz]ed|forbidden|access denied|authori[sz]ation (?:failed|required)|invalid (?:token|credential|signature)|expired (?:token|signature)|signature (?:invalid|mismatch|expired|verification failed|does not match)|token (?:expired|invalid)|签名(?:无效|失效|过期)|令牌(?:无效|失效|过期))/i,
  },
  {
    category: 'not-found',
    pattern:
      /(?:not\s+found|no\s+such\s+file|does\s+not\s+exist|has\s+been\s+removed|\b404\b|\b410\b|资源不存在|文件不存在|链接已失效)/i,
  },
  {
    category: 'disk',
    pattern: DISK_PATTERN,
  },
  {
    category: 'timeout',
    pattern: /(?:time\s*d?\s*out|timed\s+out|timeout|超时)/i,
  },
  {
    category: 'network',
    pattern:
      /(?:network|connection\s+(?:refused|reset|closed|aborted|timed\s+out)|could\s+not\s+connect|unable\s+to\s+connect|connect(?:ion)?\s+failed|name\s+resolution|dns|getaddrinfo|econn(?:reset|refused|aborted|timedout)|etimedout|ehostunreach|enetunreach|socket|tls|ssl|certificate|proxy|unreachable|host\s+is\s+down|网络|连接失败|无法连接|域名解析)/i,
  },
  {
    category: 'http',
    pattern:
      /(?:response\s+status|http\s+(?:error|status|response)|too\s+many\s+redirects|range\s+request|redirect|服务器返回|重定向)/i,
  },
  {
    category: 'resource',
    pattern:
      /(?:resume|checksum|corrupt|magnet|torrent|metalink|bencode|duplicate\s+file|piece\s+length|file\s+(?:already\s+exists|rename|open|create)|i\/o\s+error|directory|bad\s+option|invalid\s+option|资源|种子|校验)/i,
  },
];

/** 证书类网络错误：重试不会自愈 */
export const CERTIFICATE_PATTERN =
  /(?:certificate|tls|ssl|self[- ]signed|unable\s+to\s+verify|证书)/i;

/** 证书类错误的修复建议 */
export const CERTIFICATE_SUGGESTION =
  '请检查证书有效性、系统时间或代理设置；证书问题修复前重试无效。';
