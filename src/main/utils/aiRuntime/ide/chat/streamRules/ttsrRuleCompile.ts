/**
 * 流规则编译
 *
 * 把外部配置编译为可执行规则：非法正则只记录问题并跳过该模式，
 * 其余规则继续生效；白名单存在时仅名单内规则参与匹配。
 */
import { LinearRegExp } from '../../../../regex';
import type {
  CompiledTtsrStreamRule,
  CompiledTtsrStreamToolScope,
  TtsrRepeatPolicy,
  TtsrRuleCompileIssue,
  TtsrStreamAction,
  TtsrStreamRule,
  TtsrStreamSource,
  TtsrStreamToolScope,
} from './ttsrRuleTypes';
import { compileStreamPathGlob } from './ttsrToolScopeCore';

/** 合法来源集合 */
const VALID_SOURCES: ReadonlySet<string> = new Set(['text', 'thinking', 'tool']);

/** 合法动作集合 */
const VALID_ACTIONS: ReadonlySet<string> = new Set(['warn', 'interrupt', 'replace']);

/** 编译结果 */
export interface TtsrRuleCompileResult {
  /** 可执行规则 */
  rules: CompiledTtsrStreamRule[];
  /** 被跳过的异常规则问题 */
  issues: TtsrRuleCompileIssue[];
}

/** 判断是否合法来源 */
function isStreamSource(value: string): value is TtsrStreamSource {
  return VALID_SOURCES.has(value);
}

/** 判断是否合法动作 */
function isStreamAction(value: string): value is TtsrStreamAction {
  return VALID_ACTIONS.has(value);
}

/** 归一化作用域（缺省仅正文） */
function normalizeScopes(scope: TtsrStreamRule['scope']): ReadonlySet<TtsrStreamSource> {
  if (scope === undefined) {
    return new Set<TtsrStreamSource>(['text']);
  }
  const raw = typeof scope === 'string' ? [scope] : [...scope];
  const scopes = raw.filter(isStreamSource);
  return new Set(scopes.length > 0 ? scopes : ['text']);
}

/** 归一化工具细粒度作用域（工具名小写；路径 glob 预编译） */
function normalizeToolScopes(
  raw: readonly TtsrStreamToolScope[] | undefined,
): CompiledTtsrStreamToolScope[] {
  if (!raw || raw.length === 0) {
    return [];
  }
  const compiled: CompiledTtsrStreamToolScope[] = [];
  for (const scope of raw) {
    const tool = scope.tool?.trim().toLowerCase() || undefined;
    const glob = scope.glob?.trim() || undefined;
    const pathGlob = glob ? compileStreamPathGlob(glob) : undefined;
    if (!tool && !glob) {
      compiled.push({});
      continue;
    }
    compiled.push({
      ...(tool ? { tool } : {}),
      ...(glob ? { glob } : {}),
      ...(pathGlob ? { pathGlob } : {}),
    });
  }
  return compiled;
}

/** 归一化正则标志（自动补 g，移除不支持跨块保留的 y） */
function normalizeFlags(flags: string | undefined): string {
  const unique = [...new Set((flags ?? '').split(''))].join('');
  const withoutSticky = unique.replace(/y/g, '');
  return withoutSticky.includes('g') ? withoutSticky : `${withoutSticky}g`;
}

/** 归一化重复策略（缺省 once） */
function normalizeRepeat(repeat: TtsrRepeatPolicy | undefined): TtsrRepeatPolicy {
  if (repeat === 'always' || repeat === 'once') {
    return repeat;
  }
  if (typeof repeat === 'number' && Number.isFinite(repeat) && repeat >= 1) {
    return Math.floor(repeat);
  }
  return 'once';
}

/** 推断动作（缺省按 replacement 判定） */
function resolveAction(rule: TtsrStreamRule): TtsrStreamAction {
  if (rule.action !== undefined && isStreamAction(rule.action)) {
    return rule.action;
  }
  return rule.replacement !== undefined ? 'replace' : 'warn';
}

/** 前导 PCRE 风格内联旗标组（如 `(?m)` / `(?im)`） */
const INLINE_FLAG_PREFIX = /^\(\?([a-z]+)\)/;

/** 可翻译为原生正则旗标的内联旗标集合 */
const TRANSLATABLE_INLINE_FLAGS = /^[ims]+$/;

/** 合并旗标：去重、移除跨块保留不支持的 y、保证含 g */
function mergeRegexFlags(base: string, extra: string): string {
  const merged = new Set((base + extra).split(''));
  merged.delete('y');
  if (!merged.has('g')) {
    merged.add('g');
  }
  return [...merged].join('');
}

/**
 * 翻译前导内联旗标为原生旗标并把旗标组从模式中剥离。
 * 不可翻译的内联组原样保留，交由线性引擎显式拒绝（不静默降级）。
 */
function translateInlineFlags(pattern: string): { source: string; flags: string } {
  const match = INLINE_FLAG_PREFIX.exec(pattern);
  if (match && TRANSLATABLE_INLINE_FLAGS.test(match[1])) {
    return { source: pattern.slice(match[0].length), flags: match[1] };
  }
  return { source: pattern, flags: '' };
}

/** 估算模式最大跨度（用于跨块扫描回退窗口） */
function estimateMaxPatternChars(pattern: string): number {
  return Math.min(512, Math.max(16, pattern.length * 2));
}

/** 归一化正则模式清单 */
function normalizePatterns(rule: TtsrStreamRule): string[] {
  if (rule.pattern === undefined) {
    return [];
  }
  const raw = typeof rule.pattern === 'string' ? [rule.pattern] : [...rule.pattern];
  return raw.map((item) => item.trim()).filter((item) => item.length > 0);
}

/** 归一化结构模式清单 */
function normalizeAstPatterns(rule: TtsrStreamRule): string[] {
  if (rule.astCondition === undefined) {
    return [];
  }
  const raw =
    typeof rule.astCondition === 'string' ? [rule.astCondition] : [...rule.astCondition];
  return raw.map((item) => item.trim()).filter((item) => item.length > 0);
}

/**
 * 编译单条规则
 *
 * @param rule 原始规则
 * @returns 可执行规则与问题清单
 */
export function compileTtsrRule(rule: TtsrStreamRule): {
  compiled?: CompiledTtsrStreamRule;
  issues: TtsrRuleCompileIssue[];
} {
  if (rule.enabled === false) {
    return { issues: [] };
  }
  const patterns = normalizePatterns(rule);
  const astPatterns = normalizeAstPatterns(rule);
  const question = rule.question?.trim();
  if (patterns.length === 0 && astPatterns.length === 0 && !question) {
    return {
      issues: [{ ruleName: rule.name, pattern: '', reason: '规则缺少有效模式或判官问题' }],
    };
  }
  const baseFlags = normalizeFlags(rule.flags);
  // info 有效旗标随各模式前导内联旗标累积（同一规则内旗标取并集；内置规则均为单模式无冲突）
  let flags = baseFlags;
  const validPatterns: string[] = [];
  const issues: TtsrRuleCompileIssue[] = [];
  for (const pattern of patterns) {
    const translated = translateInlineFlags(pattern);
    const patternFlags = mergeRegexFlags(baseFlags, translated.flags);
    try {
      // info 编译校验：环视语法回退原生匹配（输入有界），其余不可线性化语法在此拒绝
      new LinearRegExp(translated.source, patternFlags);
      validPatterns.push(translated.source);
      flags = mergeRegexFlags(flags, translated.flags);
    } catch (error) {
      issues.push({
        ruleName: rule.name,
        pattern,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }
  if (validPatterns.length === 0 && astPatterns.length === 0 && !question) {
    return { issues };
  }
  const toolScopes = normalizeToolScopes(rule.toolScopes);
  const baseScopes = normalizeScopes(rule.scope);
  // info 工具细粒度作用域存在时自动纳入 tool 源
  const scopes =
    toolScopes.length > 0 ? new Set<TtsrStreamSource>([...baseScopes, 'tool']) : baseScopes;
  return {
    compiled: {
      name: rule.name,
      patterns: validPatterns,
      flags,
      astPatterns,
      ...(question ? { question } : {}),
      action: resolveAction(rule),
      scopes,
      toolScopes,
      ...(rule.correction?.trim() ? { correction: rule.correction.trim() } : {}),
      ...(rule.replacement !== undefined ? { replacement: rule.replacement } : {}),
      repeat: normalizeRepeat(rule.repeat),
      maxPatternChars:
        validPatterns.length > 0
          ? Math.max(...validPatterns.map(estimateMaxPatternChars))
          : 0,
    },
    issues,
  };
}

/**
 * 批量编译规则并应用白名单
 *
 * @param input 规则清单与可选白名单
 * @returns 可执行规则与问题清单
 */
export function compileTtsrRules(input: {
  rules: readonly TtsrStreamRule[];
  allowRules?: readonly string[];
}): TtsrRuleCompileResult {
  const allow =
    input.allowRules === undefined ? undefined : new Set(input.allowRules.map((name) => name.trim()));
  const rules: CompiledTtsrStreamRule[] = [];
  const issues: TtsrRuleCompileIssue[] = [];
  const seen = new Set<string>();
  for (const rule of input.rules) {
    const name = rule.name.trim();
    if (name.length === 0 || seen.has(name) || (allow !== undefined && !allow.has(name))) {
      continue;
    }
    seen.add(name);
    const result = compileTtsrRule({ ...rule, name });
    issues.push(...result.issues);
    if (result.compiled) {
      rules.push(result.compiled);
    }
  }
  return { rules, issues };
}

/** 为单条流克隆规则正则实例（避免并发流共享 lastIndex） */
export function cloneRuleRegexes(rule: CompiledTtsrStreamRule): RegExp[] {
  return rule.patterns.map((pattern) => new LinearRegExp(pattern, rule.flags));
}
