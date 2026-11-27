/** secretsRedactCore — 运行期 secrets 占位脱敏纯核心（发送前防线） */
import {
  compileSecretRegex,
  secretRegexReplacement,
  secretRegexSignature,
  type CompiledSecretRegex,
  type SecretRegexSpec,
} from '../../core/secrets/secretRegexCore';
import { transformToolResultOutput } from './secretsToolOutputCore';
import { loadProjectSecrets } from './projectSecretsCore';

/** 脱敏条目（name 为稳定占位命名，value 为待替换密钥值） */
export interface SecretEntry {
  name: string;
  value: string;
  /** 正则规则（存在时按规则脱敏，value 仅作去重签名） */
  regex?: SecretRegexSpec;
}

/** 脱敏替换结果 */
export interface RedactResult {
  text: string;
  /** 替换发生次数 */
  redactedCount: number;
}

/** 收集门槛：短于该长度的值误伤率高，不纳入脱敏 */
export const MIN_SECRET_VALUE_LENGTH = 12;

/** 生成稳定占位符（同一 name 恒定输出，保证跨轮前缀稳定） */
export function secretPlaceholder(name: string): string {
  return `<secret:${name}>`;
}

/** 收集脱敏条目：去空、trim、去重、长度门槛，按值长度降序 */
export function collectSecretEntries(
  values: Array<string | undefined>,
  name = 'api-key',
): SecretEntry[] {
  const seen = new Set<string>();
  const entries: SecretEntry[] = [];
  for (const raw of values) {
    const value = (raw ?? '').trim();
    if (value.length < MIN_SECRET_VALUE_LENGTH || seen.has(value)) {
      continue;
    }
    seen.add(value);
    entries.push({ name, value });
  }
  return entries.sort((a, b) => b.value.length - a.value.length);
}

/** 合并多来源密钥条目：按值去重（保留先出现名称），按值长度降序 */
export function mergeSecretEntries(
  ...lists: ReadonlyArray<readonly SecretEntry[]>
): SecretEntry[] {
  const seen = new Set<string>();
  const merged: SecretEntry[] = [];
  for (const list of lists) {
    for (const entry of list) {
      if (seen.has(entry.value)) {
        continue;
      }
      seen.add(entry.value);
      merged.push(entry);
    }
  }
  return merged.sort((a, b) => b.value.length - a.value.length);
}

/** 环境变量中按名称识别凭据的模式 */
const ENV_SECRET_NAME_PATTERN = /(API[_-]?KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|PRIVATE[_-]?KEY)/i;

/** 连接串密码形态：scheme://user:password@host（用户段不含 :/@，密码段到 /?# 或空白为止） */
const CONNECTION_URL_PASSWORD_PATTERN = /^[a-z][a-z0-9+.-]*:\/\/[^/:@?#\s]*:([^/?#\s]+)@/i;

/** 百分号解码（失败返回 null：畸形编码时原始密码仍已注册） */
function tryPercentDecode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/** 环境变量 + 项目密钥收集选项 */
export interface CollectEnvironmentSecretsOptions {
  /** 项目根目录（显式 null 表示禁用项目密钥加载） */
  projectDir?: string | null;
}

/** 项目密钥目录环境变量（缺省回退当前工作目录） */
export const PROJECT_SECRETS_DIR_ENV = 'YUNA_PROJECT_DIR';

/**
 * 解析项目密钥根目录。
 * @param options 收集选项
 * @returns 目录；跳过时为 null
 */
function resolveProjectSecretsDir(
  options: CollectEnvironmentSecretsOptions | undefined,
): string | null {
  if (options?.projectDir === null) {
    return null;
  }
  if (typeof options?.projectDir === 'string' && options.projectDir.trim().length > 0) {
    return options.projectDir;
  }
  return process.env[PROJECT_SECRETS_DIR_ENV]?.trim() || process.cwd();
}

/** 收集环境变量凭据：按变量名扫描，并提取连接串内嵌密码（原始与解码双份） */
export function collectEnvironmentSecretEntries(
  env: NodeJS.ProcessEnv = process.env,
  options?: CollectEnvironmentSecretsOptions,
): SecretEntry[] {
  const values: string[] = [];
  for (const [key, value] of Object.entries(env)) {
    if (!value || value.length < MIN_SECRET_VALUE_LENGTH) {
      continue;
    }
    if (ENV_SECRET_NAME_PATTERN.test(key)) {
      values.push(value);
    }
  }
  // info 第二遍扫描：连接串内嵌密码不受变量名限制（DSN 类变量名常不含凭据关键词）
  for (const value of Object.values(env)) {
    const password = CONNECTION_URL_PASSWORD_PATTERN.exec(value ?? '')?.[1];
    if (!password) {
      continue;
    }
    values.push(password);
    const decoded = tryPercentDecode(password);
    if (decoded !== null && decoded !== password) {
      values.push(decoded);
    }
  }
  const envEntries = collectSecretEntries(values, 'env-secret');
  // info 生产环境默认并入项目 .yuna/secrets.yml；注入 env 的单测默认不触盘
  const shouldLoadProject = options !== undefined || env === process.env;
  if (!shouldLoadProject) {
    return envEntries;
  }
  const projectDir = resolveProjectSecretsDir(options);
  if (projectDir === null) {
    return envEntries;
  }
  const project = loadProjectSecrets(projectDir);
  return project.entries.length === 0
    ? envEntries
    : mergeSecretEntries(envEntries, project.entries);
}

/** 正则规则编译缓存（键 = 规则签名，容量有界） */
const regexCompileCache = new Map<string, CompiledSecretRegex | null>();

/** 正则规则编译缓存最大条目数 */
const REGEX_COMPILE_CACHE_MAX = 256;

/**
 * 取编译后的正则规则（带进程内缓存）。
 * @param spec 正则规则
 * @returns 编译结果
 */
function getCompiledSecretRegex(spec: SecretRegexSpec): CompiledSecretRegex | null {
  const key = secretRegexSignature(spec);
  if (regexCompileCache.has(key)) {
    return regexCompileCache.get(key) ?? null;
  }
  const compiled = compileSecretRegex(spec);
  if (regexCompileCache.size >= REGEX_COMPILE_CACHE_MAX) {
    const oldest = regexCompileCache.keys().next().value;
    if (oldest !== undefined) {
      regexCompileCache.delete(oldest);
    }
  }
  regexCompileCache.set(key, compiled);
  return compiled;
}

/** 脱敏记忆化条目数上限 */
export const SECRETS_REDACT_MEMO_MAX_ENTRIES = 1024;

/** 脱敏记忆化文本总字符预算（约 8MB UTF-16） */
export const SECRETS_REDACT_MEMO_MAX_CHARS = 4 * 1024 * 1024;

/** 脱敏结果记忆化（键 = 密钥集签名 + 原文；跨请求复用重复文本的替换结果） */
const redactMemo = new Map<string, { result: RedactResult; chars: number }>();

/** 当前记忆化文本总字符数 */
let redactMemoChars = 0;

/** 清空脱敏记忆化（密钥集变化/测试隔离） */
export function resetSecretsRedactMemo(): void {
  redactMemo.clear();
  redactMemoChars = 0;
}

/**
 * 脱敏记忆化统计（可观测性与测试）
 *
 * @returns 当前条目数与字符数
 */
export function secretsRedactMemoStats(): { entries: number; chars: number } {
  return { entries: redactMemo.size, chars: redactMemoChars };
}

/** 密钥集签名（同值同名的不同数组可复用结果；含正则规则签名防误复用） */
function secretsSignature(secrets: readonly SecretEntry[]): string {
  return secrets
    .map(
      (entry) =>
        `${entry.name}\u0001${entry.value}\u0001${entry.regex ? secretRegexSignature(entry.regex) : ''}`,
    )
    .join('\u0000');
}

/**
 * 对单段文本做占位替换（无条目或无命中时原文返回）
 *
 * 结果按「密钥集签名 + 原文」记忆化：大会话中重复出现的系统提示/上下文
 * 不会在每次请求中重新做全量 split/join。
 *
 * @param text 原文
 * @param secrets 密钥条目（按值长度降序）
 * @returns 替换结果
 */
export function redactSecrets(text: string, secrets: SecretEntry[]): RedactResult {
  if (secrets.length === 0) {
    return { text, redactedCount: 0 };
  }
  const signature = secretsSignature(secrets);
  const memoKey = `${signature}\u0000${text}`;
  const cached = redactMemo.get(memoKey);
  if (cached !== undefined) {
    redactMemo.delete(memoKey);
    redactMemo.set(memoKey, cached);
    return cached.result;
  }
  let out = text;
  let count = 0;
  for (const entry of secrets) {
    // info 正则规则：按 pattern 命中替换（命中文本不可还原，只做脱敏）
    if (entry.regex) {
      const compiled = getCompiledSecretRegex(entry.regex);
      if (!compiled) {
        continue;
      }
      const replacement = secretRegexReplacement(entry.regex, entry.name);
      out = out.replace(compiled.regex, () => {
        count += 1;
        return replacement;
      });
      continue;
    }
    const { name, value } = entry;
    if (!out.includes(value)) {
      continue;
    }
    const placeholder = secretPlaceholder(name);
    // info split/join 计数替换（避免正则元字符转义问题）
    count += out.split(value).length - 1;
    out = out.split(value).join(placeholder);
  }
  const result: RedactResult = count > 0 ? { text: out, redactedCount: count } : { text, redactedCount: 0 };
  // info 单条超长文本只算不缓存，避免一条撑满预算
  if (text.length <= SECRETS_REDACT_MEMO_MAX_CHARS) {
    redactMemo.set(memoKey, { result, chars: text.length });
    redactMemoChars += text.length;
    while (
      redactMemo.size > SECRETS_REDACT_MEMO_MAX_ENTRIES ||
      redactMemoChars > SECRETS_REDACT_MEMO_MAX_CHARS
    ) {
      const oldest = redactMemo.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      const evicted = redactMemo.get(oldest);
      redactMemo.delete(oldest);
      redactMemoChars = Math.max(0, redactMemoChars - (evicted?.chars ?? 0));
    }
  }
  return result;
}

/** 消息形状（与 ModelMessage 的 role/content 子集兼容） */
export interface RedactableMessage {
  role: string;
  content: unknown;
}

/** 带文本字段的 content part 形状（text part / tool part 的文本载体） */
interface TextPartLike {
  type?: unknown;
  text?: unknown;
}

/** 移除 reasoning part 上的 Anthropic 签名（正文被改写后签名失配，保留反而会让 provider 拒绝整条链路） */
function stripReasoningSignature(part: Record<string, unknown>): void {
  if (part.type !== 'reasoning') {
    return;
  }
  const providerOptions = part.providerOptions as
    | Record<string, Record<string, unknown>>
    | undefined;
  const anthropic = providerOptions?.anthropic;
  if (!anthropic || !('signature' in anthropic)) {
    return;
  }
  const rest = { ...anthropic };
  delete rest.signature;
  part.providerOptions = { ...providerOptions, anthropic: rest };
}

/**
 * 对消息数组做密钥脱敏：
 * string content 直接替换；数组 content 逐 part 替换其 text 字段（其余 part 原样保留）。
 * info reasoning part 的正文被改写时一并移除 Anthropic 签名（签名覆盖原文，改写后必然失配）。
 * 无任何命中时返回原数组引用（零拷贝，不破坏调用方等值判断）
 */
/**
 * 按文本变换遍历消息（string content 与 content part 的 text 字段）
 *
 * @param messages 消息序列
 * @param transform 文本变换
 * @returns 变更后的消息序列（无变化时返回原引用）
 */
export function transformModelMessages<T extends RedactableMessage>(
  messages: readonly T[],
  transform: (text: string) => string,
): T[] {
  let changed = false;
  const next = messages.map((message) => {
    const { content } = message;
    if (typeof content === 'string') {
      const transformed = transform(content);
      if (transformed === content) {
        return message;
      }
      changed = true;
      return { ...message, content: transformed } as T;
    }
    if (!Array.isArray(content)) {
      return message;
    }
    let partChanged = false;
    const nextParts = content.map((part) => {
      if (
        part !== null &&
        typeof part === 'object' &&
        typeof (part as TextPartLike).text === 'string'
      ) {
        const current = (part as TextPartLike).text as string;
        const transformed = transform(current);
        if (transformed !== current) {
          partChanged = true;
          const nextPart = { ...(part as object), text: transformed } as Record<
            string,
            unknown
          >;
          // info 正文改写使签名失配：移除签名让 provider 侧跳过该思考块，而非整条请求被拒
          stripReasoningSignature(nextPart);
          return nextPart;
        }
      }
      // info 工具结果 output 会回传模型：文本与结构化字段同口径脱敏
      if (
        part !== null &&
        typeof part === 'object' &&
        (part as { type?: unknown }).type === 'tool-result'
      ) {
        const record = part as Record<string, unknown>;
        const nextOutput = transformToolResultOutput(record.output, transform);
        if (nextOutput !== record.output) {
          partChanged = true;
          return { ...record, output: nextOutput };
        }
      }
      return part;
    });
    if (!partChanged) {
      return message;
    }
    changed = true;
    return { ...message, content: nextParts } as T;
  });
  return changed ? next : (messages as T[]);
}

/**
 * 对消息正文中的密钥值做占位替换
 *
 * string content 直接替换；数组 content 替换 part 的 text 字段，其余 part 原样保留。
 * 无任何命中时返回原引用（调用方可用引用判断是否发生变化）。
 *
 * @param messages 消息序列
 * @param secrets 密钥条目
 * @returns 替换后的消息序列
 */
export function redactModelMessages<T extends RedactableMessage>(
  messages: readonly T[],
  secrets: SecretEntry[],
): T[] {
  if (secrets.length === 0) {
    return messages as T[];
  }
  return transformModelMessages(messages, (text) => redactSecrets(text, secrets).text);
}
