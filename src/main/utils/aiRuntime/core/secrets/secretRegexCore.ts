/**
 * 密钥正则规则编译核心
 *
 * 口径：
 * - 正则规则默认以 v（unicodeSets）编译，运行时或引擎不支持时安全回退到 u；
 * - u 仍不可用时再回退到无 unicode 模式，全部失败返回 null，由调用方跳过该规则；
 * - 命中替换文本缺省按模式生成稳定占位，规则可显式覆盖。
 */

/** 正则规则命中处理模式 */
export type SecretRegexMode = 'obfuscate' | 'replace';

/** 密钥正则规则描述 */
export interface SecretRegexSpec {
  /** 正则源（JS 语法） */
  pattern: string;
  /** 原始 flags（可含 v/u/g/i/m/s） */
  flags?: string;
  /** 命中替换文本（缺省按模式生成） */
  replacement?: string;
  /** 命中处理模式（缺省 obfuscate） */
  mode?: SecretRegexMode;
}

/** 正则编译选项 */
export interface CompileSecretRegexOptions {
  /** 覆盖 unicodeSets 能力探测（供测试模拟不支持） */
  supportsUnicodeSets?: boolean;
}

/** 正则编译结果 */
export interface CompiledSecretRegex {
  /** 生效正则（恒含 g） */
  regex: RegExp;
  /** 是否采用 v（unicodeSets） */
  unicodeSets: boolean;
}

/** unicodeSets 能力探测缓存（进程内只测一次） */
let unicodeSetsSupport: boolean | undefined;

/**
 * 探测当前运行时是否支持 v（unicodeSets）flag。
 * @returns 支持为 true
 */
export function detectUnicodeSetsSupport(): boolean {
  if (unicodeSetsSupport !== undefined) {
    return unicodeSetsSupport;
  }
  try {
    // info 仅探测编译，不执行匹配
    const probe = new RegExp('', 'v');
    unicodeSetsSupport = probe instanceof RegExp;
  } catch {
    unicodeSetsSupport = false;
  }
  return unicodeSetsSupport;
}

/** 归一化 flag：剔除 v/u/g/y，保留其余语义 flag */
function normalizeBaseFlags(raw: string): string {
  return raw.replace(/[vugy]/g, '');
}

/**
 * 编译密钥正则规则。
 * @param spec 正则规则
 * @param options 编译选项
 * @returns 编译结果；无法编译时为 null
 */
export function compileSecretRegex(
  spec: SecretRegexSpec,
  options: CompileSecretRegexOptions = {},
): CompiledSecretRegex | null {
  const pattern = typeof spec.pattern === 'string' ? spec.pattern : '';
  if (pattern.length === 0) {
    return null;
  }
  const rawFlags = typeof spec.flags === 'string' ? spec.flags : 'v';
  // info 显式 u（且未声明 v）时优先 u，否则默认优先 v
  const preferUnicodeOnly = rawFlags.includes('u') && !rawFlags.includes('v');
  const base = normalizeBaseFlags(rawFlags);
  const supportsV = options.supportsUnicodeSets ?? detectUnicodeSetsSupport();
  const candidates: Array<{ flags: string; unicodeSets: boolean }> = [];
  if (preferUnicodeOnly) {
    candidates.push({ flags: `u${base}g`, unicodeSets: false });
    if (supportsV) {
      candidates.push({ flags: `v${base}g`, unicodeSets: true });
    }
  } else {
    if (supportsV) {
      candidates.push({ flags: `v${base}g`, unicodeSets: true });
    }
    candidates.push({ flags: `u${base}g`, unicodeSets: false });
  }
  candidates.push({ flags: `${base}g`, unicodeSets: false });
  // info 去重后逐个尝试，首个可编译者生效
  const tried = new Set<string>();
  for (const candidate of candidates) {
    if (tried.has(candidate.flags)) {
      continue;
    }
    tried.add(candidate.flags);
    try {
      return { regex: new RegExp(pattern, candidate.flags), unicodeSets: candidate.unicodeSets };
    } catch {
      // info 该 flag 组合不可编译，继续回退
    }
  }
  return null;
}

/** 清洗占位标签：仅保留小写字母、数字与连字符 */
function sanitizeRegexLabel(name: string): string {
  const label = name.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  return label || 'secret';
}

/**
 * 生成正则命中的替换文本。
 * @param spec 正则规则
 * @param name 规则名称
 * @returns 替换文本
 */
export function secretRegexReplacement(spec: SecretRegexSpec, name: string): string {
  if (typeof spec.replacement === 'string') {
    return spec.replacement;
  }
  const label = sanitizeRegexLabel(name);
  return spec.mode === 'replace' ? `[REDACTED:${label}]` : `<secret:${label}>`;
}

/**
 * 生成正则规则去重签名（含 pattern、flags 与替换语义）。
 * @param spec 正则规则
 * @returns 稳定签名
 */
export function secretRegexSignature(spec: SecretRegexSpec): string {
  return [
    '\\u0000regex',
    spec.flags ?? 'v',
    spec.mode ?? 'obfuscate',
    spec.replacement ?? '',
    spec.pattern,
  ].join('\\u0001');
}
