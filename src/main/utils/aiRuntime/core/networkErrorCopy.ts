/**
 * networkErrorCopy — 网络类传输失败的类别判定与用户文案纯核心
 * 1. 从错误码 / 文案 / cause 链判定网络失败类别：DNS 解析失败、连接拒绝、网络不可达（离线）、超时
 * 2. 文案构造收口单一出口（供错误分类与日志共用）；不可判定返回 undefined，由调用方回落通用文案
 * 3. 纯函数无副作用；cause 链走查有界（深度 / 分支 / 链节上限）且循环引用安全
 */

/** 网络失败类别（可判定的四类） */
export type NetworkFailureKind = 'dns' | 'refused' | 'offline' | 'timeout';

/** 网络失败判定结果（类别 + 结构化错误码；文案命中时缺省 code） */
export interface NetworkFailure {
  /** 失败类别 */
  kind: NetworkFailureKind;
  /** 命中的底层错误码（如 ENOTFOUND；仅结构化字段命中时存在） */
  code?: string;
}

/** cause 链走查上限：深度 8、聚合分支 4、总链节 16（防循环引用与超长链） */
const MAX_CAUSE_DEPTH = 8;
const MAX_AGGREGATE_BRANCH = 4;
const MAX_LINKS = 16;

/** 错误码精确匹配表（按类别优先级排列：dns > refused > offline > timeout） */
const KIND_CODE_PATTERNS: ReadonlyArray<readonly [NetworkFailureKind, RegExp]> = [
  ['dns', /^(?:ENOTFOUND|EAI_AGAIN)$/i],
  ['refused', /^(?:ECONNREFUSED|ConnectionRefused)$/i],
  ['offline', /^(?:ENETUNREACH|EHOSTUNREACH)$/i],
  ['timeout', /^(?:ETIMEDOUT|ETIMEOUT)$/i],
];

/**
 * Chromium/Electron 网络栈瞬态错误码（net::ERR_* 形态）：
 * Electron net/fetch 冒泡的是 net::ERR_* 文案（如 net::ERR_CONNECTION_REFUSED），
 * 不携带 ECONNREFUSED 等 errno 形态，需按同口径判定瞬态可重试。
 * 收录语义：重试可能恢复的传输层失败（连接/超时/断流/代理隧道/HTTP2/分块提前结束）。
 * ERR_FAILED 是代理 tunnel 断流与长 SSE 连接被切的常见泛化形态（SimpleURLLoader 堆栈）。
 */
export const CHROMIUM_TRANSIENT_NET_ERROR_PATTERN =
  /net::ERR_(?:CONNECTION_REFUSED|CONNECTION_RESET|CONNECTION_CLOSED|CONNECTION_ABORTED|CONNECTION_FAILED|CONNECTION_TIMED_OUT|TIMED_OUT|EMPTY_RESPONSE|NETWORK_CHANGED|INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|FAILED|HTTP2_PROTOCOL_ERROR|PROXY_CONNECTION_FAILED|TUNNEL_CONNECTION_FAILED|CONTENT_LENGTH_MISMATCH|INCOMPLETE_CHUNKED_ENCODING|DNS_TIMED_OUT|ADDRESS_UNREACHABLE)/;

/** Chromium net::ERR_* 码形态（单码判定；全局提取在 isChromiumTransientNetError 内部完成） */
export const CHROMIUM_NET_ERROR_CODE_PATTERN = /net::ERR_[A-Z0-9_]+/;

/**
 * Chromium 网络栈确定性错误码（重试无益或非传输层语义）：
 * 家族兜底不得把这类码归为瞬态 — 重放同结果（证书/参数/权限）或本就非网络事件（中止/本地文件）。
 */
export const CHROMIUM_NET_ERROR_NON_TRANSIENT_PATTERN =
  /net::ERR_(?:CERT_[A-Z0-9_]+|ABORTED|INVALID_URL|INVALID_HANDLE|INVALID_ARGUMENT|INVALID_REDIRECT|INVALID_AUTH_CREDENTIALS|ACCESS_DENIED|BLOCKED_BY_CLIENT|BLOCKED_BY_ADMINISTRATOR|BLOCKED_BY_RESPONSE|FILE_[A-Z0-9_]+|PROXY_UNSUPPORTED_SCHEME|NO_SUPPORTED_PROXIES|UNKNOWN_URL_SCHEME|TOO_MANY_REDIRECTS|CLEARTEXT_NOT_PERMITTED|MANDATORY_PROXY_CONFIGURATION_MISSING)/;

/**
 * 判定文本是否携带 Chromium 网络栈瞬态错误：
 * 白名单命中直接瞬态；未收录码走家族兜底 — 出现的 ERR_* 码全部确定性才排除，
 * 存在任一非确定性码（含未知新码）默认瞬态可重试（传输层掉线重放可能恢复的同口径）。
 */
export function isChromiumTransientNetError(message: string): boolean {
  if (CHROMIUM_TRANSIENT_NET_ERROR_PATTERN.test(message)) {
    return true;
  }
  // info 局部 g 正则：避免共享 lastIndex 状态（String.match 全局模式忽略 lastIndex 且返回全部匹配）
  const codes = message.match(new RegExp(CHROMIUM_NET_ERROR_CODE_PATTERN.source, 'g'));
  if (!codes || codes.length === 0) {
    return false;
  }
  return !codes.every((code) => CHROMIUM_NET_ERROR_NON_TRANSIENT_PATTERN.test(code));
}

/** 错误文案关键词匹配表（词边界匹配，与错误码表同序） */
const KIND_TEXT_PATTERNS: ReadonlyArray<readonly [NetworkFailureKind, RegExp]> = [
  ['dns', /\b(?:ENOTFOUND|EAI_AGAIN)\b|\bgetaddrinfo\b|\bnet::ERR_NAME_NOT_RESOLVED\b/i],
  [
    'refused',
    /\bECONNREFUSED\b|\bConnectionRefused\b|\bUnable to connect\b|\bnet::ERR_CONNECTION_REFUSED\b/i,
  ],
  [
    'offline',
    /\b(?:ENETUNREACH|EHOSTUNREACH)\b|\bnetwork is unreachable\b|\bFailedToOpenSocket\b|\bnet::ERR_INTERNET_DISCONNECTED\b/i,
  ],
  [
    'timeout',
    /\bETIMEDOUT\b|\bRequest timed out\b|\btimeout\b|\btimed out\b|\bnet::ERR_(?:CONNECTION_)?TIMED_OUT\b/i,
  ],
];

/** 各类别用户文案（timeout 与既有通用网络文案保持一致，作为回落基础） */
const KIND_MESSAGES: Record<NetworkFailureKind, string> = {
  dns: 'AI 服务域名解析失败，请检查网络、DNS 或代理设置',
  refused: 'AI 服务拒绝连接，请检查服务地址、端口与代理配置',
  offline: '网络不可达，请检查本机网络连接后重试',
  timeout: 'AI 调用超时，请检查网络后重试',
};

// 按类别优先级匹配错误码（大小写不敏感精确匹配）
function matchByCode(code: string | undefined): NetworkFailureKind | undefined {
  if (!code) {
    return undefined;
  }
  for (const [kind, pattern] of KIND_CODE_PATTERNS) {
    if (pattern.test(code)) {
      return kind;
    }
  }
  return undefined;
}

// 按类别优先级匹配错误文案（词边界关键词）
function matchByText(message: string | undefined): NetworkFailureKind | undefined {
  if (!message) {
    return undefined;
  }
  for (const [kind, pattern] of KIND_TEXT_PATTERNS) {
    if (pattern.test(message)) {
      return kind;
    }
  }
  return undefined;
}

/** cause 链走查队列链节（错误值 + 当前深度） */
interface CauseLink {
  value: unknown;
  depth: number;
}

/**
 * 判定网络失败类别：BFS 走查 cause / errors 链（外层优先），有界且循环安全。
 * 单链节先匹配结构化错误码、再匹配文案；全部链节未命中返回 undefined。
 * @param error 原始错误（Error / 伪错误对象 / 字符串均可）
 */
export function classifyNetworkFailure(error: unknown): NetworkFailure | undefined {
  // 已访问集合：防循环引用重复走查
  const seen = new Set<object>();
  const queue: CauseLink[] = [{ value: error, depth: 0 }];
  let links = 0;

  while (links < MAX_LINKS) {
    const link = queue.shift();
    if (!link) {
      break;
    }
    links += 1;
    const { value, depth } = link;

    // 字符串链节直接按文案判定
    if (typeof value === 'string') {
      const textHit = matchByText(value);
      if (textHit) {
        return { kind: textHit };
      }
      continue;
    }
    if (typeof value !== 'object' || value === null || seen.has(value)) {
      continue;
    }
    seen.add(value);

    const record = value as Record<string, unknown>;
    const code = typeof record.code === 'string' ? record.code : undefined;
    const message = typeof record.message === 'string' ? record.message : undefined;
    const kind = matchByCode(code) ?? matchByText(message);
    if (kind) {
      return code ? { kind, code } : { kind };
    }
    if (depth >= MAX_CAUSE_DEPTH) {
      continue;
    }
    // cause 单链 + errors 聚合分支（聚合分支数量有界）
    if ('cause' in record) {
      queue.push({ value: record.cause, depth: depth + 1 });
    }
    if (Array.isArray(record.errors)) {
      for (const nested of record.errors.slice(0, MAX_AGGREGATE_BRANCH)) {
        queue.push({ value: nested, depth: depth + 1 });
      }
    }
  }
  return undefined;
}

/**
 * 网络失败用户文案（单一出口）：类别中文文案 + 底层错误码摘要（仅结构化命中时附加）。
 * 不可判定返回 undefined，由调用方回落通用文案。
 * @param error 原始错误
 */
export function buildNetworkFailureMessage(error: unknown): string | undefined {
  const failure = classifyNetworkFailure(error);
  if (!failure) {
    return undefined;
  }
  const base = KIND_MESSAGES[failure.kind];
  return failure.code ? `${base}（${failure.code}）` : base;
}
