/** 失败归类：区分环境、转译与真实断言失败。 */
import type { FailureCategory } from './types';

/** 归类结果。 */
export interface ClassifiedFailure {
  /** 归类。 */
  category: FailureCategory;
  /** 原因标识。 */
  reason: string;
}

/** 转译类规则，按顺序匹配。 */
const TRANSPILE_RULES: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /SyntaxError:.*(?:Unexpected token|Unexpected identifier|Invalid or unexpected token)/i,
    reason: 'syntax-error',
  },
  { pattern: /Jest encountered an unexpected token/i, reason: 'unexpected-token' },
  {
    pattern:
      /Cannot use import statement outside a module|Must use import to load ES Module|ERR_REQUIRE_ESM|does not provide an export named/,
    reason: 'esm-interop',
  },
  { pattern: /\bTS\d{4,5}:/, reason: 'typescript-diagnostic' },
  {
    pattern: /Jest failed to parse a file|transform.*not (?:found|configured)/i,
    reason: 'transform-config',
  },
];

/** 环境类规则，按顺序匹配。 */
const ENVIRONMENT_RULES: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern:
      /Cannot find module ['"][^'"]*(?:better-sqlite3|node-pty|@lydell\/node-pty|sharp|canvas|onnxruntime|sqlite-vec|quickjs|tesseract)[^'"]*['"]/i,
    reason: 'native-dependency',
  },
  {
    pattern:
      /NODE_MODULE_VERSION|invalid ELF header|not a valid Win32 application|was compiled against a different Node/i,
    reason: 'native-abi',
  },
  {
    pattern: /\b(?:ENOENT|EACCES|EPERM|EISDIR|ENOTDIR|ENOSPC)\b/,
    reason: 'filesystem',
  },
  {
    pattern: /\b(?:ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND)\b|getaddrinfo/,
    reason: 'network',
  },
  {
    pattern: /Exceeded timeout of \d+ ms|Timeout - Async callback was not invoked/,
    reason: 'timeout',
  },
  {
    pattern: /No usable browser|browser executable.*not found|Chrome executable|Edge executable/i,
    reason: 'browser-missing',
  },
  {
    pattern: /Jest did not exit one second after|worker process has failed to exit gracefully/i,
    reason: 'open-handle',
  },
];

/** 归类单条失败信息。 */
export function classifyFailure(message: string): ClassifiedFailure {
  for (const rule of TRANSPILE_RULES) {
    if (rule.pattern.test(message)) {
      return { category: 'transpile', reason: rule.reason };
    }
  }
  for (const rule of ENVIRONMENT_RULES) {
    if (rule.pattern.test(message)) {
      return { category: 'environment', reason: rule.reason };
    }
  }
  return { category: 'true-failure', reason: 'assertion' };
}
