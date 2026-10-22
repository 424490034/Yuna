/**
 * 原生压缩支持的模型族与版本名录
 *
 * 原生压缩是按「模型族 + 修订版本」判定的能力，不能按厂商粗判：
 * 同一协议下不同世代的模型对压缩 beta 的支持度并不相同。
 */

/** 修订版本三元组（major.minor.patch），缺省分量为 0 */
export type NativeCompactionRevision = readonly [number, number, number];

/** 模型族与修订版本的解析结果 */
export interface NativeCompactionModelIdentity {
  /** 模型族标识 */
  family: string;
  /** 修订版本；标识符未携带版本时为 undefined */
  revision?: NativeCompactionRevision;
}

/** 单条模型名录规则 */
export interface NativeCompactionModelRule {
  /** 模型族标识 */
  family: string;
  /** 最低版本（含） */
  min: NativeCompactionRevision;
  /** 最高版本（不含）；缺省表示无上限 */
  max?: NativeCompactionRevision;
}

/** 可识别的 Claude 模型族（按标识符中出现的族名匹配） */
const CLAUDE_MODEL_FAMILIES: readonly string[] = ['fable', 'mythos', 'opus', 'sonnet', 'haiku'];

/**
 * Anthropic Messages 线路的模型名录
 *
 * 上界取 10：分隔符折叠的标识符（`claude-opus-45`）其版本被解析为整数 45，
 * 不加上界会被误判为新世代而放行；带上界后仅 10 以下的真实世代版本命中。
 */
export const ANTHROPIC_MESSAGES_MODEL_RULES: readonly NativeCompactionModelRule[] = [
  { family: 'fable', min: [5, 0, 0], max: [10, 0, 0] },
  { family: 'mythos', min: [5, 0, 0], max: [10, 0, 0] },
  { family: 'opus', min: [4, 6, 0], max: [10, 0, 0] },
  { family: 'sonnet', min: [4, 6, 0], max: [10, 0, 0] },
  { family: 'haiku', min: [5, 5, 0], max: [6, 0, 0] },
];

/** Bedrock Converse 线路的模型名录 */
export const BEDROCK_CONVERSE_MODEL_RULES: readonly NativeCompactionModelRule[] = [
  { family: 'haiku', min: [4, 5, 0], max: [4, 6, 0] },
  { family: 'haiku', min: [5, 5, 0], max: [5, 6, 0] },
  { family: 'sonnet', min: [5, 0, 0], max: [5, 1, 0] },
  { family: 'sonnet', min: [5, 5, 0], max: [5, 6, 0] },
  { family: 'opus', min: [4, 7, 0], max: [4, 9, 0] },
  { family: 'opus', min: [5, 0, 0], max: [5, 1, 0] },
  { family: 'opus', min: [5, 5, 0], max: [5, 6, 0] },
];

/** 显式登记的模型标识符（无法由族与版本推导） */
export const EXPLICIT_NATIVE_COMPACTION_MODEL_IDS: readonly string[] = ['claude-mythos-preview'];

/** 判断字符码是否为十进制数字 */
function isDigitCode(code: number): boolean {
  return code >= 48 && code <= 57;
}

/** 判断字符码是否为字母（用于识别尺寸类后缀，如 32b） */
function isLetterCode(code: number): boolean {
  return (code >= 97 && code <= 122) || (code >= 65 && code <= 90);
}

/** 判断字符码是否为标识符分隔符（- . _） */
function isSeparatorCode(code: number): boolean {
  return code === 45 || code === 46 || code === 95;
}

/** 去掉标识符末尾的路径前缀，只保留裸模型名 */
function bareModelId(modelId: string): string {
  const trimmed = modelId.trim().toLowerCase();
  const slash = trimmed.lastIndexOf('/');
  return slash === -1 ? trimmed : trimmed.slice(slash + 1);
}

/**
 * 从标识符尾部解析修订版本
 *
 * 最多三段，段间以 . 或 - 连接；数字后紧跟字母时视为尺寸类后缀而非版本。
 */
function parseRevisionPrefix(value: string): NativeCompactionRevision | undefined {
  const tail = value.replace(/^[-._]+/, '');
  const out: [number, number, number] = [0, 0, 0];
  let count = 0;
  let index = 0;
  while (count < 3) {
    const start = index;
    while (index < tail.length && isDigitCode(tail.charCodeAt(index))) {
      index++;
    }
    const trailing = index < tail.length ? tail.charCodeAt(index) : 0;
    if (isLetterCode(trailing)) {
      return count > 0 ? out : undefined;
    }
    if (index === start) {
      return count > 0 ? out : undefined;
    }
    const component = Number(tail.slice(start, index));
    if (component > 255) {
      return count > 0 ? out : undefined;
    }
    out[count] = component;
    count++;
    const separator = tail[index];
    if (separator === undefined) {
      break;
    }
    const next = tail.charCodeAt(index + 1);
    if ((separator !== '.' && separator !== '-') || Number.isNaN(next) || !isDigitCode(next)) {
      break;
    }
    index++;
  }
  return out;
}

/**
 * 解析模型标识符中的模型族与修订版本
 *
 * 族名两侧必须是分隔符或首尾，避免族名被更长单词误命中。
 */
export function parseNativeCompactionModelIdentity(
  modelId: string,
): NativeCompactionModelIdentity | undefined {
  const bare = bareModelId(modelId);
  if (!bare) {
    return undefined;
  }
  for (const family of CLAUDE_MODEL_FAMILIES) {
    let searchFrom = 0;
    while (searchFrom < bare.length) {
      const index = bare.indexOf(family, searchFrom);
      if (index < 0) {
        break;
      }
      const before = index > 0 ? bare.charCodeAt(index - 1) : 0;
      const after = bare.charCodeAt(index + family.length);
      const beforeOk = index === 0 || isSeparatorCode(before);
      const afterOk = Number.isNaN(after) || isSeparatorCode(after);
      if (beforeOk && afterOk) {
        const revision = parseRevisionPrefix(bare.slice(index + family.length));
        return revision ? { family, revision } : { family };
      }
      searchFrom = index + 1;
    }
  }
  return undefined;
}

/** 比较两个修订版本：负数表示 a 小于 b */
export function compareNativeCompactionRevision(
  a: NativeCompactionRevision,
  b: NativeCompactionRevision,
): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/**
 * 判断模型是否落在给定的原生压缩名录内
 *
 * 显式登记的标识符直接命中；其余按模型族与版本区间匹配。
 */
export function isModelInNativeCompactionAllowlist(
  modelId: string,
  rules: readonly NativeCompactionModelRule[],
): boolean {
  const bare = bareModelId(modelId);
  if (EXPLICIT_NATIVE_COMPACTION_MODEL_IDS.includes(bare)) {
    return true;
  }
  const identity = parseNativeCompactionModelIdentity(modelId);
  if (!identity || !identity.revision) {
    return false;
  }
  for (const rule of rules) {
    if (rule.family !== identity.family) {
      continue;
    }
    if (compareNativeCompactionRevision(identity.revision, rule.min) < 0) {
      continue;
    }
    if (rule.max && compareNativeCompactionRevision(identity.revision, rule.max) >= 0) {
      continue;
    }
    return true;
  }
  return false;
}
