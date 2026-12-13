import { createHash } from 'node:crypto';

// 允许 Python 子进程额外继承的环境变量白名单
export interface EnvPassthrough {
  // 精确变量名
  names?: readonly string[];
  // 变量名前缀，空白项忽略
  prefixes?: readonly string[];
}

// 默认允许的基础环境变量
const DEFAULT_ENV_ALLOWLIST = new Set([
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'LC_MESSAGES',
  'TERM',
  'TERM_PROGRAM',
  'TERM_PROGRAM_VERSION',
  'TMPDIR',
  'TEMP',
  'TMP',
  'XDG_CACHE_HOME',
  'XDG_CONFIG_HOME',
  'XDG_DATA_HOME',
  'XDG_RUNTIME_DIR',
  'SSH_AUTH_SOCK',
  'SSH_AGENT_PID',
  'CONDA_PREFIX',
  'CONDA_DEFAULT_ENV',
  'VIRTUAL_ENV',
  'PYTHONPATH',
  'LD_LIBRARY_PATH',
]);

// Windows 平台额外允许的环境变量
const WINDOWS_ENV_ALLOWLIST = new Set([
  'APPDATA',
  'COMPUTERNAME',
  'COMSPEC',
  'HOMEDRIVE',
  'HOMEPATH',
  'LOCALAPPDATA',
  'NUMBER_OF_PROCESSORS',
  'OS',
  'PATH',
  'PATHEXT',
  'PROCESSOR_ARCHITECTURE',
  'PROCESSOR_IDENTIFIER',
  'PROGRAMDATA',
  'PROGRAMFILES',
  'PROGRAMFILES(X86)',
  'PROGRAMW6432',
  'SESSIONNAME',
  'SYSTEMDRIVE',
  'SYSTEMROOT',
  'TEMP',
  'TMP',
  'USERDOMAIN',
  'USERDOMAIN_ROAMINGPROFILE',
  'USERPROFILE',
  'USERNAME',
  'WINDIR',
]);

// 已知 provider 密钥变量名，始终阻断
const PROVIDER_ENV_DENYLIST = new Set([
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'GOOGLE_API_KEY',
  'GEMINI_API_KEY',
  'OPENROUTER_API_KEY',
  'PERPLEXITY_API_KEY',
  'PERPLEXITY_COOKIES',
  'EXA_API_KEY',
  'AZURE_OPENAI_API_KEY',
  'MISTRAL_API_KEY',
  'DEEPSEEK_API_KEY',
]);

// 敏感变量名模式：apiKey/api_key/token/secret 等，始终阻断
const SENSITIVE_ENV_PATTERN =
  /(^|[_-])(token|secret|password|passwd|credential|credentials|authorization|cookie|apikey)([_-]|$)|api[_-]?key/i;

// 默认允许的变量名前缀
const DEFAULT_ALLOW_PREFIXES = ['LC_', 'XDG_'];

// Windows 下环境变量名大小写不敏感
const CASE_INSENSITIVE_ENV = process.platform === 'win32';

// 合并基础与平台允许集合
const BASE_ENV_ALLOWLIST = new Set([...DEFAULT_ENV_ALLOWLIST, ...WINDOWS_ENV_ALLOWLIST]);

// 归一化后的基础允许集合
const NORMALIZED_ALLOWLIST = new Set(
  Array.from(BASE_ENV_ALLOWLIST, (key) => (CASE_INSENSITIVE_ENV ? key.toUpperCase() : key)),
);

// 归一化后的 provider 密钥集合
const NORMALIZED_DENYLIST = new Set(
  Array.from(PROVIDER_ENV_DENYLIST, (key) => (CASE_INSENSITIVE_ENV ? key.toUpperCase() : key)),
);

// 归一化后的默认允许前缀
const NORMALIZED_ALLOW_PREFIXES = CASE_INSENSITIVE_ENV
  ? DEFAULT_ALLOW_PREFIXES.map((prefix) => prefix.toUpperCase())
  : DEFAULT_ALLOW_PREFIXES;

// 归一化环境变量键
function normalizeEnvKey(key: string): string {
  return CASE_INSENSITIVE_ENV ? key.toUpperCase() : key;
}

// 归一化白名单条目，去空白并保留有效项
function normalizeEntries(entries: readonly string[] | undefined): string[] {
  // 归一化后的条目
  const normalized: string[] = [];
  for (const entry of entries ?? []) {
    // 去空白后的条目
    const trimmed = entry.trim();
    if (trimmed !== '') {
      normalized.push(normalizeEnvKey(trimmed));
    }
  }
  return normalized;
}

// 判断变量名是否属于敏感密钥，始终阻断且不受白名单影响
export function isSensitiveEnvKey(key: string): boolean {
  // 去空白后的变量名
  const trimmed = key.trim();
  if (NORMALIZED_DENYLIST.has(normalizeEnvKey(trimmed))) {
    return true;
  }
  return SENSITIVE_ENV_PATTERN.test(trimmed);
}

// 过滤基础环境：仅保留安全变量、默认前缀与用户透传项，敏感密钥恒阻断
export function filterEnv(
  env: NodeJS.ProcessEnv,
  passthrough?: EnvPassthrough,
): NodeJS.ProcessEnv {
  // 用户透传的精确变量名
  const extraNames = new Set(normalizeEntries(passthrough?.names));
  // 用户透传的变量名前缀
  const extraPrefixes = normalizeEntries(passthrough?.prefixes);
  // 过滤后的环境
  const filtered: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined || isSensitiveEnvKey(key)) {
      continue;
    }
    // 归一化后的变量名
    const normalizedKey = normalizeEnvKey(key);
    if (NORMALIZED_ALLOWLIST.has(normalizedKey)) {
      // PATH 统一写回大写字面量，避免 Windows 出现重复键
      const destKey = normalizedKey === 'PATH' ? 'PATH' : key;
      filtered[destKey] = value;
      continue;
    }
    if (
      extraNames.has(normalizedKey) ||
      NORMALIZED_ALLOW_PREFIXES.some((prefix) => normalizedKey.startsWith(prefix)) ||
      extraPrefixes.some((prefix) => normalizedKey.startsWith(prefix))
    ) {
      filtered[key] = value;
    }
  }
  return filtered;
}

// 仅过滤敏感键，用于调用方显式注入的环境，保留其透传意图
export function filterSensitiveEnv(env?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  // 过滤后的环境
  const filtered: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(env ?? {})) {
    if (value === undefined || isSensitiveEnvKey(key)) {
      continue;
    }
    filtered[key] = value;
  }
  return filtered;
}

// 计算透传环境的稳定摘要，作为解释器可用性缓存键片段
export function envPassthroughKey(
  passthrough?: EnvPassthrough,
  baseEnv?: NodeJS.ProcessEnv,
): string {
  // 按白名单过滤后的环境
  const filtered = filterEnv(baseEnv ?? {}, passthrough);
  // 排序后的键值条目，避免顺序影响摘要
  const entries = Object.keys(filtered)
    .sort()
    .map((key) => `${key}=${filtered[key] ?? ''}`);
  return createHash('sha256').update(entries.join('\0')).digest('hex').slice(0, 16);
}
