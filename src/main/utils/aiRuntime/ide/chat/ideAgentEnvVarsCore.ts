/**
 * ideAgentEnvVarsCore — 智能体执行环境变量安全注入（纯函数）。
 * 危险键/内部前缀/超限项一律丢弃，空对象表示零注入。
 */

/** 环境变量键名合法性（POSIX 形态；非法键名直接丢弃） */
const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** 执行环境禁止注入的键（进程/加载器/内部通道类，防提权与内部覆盖篡改） */
const DENIED_ENV_KEYS: ReadonlySet<string> = new Set([
  'PATH',
  'PATHEXT',
  'COMSPEC',
  'SHELL',
  'BASH_ENV',
  'ENV',
  'NODE_OPTIONS',
  'NODE_PATH',
  'LD_PRELOAD',
  'LD_LIBRARY_PATH',
  'DYLD_INSERT_LIBRARIES',
  'DYLD_LIBRARY_PATH',
  'ELECTRON_RUN_AS_NODE',
]);

/** 执行环境禁止注入的前缀（内部覆盖与动态加载器类） */
const DENIED_ENV_PREFIXES: readonly string[] = ['YUNA_', 'ELECTRON_', 'LD_', 'DYLD_'];

/** 环境变量注入上限（最小暴露：键数量与单值长度封顶） */
const MAX_ENV_KEYS = 32;

/** 单个环境变量值最大长度 */
const MAX_ENV_VALUE_CHARS = 4096;

/**
 * 生成可注入工具执行环境的变量。
 * @param profile 携带 envVars 的智能体配置（可为空）
 * @returns 过滤后的环境变量；空对象表示零注入
 */
export function resolveIdeAgentEnvVars(
  profile: { envVars?: Record<string, string> } | null | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(profile?.envVars ?? {})) {
    if (Object.keys(out).length >= MAX_ENV_KEYS) {
      break;
    }
    const denied =
      !ENV_KEY_PATTERN.test(key) ||
      DENIED_ENV_KEYS.has(key) ||
      DENIED_ENV_PREFIXES.some((prefix) => key.startsWith(prefix));
    if (!denied) {
      out[key] = value.slice(0, MAX_ENV_VALUE_CHARS);
    }
  }
  return out;
}
