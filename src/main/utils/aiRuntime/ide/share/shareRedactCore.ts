/**
 * 分享类型化脱敏
 *
 * 口径：
 * - 按字段类型处理：路径折叠、URL 去用户信息与敏感参数、密钥整值替换、主机名/用户名伪名；
 * - 自由文本只扫描凭据，避免破坏普通语义；
 * - 返回命中统计，且不修改传入快照。
 */

import { createHash } from 'node:crypto';

import type {
  ShareContext,
  ShareMessage,
  ShareRedactionCounts,
  ShareRedactionResult,
  ShareSnapshot,
} from './shareTypes';

/** 密钥字段名 */
const SECRET_KEY_RE = /^(?:password|passwd|pwd|token|access_?token|refresh_?token|id_?token|api_?key|apikey|secret|authorization|bearer|private_?key)$/i;

/** 路径字段名 */
const PATH_KEY_RE = /^(?:cwd|path|file_?path|filepath|dir|directory|root|workspace|workspace_?folder)$/i;

/** URL 字段名 */
const URL_KEY_RE = /^(?:url|uri|href|endpoint)$/i;

/** 主机字段名 */
const HOST_KEY_RE = /^(?:host|hostname|server)$/i;

/** 用户字段名 */
const USER_KEY_RE = /^(?:user|username|login|owner)$/i;

/** URL 中需要整体替换的查询参数 */
const SENSITIVE_QUERY_RE = /^(?:token|access_?token|refresh_?token|id_?token|key|api_?key|apikey|secret|sig|signature|auth|password|passwd|pwd|code)$/i;

/** 凭据文本规则 */
const SECRET_TEXT_RULES: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\b(?:sk|rk)-[A-Za-z0-9_-]{16,}\b/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/g,
];

/** 派生短哈希 */
function shortHash(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 8);
}

/** 判断私网/本地主机 */
function isPrivateHost(host: string): boolean {
  const clean = host.replace(/^\[|\]$/g, '').replace(/:\d+$/, '').toLowerCase();
  if (!clean) return true;
  if (clean === 'localhost' || clean.endsWith('.local') || clean === '::1') return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(clean)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(clean)) return true;
  if (/^172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(clean)) return true;
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(clean)) return true;
  return false;
}

/** 脱敏路径：主目录折叠为 ~/…/，其它绝对路径折叠为 [path]/ */
function redactPath(value: string): { text: string; root: string } | null {
  const posix = value.replace(/\\/g, '/');
  const home = /^(?:[A-Za-z]:\/Users\/[^/]+|\/home\/[^/]+|\/Users\/[^/]+)\//i.exec(posix);
  const parts = posix.split('/').filter(Boolean);
  if (home) {
    const keep = parts.slice(-2).join('/');
    return { text: `~/…/${keep}`, root: home[0] };
  }
  if (/^(?:[A-Za-z]:\/|\/)/.test(posix)) {
    const keep = parts.slice(-2).join('/');
    return { text: `[path]/${keep}`, root: parts.slice(0, 2).join('/') };
  }
  return null;
}

/** 脱敏 URL：去用户信息、隐藏私网主机、替换敏感查询参数 */
function redactUrl(raw: string): string {
  const match = /^(https?:\/\/)([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(raw);
  if (!match) return raw;
  const [, scheme, authority, pathPart, query, hash] = match;
  const host = authority.includes('@') ? authority.slice(authority.lastIndexOf('@') + 1) : authority;
  const hostOut = isPrivateHost(host) ? '[host]' : host;
  const queryOut = query
    ? `?${query
        .slice(1)
        .split('&')
        .map((pair) => {
          const index = pair.indexOf('=');
          if (index <= 0) return pair;
          const name = pair.slice(0, index);
          return SENSITIVE_QUERY_RE.test(name) ? `${name}=[secret]` : pair;
        })
        .join('&')}`
    : '';
  return `${scheme}${hostOut}${pathPart}${queryOut}${hash ?? ''}`;
}

/** 脱敏主机名：公网保留后两级域名，私网整体伪名 */
function redactHostname(host: string): string {
  const hash = shortHash(host);
  const clean = host.replace(/:\d+$/, '');
  if (isPrivateHost(clean)) return `host-${hash}`;
  const labels = clean.split('.').filter(Boolean);
  if (labels.length < 2) return `host-${hash}`;
  return `host-${hash}.${labels.slice(-2).join('.')}`;
}

/** 脱敏用户名：稳定伪名 */
function redactUsername(user: string): string {
  return `user-${shortHash(user)}`;
}

/** 统计并替换自由文本中的凭据 */
function redactSecretsInText(value: string): { text: string; count: number } {
  let text = value;
  let count = 0;
  for (const rule of SECRET_TEXT_RULES) {
    text = text.replace(rule, () => {
      count += 1;
      return '[secret]';
    });
  }
  return { text, count };
}

/** 遍历工具参数并按字段类型脱敏 */
function redactArgs(value: unknown, key: string | undefined, state: { counts: ShareRedactionCounts; roots: Set<string> }): unknown {
  if (typeof value === 'string') {
    if (key && SECRET_KEY_RE.test(key)) {
      state.counts.secrets += 1;
      return '[secret]';
    }
    if ((key && URL_KEY_RE.test(key)) || /^https?:\/\//i.test(value)) {
      state.counts.urls += 1;
      return redactUrl(value);
    }
    if (key && HOST_KEY_RE.test(key)) {
      state.counts.hostnames += 1;
      return redactHostname(value);
    }
    if (key && USER_KEY_RE.test(key)) {
      state.counts.usernames += 1;
      return redactUsername(value);
    }
    if (key && PATH_KEY_RE.test(key)) {
      const path = redactPath(value);
      if (path) {
        state.roots.add(path.root);
        return path.text;
      }
    }
    const secret = redactSecretsInText(value);
    if (secret.count > 0) {
      state.counts.secrets += secret.count;
      return secret.text;
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactArgs(item, key, state));
  }
  if (value && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [childKey, childValue] of Object.entries(source)) {
      out[childKey] = redactArgs(childValue, childKey, state);
    }
    return out;
  }
  return value;
}

/** 脱敏上下文 */
function redactContext(context: ShareContext, state: { counts: ShareRedactionCounts; roots: Set<string> }): ShareContext {
  const out: ShareContext = {};
  if (context.cwd) {
    const path = redactPath(context.cwd);
    if (path) {
      state.roots.add(path.root);
      out.cwd = path.text;
    } else {
      out.cwd = context.cwd;
    }
  }
  if (context.hostname) {
    state.counts.hostnames += 1;
    out.hostname = redactHostname(context.hostname);
  }
  if (context.username) {
    state.counts.usernames += 1;
    out.username = redactUsername(context.username);
  }
  if (context.urls && context.urls.length > 0) {
    out.urls = context.urls.map((url) => {
      state.counts.urls += 1;
      return redactUrl(url);
    });
  }
  return out;
}

/** 脱敏消息 */
function redactMessage(message: ShareMessage, state: { counts: ShareRedactionCounts; roots: Set<string> }): ShareMessage {
  const content = redactSecretsInText(message.content);
  state.counts.secrets += content.count;
  const out: ShareMessage = {
    role: message.role,
    content: content.text,
    ...(message.at === undefined ? {} : { at: message.at }),
    ...(message.toolName === undefined ? {} : { toolName: message.toolName }),
  };
  if (message.toolArguments) {
    out.toolArguments = redactArgs(message.toolArguments, undefined, state) as Record<string, unknown>;
  }
  if (message.toolResult !== undefined) {
    const result = redactSecretsInText(message.toolResult);
    state.counts.secrets += result.count;
    out.toolResult = result.text;
  }
  return out;
}

/** 类型化脱敏快照 */
export function redactShareSnapshot(snapshot: ShareSnapshot): ShareRedactionResult {
  const state = {
    counts: { paths: 0, urls: 0, secrets: 0, hostnames: 0, usernames: 0 },
    roots: new Set<string>(),
  };
  const redacted: ShareSnapshot = {
    schema: snapshot.schema,
    schemaVersion: snapshot.schemaVersion,
    title: redactSecretsInText(snapshot.title).text,
    createdAt: snapshot.createdAt,
    context: redactContext(snapshot.context, state),
    messages: snapshot.messages.map((message) => redactMessage(message, state)),
  };
  state.counts.paths = state.roots.size;
  return { snapshot: redacted, counts: state.counts };
}
