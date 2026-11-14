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

/** 判定文本是否可能命中该形态（前缀预检） */
function mayMatch(pattern: CredentialPattern, text: string): boolean {
  if (!pattern.literalPrefixes || pattern.literalPrefixes.length === 0) {
    return true;
  }
  const lowered = text.toLowerCase();
  return pattern.literalPrefixes.some((prefix) => lowered.includes(prefix.toLowerCase()));
}

/**
 * 扫描文本中的凭据形态
 *
 * @param text 待扫描文本
 * @returns 命中列表（按起始位置升序）
 */
export function findCredentials(text: string): CredentialHit[] {
  const hits: CredentialHit[] = [];
  for (const pattern of CREDENTIAL_PATTERNS) {
    if (!mayMatch(pattern, text)) {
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
