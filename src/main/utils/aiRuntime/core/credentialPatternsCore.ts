/**
 * 凭据形态识别与脱敏
 *
 * 口径：
 * - 只识别**带厂商标识前缀**的凭据形态（不做通用关键词/熵判定，避免误伤代码里的
 *   `token_expiry_seconds` 这类标识符）；
 * - 每个形态声明「字面前缀」，命中前缀才跑正则，避免全量正则扫描拖慢热路径；
 * - 脱敏后保留形态名与位置，便于可观测与审计。
 */

/** 凭据形态 */
export interface CredentialPattern {
  /** 形态名 */
  name: string;
  /** 正则源 */
  source: string;
  /** 正则标记 */
  flags?: string;
  /** 字面前缀（任一命中才扫描） */
  literalPrefixes?: readonly string[];
}

/** 流式前缀规则（凭据尚未输入完整时也要脱敏） */
export interface CredentialPrefixRule {
  /** 前缀正则源 */
  source: string;
  /** 脱敏方式：到空白 / Bearer 后长 token */
  mode: 'token' | 'bearer-token';
}

/** 左边界（不紧邻标识符字符） */
const B = '(?<![A-Za-z0-9_-])';

/** 右边界 */
const E = '(?![A-Za-z0-9_-])';

/** 数据库 DSN 协议族（仅识别带内嵌密码的连接串） */
const DSN_SCHEMES =
  'postgres(?:ql)?|mysql|mariadb|mongodb(?:\\+srv)?|rediss?|amqps?|mssql|sqlserver|oracle|clickhouse|cassandra|neo4j|elasticsearch';

/** 数据库 DSN 字面前缀（任一命中才扫描） */
const DSN_LITERAL_PREFIXES = [
  'postgres://',
  'postgresql://',
  'mysql://',
  'mariadb://',
  'mongodb://',
  'mongodb+srv://',
  'redis://',
  'rediss://',
  'amqp://',
  'amqps://',
  'mssql://',
  'sqlserver://',
  'oracle://',
  'clickhouse://',
  'cassandra://',
  'neo4j://',
  'elasticsearch://',
];

/** 凭据形态清单 */
export const CREDENTIAL_PATTERNS: readonly CredentialPattern[] = [
  {
    name: 'GitHubToken',
    source: `${B}(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})${E}`,
    literalPrefixes: ['ghp_', 'gho_', 'ghu_', 'ghs_', 'ghr_', 'github_pat_'],
  },
  { name: 'GitLabToken', source: `${B}glpat-[A-Za-z0-9_-]{20,}${E}`, literalPrefixes: ['glpat-'] },
  // info 通用 sk- 形态（OpenAI / Anthropic 等）；更长前缀的形态优先匹配后由重叠过滤去重
  { name: 'ApiKeyToken', source: `${B}sk-[A-Za-z0-9_-]{20,}${E}`, literalPrefixes: ['sk-'] },
  { name: 'AWSAccessKey', source: `${B}(?:AKIA|ASIA)[A-Z0-9]{16}${E}`, literalPrefixes: ['AKIA', 'ASIA'] },
  { name: 'GoogleAPIKey', source: `${B}AIza[A-Za-z0-9_-]{30,}${E}`, literalPrefixes: ['AIza'] },
  { name: 'SlackToken', source: `${B}xox[abprs]-[A-Za-z0-9-]{10,}${E}`, literalPrefixes: ['xoxa-', 'xoxb-', 'xoxp-', 'xoxr-', 'xoxs-'] },
  { name: 'NpmToken', source: `${B}npm_[A-Za-z0-9]{30,}${E}`, literalPrefixes: ['npm_'] },
  { name: 'StripeKey', source: `${B}(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{20,}${E}`, literalPrefixes: ['sk_live_', 'sk_test_', 'rk_live_', 'rk_test_'] },
  { name: 'StripeWebhookSecret', source: `${B}whsec_[A-Za-z0-9]{20,}${E}`, literalPrefixes: ['whsec_'] },
  { name: 'HuggingFaceToken', source: `${B}hf_[A-Za-z0-9]{30,}${E}`, literalPrefixes: ['hf_'] },
  { name: 'SendGridKey', source: `${B}SG\\.[A-Za-z0-9_-]{22}\\.[A-Za-z0-9_-]{43}${E}`, literalPrefixes: ['SG.'] },
  { name: 'JWT', source: `${B}eyJ[A-Za-z0-9_-]{10,}\\.eyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}${E}`, literalPrefixes: ['eyJ'] },
  { name: 'BearerToken', source: `(?<=\\bBearer )[A-Za-z0-9._~+/=-]{20,}${E}`, flags: 'i', literalPrefixes: ['Bearer '] },
  {
    name: 'PrivateKey',
    source: '-----BEGIN [A-Z ]*PRIVATE KEY-----[\\s\\S]*?-----END [A-Z ]*PRIVATE KEY-----',
    literalPrefixes: ['-----BEGIN'],
  },
  { name: 'DatabaseDsn', source: `${B}(?:${DSN_SCHEMES}):\\/\\/[^\\s:@/]+:[^\\s@/]+@[^\\s"'<>]+`, literalPrefixes: DSN_LITERAL_PREFIXES },
  { name: 'AzureStorageKey', source: `${B}AccountKey=[A-Za-z0-9+/]{40,}={0,2}${E}`, literalPrefixes: ['AccountKey='] },
  { name: 'AliyunAccessKey', source: `${B}LTAI[A-Za-z0-9]{16,}${E}`, literalPrefixes: ['LTAI'] },
  { name: 'TencentCloudSecretId', source: `${B}AKID[A-Za-z0-9]{32}${E}`, literalPrefixes: ['AKID'] },
  { name: 'DigitalOceanToken', source: `${B}dop_v1_[a-f0-9]{64}${E}`, literalPrefixes: ['dop_v1_'] },
  { name: 'SupabaseToken', source: `${B}sbp_[a-f0-9]{40}${E}`, literalPrefixes: ['sbp_'] },
  { name: 'GoogleOAuthSecret', source: `${B}GOCSPX-[A-Za-z0-9_-]{20,}${E}`, literalPrefixes: ['GOCSPX-'] },
];

/** 流式前缀规则 */
export const CREDENTIAL_PREFIX_RULES: readonly CredentialPrefixRule[] = [
  { source: 'sk-ant-', mode: 'token' },
  { source: 'sk-proj-', mode: 'token' },
  { source: 'sk-', mode: 'token' },
  { source: 'gh[opusr]_', mode: 'token' },
  { source: 'github_pat_', mode: 'token' },
  { source: 'glpat-', mode: 'token' },
  { source: 'xox[abprs]-', mode: 'token' },
  { source: 'AKIA', mode: 'token' },
  { source: 'ASIA', mode: 'token' },
  { source: 'AIza', mode: 'token' },
  // info npm_ 需后接足够长度 base62 主体，避免 npm_install 等普通标识符误伤
  { source: 'npm_[A-Za-z0-9]{12,}', mode: 'token' },
  { source: 'hf_', mode: 'token' },
  { source: 'whsec_', mode: 'token' },
  { source: 'rk_live_', mode: 'token' },
  { source: 'sk_live_', mode: 'token' },
  { source: 'sk_test_', mode: 'token' },
  { source: 'eyJ', mode: 'token' },
  { source: 'Bearer ', mode: 'bearer-token' },
];

/** 命中记录 */
export interface CredentialHit {
  /** 形态名 */
  name: string;
  /** 起始下标 */
  start: number;
  /** 结束下标 */
  end: number;
  /** 原始值（仅内存内使用，不落日志） */
  value: string;
}

/** 正则元字符转义（用于把字面前缀拼成探测正则） */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 所有形态都声明了字面前缀时才启用合并探测（否则逐条正则兜底） */
const CREDENTIAL_LITERAL_PROBES: readonly string[] = CREDENTIAL_PATTERNS.flatMap(
  (pattern) => pattern.literalPrefixes ?? [],
);

/** 合并前缀探测正则：任一前缀都不存在时整段文本直接判定为干净 */
const CREDENTIAL_LITERAL_PROBE =
  CREDENTIAL_PATTERNS.every((pattern) => (pattern.literalPrefixes?.length ?? 0) > 0) &&
  CREDENTIAL_LITERAL_PROBES.length > 0
    ? new RegExp(
        CREDENTIAL_LITERAL_PROBES.slice()
          .sort((left, right) => right.length - left.length)
          .map(escapeRegExp)
          .join('|'),
        'i',
      )
    : null;

/**
 * 判定文本是否可能命中该形态（前缀预检）
 *
 * @param pattern 凭据形态
 * @param lowered 已小写化的文本（整段只转换一次）
 * @returns 可能命中为 true
 */
function mayMatch(pattern: CredentialPattern, lowered: string): boolean {
  if (!pattern.literalPrefixes || pattern.literalPrefixes.length === 0) {
    return true;
  }
  return pattern.literalPrefixes.some((prefix) => lowered.includes(prefix.toLowerCase()));
}

/**
 * 不经过记忆化的凭据扫描（纯计算出口）
 *
 * @param text 待扫描文本
 * @returns 命中列表（按起始位置升序）
 */
function scanCredentials(text: string): CredentialHit[] {
  const hits: CredentialHit[] = [];
  // info 合并前缀门：先做一次大小写不敏感的前缀探测，干净文本直接短路
  if (CREDENTIAL_LITERAL_PROBE && !CREDENTIAL_LITERAL_PROBE.test(text)) {
    return hits;
  }
  const lowered = text.toLowerCase();
  for (const pattern of CREDENTIAL_PATTERNS) {
    if (!mayMatch(pattern, lowered)) {
      continue;
    }
    // info 必须带全局标记，否则 exec 不推进下标会死循环
    const baseFlags = pattern.flags ?? '';
    const flags = baseFlags.includes('g') ? baseFlags : `${baseFlags}g`;
    const regex = new RegExp(pattern.source, flags);
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      hits.push({
        name: pattern.name,
        start: match.index,
        end: match.index + match[0].length,
        value: match[0],
      });
      if (match[0].length === 0) {
        regex.lastIndex += 1;
      }
    }
  }
  // info 按起点升序、同起点长者优先；剔除与已保留命中重叠的片段（避免重复替换破坏文本）
  const sorted = hits.sort(
    (left, right) => left.start - right.start || right.end - right.start - (left.end - left.start),
  );
  const kept: CredentialHit[] = [];
  for (const hit of sorted) {
    const overlaps = kept.some((existing) => hit.start < existing.end && hit.end > existing.start);
    if (!overlaps) {
      kept.push(hit);
    }
  }
  return kept;
}

/** 扫描记忆化条目数上限 */
export const CREDENTIAL_SCAN_MEMO_MAX_ENTRIES = 2048;

/** 扫描记忆化文本总字符预算（约 32MB UTF-16；防长会话无限增长） */
export const CREDENTIAL_SCAN_MEMO_MAX_CHARS = 16 * 1024 * 1024;

/** 单条文本最大记忆化长度（超长单文本只算不缓存，避免一条撑满预算） */
const CREDENTIAL_SCAN_MEMO_MAX_TEXT_CHARS = 1024 * 1024;

/** 文本 → 扫描命中（按最近使用顺序排列；跨请求复用，避免重复全量正则扫描） */
const credentialScanMemo = new Map<string, CredentialHit[]>();

/** 当前记忆化文本总字符数 */
let credentialScanMemoChars = 0;

/**
 * 读取记忆化扫描结果并刷新 LRU 顺序
 *
 * @param text 原文
 * @returns 命中列表；未命中缓存为 undefined
 */
function readCredentialScanMemo(text: string): CredentialHit[] | undefined {
  const cached = credentialScanMemo.get(text);
  if (cached === undefined) {
    return undefined;
  }
  credentialScanMemo.delete(text);
  credentialScanMemo.set(text, cached);
  return cached;
}

/**
 * 写入记忆化扫描结果（按条目数与字符预算淘汰最旧项）
 *
 * @param text 原文
 * @param hits 命中列表（调用方只读）
 */
function writeCredentialScanMemo(text: string, hits: CredentialHit[]): void {
  if (text.length > CREDENTIAL_SCAN_MEMO_MAX_TEXT_CHARS || credentialScanMemo.has(text)) {
    return;
  }
  credentialScanMemo.set(text, hits);
  credentialScanMemoChars += text.length;
  while (
    credentialScanMemo.size > CREDENTIAL_SCAN_MEMO_MAX_ENTRIES ||
    credentialScanMemoChars > CREDENTIAL_SCAN_MEMO_MAX_CHARS
  ) {
    const oldest = credentialScanMemo.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    credentialScanMemo.delete(oldest);
    credentialScanMemoChars -= oldest.length;
  }
}

/** 清空扫描记忆化（配置热更新/测试隔离） */
export function resetCredentialScanMemo(): void {
  credentialScanMemo.clear();
  credentialScanMemoChars = 0;
}

/**
 * 扫描记忆化统计（可观测性与测试）
 *
 * @returns 当前条目数与字符数
 */
export function credentialScanMemoStats(): { entries: number; chars: number } {
  return { entries: credentialScanMemo.size, chars: credentialScanMemoChars };
}

/**
 * 扫描文本中的凭据形态
 *
 * 结果按文本记忆化：同一段会话文本在后续请求中直接复用命中，
 * 干净文本经合并前缀门短路，避免逐条正则全量扫描。
 * 返回数组由缓存共享，调用方必须按只读使用。
 *
 * @param text 待扫描文本
 * @returns 命中列表（按起始位置升序）
 */
export function findCredentials(text: string): CredentialHit[] {
  const cached = readCredentialScanMemo(text);
  if (cached !== undefined) {
    return cached;
  }
  const hits = scanCredentials(text);
  writeCredentialScanMemo(text, hits);
  return hits;
}

/**
 * 批量扫描多段文本（同一批内重复文本复用记忆化结果）
 *
 * @param texts 文本序列
 * @returns 与输入等长的命中列表
 */
export function findCredentialsBatch(texts: readonly string[]): CredentialHit[][] {
  return texts.map((text) => findCredentials(text));
}

/** 脱敏结论 */
export interface RedactResult {
  /** 脱敏后文本 */
  text: string;
  /** 命中次数 */
  hits: number;
  /** 命中的形态名（去重） */
  names: string[];
}

/**
 * 脱敏文本中的凭据
 *
 * @param text 原文
 * @param placeholder 占位符（缺省 `***`）
 * @returns 脱敏结论
 */
export function redactCredentials(text: string, placeholder = '***'): RedactResult {
  const hits = findCredentials(text);
  if (hits.length === 0) {
    return { text, hits: 0, names: [] };
  }
  // info 从后向前替换，避免下标漂移
  let output = text;
  for (let index = hits.length - 1; index >= 0; index -= 1) {
    const hit = hits[index];
    output = `${output.slice(0, hit.start)}${placeholder}${output.slice(hit.end)}`;
  }
  return { text: output, hits: hits.length, names: [...new Set(hits.map((hit) => hit.name))] };
}

/**
 * 批量脱敏多段文本（共享扫描记忆化）
 *
 * @param texts 原文序列
 * @param placeholder 占位符（缺省 `***`）
 * @returns 与输入等长的脱敏结论
 */
export function redactCredentialsBatch(
  texts: readonly string[],
  placeholder = '***',
): RedactResult[] {
  return texts.map((text) => redactCredentials(text, placeholder));
}
