/**
 * ttsrManager — TTSR 条件规则运行时匹配管理器（#29）
 *
 * 口径（蓝本 capability/rule-buckets.ts 分流 + export/ttsr.ts 条件匹配运行时的项目形态）：
 * - 注册面：addRule 编译 condition 正则、归集 scope 域与全局路径 globs；
 *   enabled=false、无任何条件字段、scope 全域不可达、全条件非法时拒绝注册；
 * - 匹配面：checkDelta 增量拼接流缓冲、checkSnapshot 快照替换缓冲，
 *   scope 域判定（text/thinking/tool[:name(path)]）→ 全局路径 globs 门 → 条件正则；
 * - 重复门控：markInjected 记录注入轮次，repeatMode（once/after-gap/always）+ repeatGap
 *   控制再触发窗口（规则级 repeatMode 优先于全局）；
 * - 判定式规则（question）：永不流中命中，judgedCandidates 在产出完成后给出候选
 *   （带 condition/astCondition 时先过廉价预过滤），claim 领取防并发重复；
 *   本项目无判定模型运行时，候选消费由上层会话面决定，此处仅提供候选与领取语义；
 * - 快照替换：replaceRules 原子替换注册集，保留仍在名单内的注入状态，重置流缓冲。
 *
 * 裁剪说明（与蓝本的等价边界）：ast-grep native 匹配与 judge 模型请求不移植
 * （依赖宿主私有能力）；astCondition 条件保留注册与 hasRules 观测，不产生流匹配行为。
 * 零运行时依赖，供 ruleBuckets 分流面与会话面共享。
 */

import type { Rule } from '../../prompt/ruleTypes';

/** TTSR 匹配流来源（正文 / 思考 / 工具参数流） */
export type TtsrMatchSource = 'text' | 'thinking' | 'tool';

/** 一次流匹配的上下文（来源 + 工具名 + 候选文件路径 + 缓冲隔离键） */
export interface TtsrMatchContext {
  /** 流来源 */
  source: TtsrMatchSource;
  /** 工具名（tool 流用，如 edit/write） */
  toolName?: string;
  /** 候选文件路径（tool 流与全局路径 globs 判定用） */
  filePaths?: string[];
  /** 缓冲隔离键（如工具调用 id；缺省按来源/工具派生） */
  streamKey?: string;
}

/** 流匹配选项（final=true 时对全缓冲做终判，false 时可延迟跨行条件的重扫） */
export interface TtsrCheckOptions {
  /** 是否终判（缺省：checkDelta=false / checkSnapshot=true） */
  final?: boolean;
}

/** TTSR 全局设置（缺省字段取缺省值） */
export interface TtsrSettingsInput {
  /** TTSR 总开关（false 时全部规则拒绝注册且不产生匹配） */
  enabled: boolean;
  /** 全局重复模式（规则级 repeatMode 优先） */
  repeatMode?: 'once' | 'after-gap' | 'always';
  /** after-gap 模式的轮距下限 */
  repeatGap?: number;
  /** 全局 disabledRules（注册面拒绝名单，先于分桶判定；由消费方传入分桶更高效，此处兜底） */
  disabledRules?: readonly string[];
  /** builtin-defaults provider 规则开关（false 时该 provider 规则拒绝注册） */
  builtinRules?: boolean;
}

/** 全局设置缺省值 */
const DEFAULT_TTSR_SETTINGS: Required<Pick<TtsrSettingsInput, 'repeatMode' | 'repeatGap'>> & TtsrSettingsInput = {
  enabled: true,
  repeatMode: 'once',
  repeatGap: 10,
};

/** 规则条件编译缓存条目 */
interface TtsrEntry {
  /** 原始规则 */
  rule: Rule;
  /** 编译后的条件正则（非法条件已剔除） */
  conditions: RegExp[];
  /** ast-grep 模式串（本项目不产生运行时匹配，仅保留注册与观测） */
  astConditions: string[];
  /** 判定式问题（非空 → 不参与流匹配，仅走 judgedCandidates） */
  question?: string;
  /** scope 域解析结果 */
  allowText: boolean;
  /** scope 域解析结果（thinking） */
  allowThinking: boolean;
  /** scope 域解析结果（任意工具流） */
  allowAnyTool: boolean;
  /** scope 域解析结果（工具+路径细粒度） */
  toolScopes: TtsrToolScope[];
  /** 全局路径 globs（规则 globs 字段；命中任一路径即放行） */
  globalPathGlobs: RegExp[] | undefined;
}

/** 工具细粒度 scope（工具名 + 路径 glob） */
interface TtsrToolScope {
  /** 工具名（小写；undefined 表示不限工具） */
  toolName?: string;
  /** 路径 glob 编译产物（非法模式为 undefined） */
  pathGlob?: RegExp;
  /** 路径 glob 原文 */
  pathPattern?: string;
}

/** 注入记录（上次注入时的轮次序号） */
interface InjectionRecord {
  /** 上次注入的轮次序号 */
  lastInjectedAt: number;
}

/** glob 编译为正则（`*` 跨段 `.*`、`?` 单字符；非法返回 null） */
function compileGlob(pattern: string): RegExp | null {
  try {
    return new RegExp(
      `^${pattern
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*')
        .replace(/\?/g, '[^/]')}$`,
      'i',
    );
  } catch {
    return null;
  }
}

/** 路径归一（反斜杠转正斜杠） */
function normalizePath(value: string): string {
  return value.replaceAll('\\', '/');
}

/** 单个 glob 是否命中候选路径集（整路径与 basename 双形态尝试） */
function matchesGlobPaths(glob: RegExp, filePaths: string[] | undefined): boolean {
  if (!filePaths || filePaths.length === 0) {
    return false;
  }
  for (const raw of filePaths) {
    const normalized = normalizePath(raw);
    if (glob.test(normalized)) {
      return true;
    }
    const slashIndex = normalized.lastIndexOf('/');
    const basename = slashIndex === -1 ? normalized : normalized.slice(slashIndex + 1);
    if (basename !== normalized && glob.test(basename)) {
      return true;
    }
  }
  return false;
}

/** 解析 PCRE 风格前导内联旗标（如 (?i)）为原生 RegExp 旗标；非可翻译形态原样返回 */
function compileRuleCondition(pattern: string): RegExp {
  const inline = /^\(\?([a-z]+)\)/.exec(pattern);
  if (inline && /^[ims]+$/.test(inline[1])) {
    const flags = Array.from(new Set(inline[1])).join('');
    return new RegExp(pattern.slice(inline[0].length), flags);
  }
  return new RegExp(pattern);
}

/** scope token 解析：tool[:name](path) / tool / toolcall / text / thinking */
function parseToolScopeToken(token: string): TtsrToolScope | { anyTool: true } | undefined {
  const match = /^(?:(?<prefix>tool)(?::(?<tool>[a-z0-9_-]+))?|(?<bare>[a-z0-9_-]+))(?:\((?<path>[^)]+)\))?$/i.exec(
    token,
  );
  if (!match) {
    return undefined;
  }
  const groups = match.groups;
  const hasToolPrefix = groups?.prefix !== undefined;
  const toolName = (groups?.tool ?? (hasToolPrefix ? undefined : groups?.bare))?.trim().toLowerCase();
  const pathPattern = groups?.path?.trim();
  if (!pathPattern) {
    if (!toolName) {
      return undefined;
    }
    return hasToolPrefix ? { anyTool: true } : { toolName };
  }
  // info 非法路径模式编译为 null：不携带 glob（仅按工具名匹配），保留原文供观测
  const pathGlob = compileGlob(pathPattern);
  return {
    toolName,
    pathPattern,
    ...(pathGlob ? { pathGlob } : {}),
  };
}

/**
 * 创建 TTSR 条件规则管理器（工程形态工厂，便于测试注入与多会话隔离）
 */
export function createTtsrManager(settings?: TtsrSettingsInput | (() => TtsrSettingsInput)): {
  /** 注册单条条件规则 */
  addRule: (rule: Rule) => boolean;
  /** 快照整体替换注册集，返回已注册规则名集合 */
  replaceRules: (rules: readonly Rule[]) => Set<string>;
  /** 流增量检查 */
  checkDelta: (delta: string, context: TtsrMatchContext, options?: TtsrCheckOptions) => Rule[];
  /** 流快照检查（替换缓冲） */
  checkSnapshot: (snapshot: string, context: TtsrMatchContext, options?: TtsrCheckOptions) => Rule[];
  /** 判定式候选（产出完成后询问判定式规则） */
  judgedCandidates: (content: string, context: TtsrMatchContext) => Promise<
    Array<{ rule: Rule; question: string }>
  >;
  /** 领取判定式命中（防并发重复投递） */
  claim: (rules: readonly Rule[]) => Rule[];
  /** 标记规则已注入 */
  markInjected: (rules: readonly Rule[]) => void;
  /** 按名标记已注入（deliveryTurn 缺省取当前轮次） */
  markInjectedByNames: (ruleNames: readonly string[], deliveryTurn?: number) => void;
  /** 已注入规则名清单（持久化观测） */
  getInjectedRuleNames: () => string[];
  /** 从持久化恢复注入状态 */
  restoreInjected: (ruleNames: readonly string[]) => void;
  /** 重置全部流缓冲（轮次边界调用） */
  resetBuffer: () => void;
  /** 清理单条流缓冲 */
  clearStream: (streamKey: string) => void;
  /** 是否有已注册规则 */
  hasRules: () => boolean;
  /** 当前注册规则列表（注册序） */
  getRules: () => Rule[];
  /** 轮次计数递增（轮末调用） */
  incrementMessageCount: () => void;
  /** 当前轮次计数 */
  getMessageCount: () => number;
  /** 当前生效设置 */
  getSettings: () => TtsrSettingsInput;
} {
  // info 函数设置源每次读取；快照设置源固定
  const readSettings = (): TtsrSettingsInput => {
    if (typeof settings === 'function') {
      return settings();
    }
    if (settings === undefined) {
      return DEFAULT_TTSR_SETTINGS;
    }
    return { ...DEFAULT_TTSR_SETTINGS, ...settings };
  };
  /** 注册表（规则名 → 条目） */
  const rules = new Map<string, TtsrEntry>();
  /** 注入记录（规则名 → 上次注入轮次） */
  const injectionRecords = new Map<string, InjectionRecord>();
  /** 流缓冲（缓冲键 → 累计文本） */
  const buffers = new Map<string, string>();
  /** 当前轮次计数 */
  let messageCount = 0;
  /** 是否存在可匹配 text 流的规则（快速短路） */
  let canMatchText = false;
  /** 是否存在可匹配 thinking 流的规则 */
  let canMatchThinking = false;

  /** 解析 scope 域（token 列表 → 四类布尔/列表；非法 token 剔除不抛出） */
  const buildScope = (
    rule: Rule,
  ): Pick<TtsrEntry, 'allowText' | 'allowThinking' | 'allowAnyTool' | 'toolScopes'> => {
    if (!rule.scope || rule.scope.length === 0) {
      return { allowText: true, allowThinking: false, allowAnyTool: true, toolScopes: [] };
    }
    const scope = { allowText: false, allowThinking: false, allowAnyTool: false, toolScopes: [] as TtsrToolScope[] };
    for (const rawToken of rule.scope) {
      const token = rawToken.trim();
      if (token.length === 0) {
        continue;
      }
      const normalizedToken = token.toLowerCase();
      if (normalizedToken === 'text') {
        scope.allowText = true;
        continue;
      }
      if (normalizedToken === 'thinking') {
        scope.allowThinking = true;
        continue;
      }
      if (normalizedToken === 'tool' || normalizedToken === 'toolcall') {
        scope.allowAnyTool = true;
        continue;
      }
      const parsed = parseToolScopeToken(token);
      if (!parsed) {
        continue;
      }
      if ('anyTool' in parsed) {
        scope.allowAnyTool = true;
        continue;
      }
      if (!parsed.toolName && !parsed.pathGlob) {
        scope.allowAnyTool = true;
        continue;
      }
      scope.toolScopes.push(parsed);
    }
    return scope;
  };

  /** scope 域是否至少有一条可达通道 */
  const hasReachableScope = (scope: Pick<TtsrEntry, 'allowText' | 'allowThinking' | 'allowAnyTool' | 'toolScopes'>): boolean =>
    scope.allowText || scope.allowThinking || scope.allowAnyTool || scope.toolScopes.length > 0;

  /** 编译全局路径 globs（规则 globs 字段） */
  const compileGlobalPathGlobs = (globs: string[] | undefined): RegExp[] | undefined => {
    if (!globs || globs.length === 0) {
      return undefined;
    }
    const compiled = globs
      .map((glob) => glob.trim())
      .filter((glob) => glob.length > 0)
      .map(compileGlob)
      .filter((glob): glob is RegExp => glob !== null);
    return compiled.length > 0 ? compiled : undefined;
  };

  /** 判定规则当前是否可再触发（规则级 repeatMode 优先；once/after-gap/always 三态） */
  const canTrigger = (entry: TtsrEntry): boolean => {
    const current = readSettings();
    const record = injectionRecords.get(entry.rule.name);
    if (!record) {
      return true;
    }
    const repeatMode = entry.rule.repeatMode ?? current.repeatMode ?? 'once';
    if (repeatMode === 'once') {
      return false;
    }
    // info always 的最小轮距为 1（注入轮不能自我再触发）；after-gap 用全局 repeatGap
    const repeatGap = repeatMode === 'always' ? 1 : current.repeatGap ?? 10;
    return messageCount - record.lastInjectedAt >= repeatGap;
  };

  /** 缓冲键派生：优先显式 streamKey，其次按来源/工具 */
  const bufferKey = (context: TtsrMatchContext): string => {
    if (context.streamKey && context.streamKey.trim().length > 0) {
      return context.streamKey;
    }
    if (context.source !== 'tool') {
      return context.source;
    }
    const toolName = context.toolName?.trim().toLowerCase();
    return toolName ? `tool:${toolName}` : 'tool';
  };

  /** 注册单条条件规则 */
  const addRule = (rule: Rule): boolean => {
    const current = readSettings();
    if (!current.enabled) {
      return false;
    }
    if (rules.has(rule.name)) {
      return false;
    }
    if (current.disabledRules?.includes(rule.name)) {
      return false;
    }
    if (current.builtinRules === false && rule._source?.provider === 'builtin-defaults') {
      return false;
    }
    // info 条件编译：非法正则跳过该条件不抛出
    const conditions: RegExp[] = [];
    for (const pattern of rule.condition ?? []) {
      try {
        conditions.push(compileRuleCondition(pattern));
      } catch {
        // info 非法条件剔除（观测可经 logger 扩展；此处静默与蓝本一致）
      }
    }
    const astConditions = (rule.astCondition ?? []).map((pattern) => pattern.trim()).filter((p) => p.length > 0);
    const question = rule.question?.trim() || undefined;
    if (conditions.length === 0 && astConditions.length === 0 && !question) {
      return false;
    }
    const scope = buildScope(rule);
    if (!hasReachableScope(scope)) {
      return false;
    }
    rules.set(rule.name, {
      rule,
      conditions,
      astConditions,
      question,
      ...scope,
      globalPathGlobs: compileGlobalPathGlobs(rule.globs),
    });
    if (question) {
      // info question 规则不参与流匹配开关位
    } else {
      if (scope.allowText) {
        canMatchText = true;
      }
      if (scope.allowThinking) {
        canMatchThinking = true;
      }
    }
    return true;
  };

  /** 流缓冲取用（无则建空串） */
  const streamBuffer = (context: TtsrMatchContext): string => buffers.get(bufferKey(context)) ?? '';

  /** scope 域判定：来源在域内即放行 */
  const matchesScope = (entry: TtsrEntry, context: TtsrMatchContext): boolean => {
    if (context.source === 'text') {
      return entry.allowText;
    }
    if (context.source === 'thinking') {
      return entry.allowThinking;
    }
    if (entry.allowAnyTool) {
      return true;
    }
    const toolName = context.toolName?.trim().toLowerCase();
    for (const toolScope of entry.toolScopes) {
      if (toolScope.toolName && toolScope.toolName !== toolName) {
        continue;
      }
      if (toolScope.pathGlob && !matchesGlobPaths(toolScope.pathGlob, context.filePaths)) {
        continue;
      }
      return true;
    }
    return false;
  };

  /** 全局路径 globs 门（无 globs 恒放行） */
  const matchesGlobalPaths = (entry: TtsrEntry, context: TtsrMatchContext): boolean => {
    if (!entry.globalPathGlobs || entry.globalPathGlobs.length === 0) {
      return true;
    }
    return entry.globalPathGlobs.some((glob) => matchesGlobPaths(glob, context.filePaths));
  };

  /** 判定式候选廉价预过滤：question 规则附带 condition/astCondition 时先过滤 */
  const passesPrefilter = (entry: TtsrEntry, content: string): boolean => {
    if (entry.conditions.length === 0 && entry.astConditions.length === 0) {
      return true;
    }
    return entry.conditions.some((condition) => {
      condition.lastIndex = 0;
      return condition.test(content);
    });
  };

  /** 缓冲匹配：遍历注册集，可触发且 scope/路径门放行且条件命中即收集 */
  const matchBuffer = (text: string, context: TtsrMatchContext, final: boolean): Rule[] => {
    if (!readSettings().enabled) {
      return [];
    }
    const matches: Rule[] = [];
    for (const entry of rules.values()) {
      if (entry.question || !canTrigger(entry)) {
        continue;
      }
      if (!matchesScope(entry, context)) {
        continue;
      }
      if (!matchesGlobalPaths(entry, context)) {
        continue;
      }
      const hit = final
        ? entry.conditions.some((condition) => {
            condition.lastIndex = 0;
            return condition.test(text);
          })
        : entry.conditions.some((condition) => condition.test(text));
      if (!hit) {
        continue;
      }
      matches.push(entry.rule);
    }
    return matches;
  };

  /** 流增量检查 */
  const checkDelta = (delta: string, context: TtsrMatchContext, options?: TtsrCheckOptions): Rule[] => {
    if (context.source === 'text' && !canMatchText) {
      return [];
    }
    if (context.source === 'thinking' && !canMatchThinking) {
      return [];
    }
    const key = bufferKey(context);
    const next = streamBuffer(context) + delta;
    buffers.set(key, next);
    return matchBuffer(next, context, options?.final ?? false);
  };

  /** 流快照检查（替换缓冲；快照延伸旧值时保留既有进度语义由调用方保证） */
  const checkSnapshot = (snapshot: string, context: TtsrMatchContext, options?: TtsrCheckOptions): Rule[] => {
    const key = bufferKey(context);
    buffers.set(key, snapshot);
    return matchBuffer(snapshot, context, options?.final ?? true);
  };

  /** 判定式候选：范围门 → 路径门 → 重复门控 → 预过滤 */
  const judgedCandidates = async (
    content: string,
    context: TtsrMatchContext,
  ): Promise<Array<{ rule: Rule; question: string }>> => {
    if (!readSettings().enabled) {
      return [];
    }
    const candidates: Array<{ rule: Rule; question: string }> = [];
    for (const entry of rules.values()) {
      if (!entry.question || !canTrigger(entry)) {
        continue;
      }
      if (!matchesScope(entry, context) || !matchesGlobalPaths(entry, context) || !passesPrefilter(entry, content)) {
        continue;
      }
      candidates.push({ rule: entry.rule, question: entry.question });
    }
    return candidates;
  };

  /** 领取判定式命中：可触发的标记已注入并返回 */
  const claim = (claimedRules: readonly Rule[]): Rule[] => {
    const claimed = claimedRules.filter((rule) => {
      const entry = rules.get(rule.name);
      return entry === undefined ? true : canTrigger(entry);
    });
    markInjected(claimed);
    return claimed;
  };

  /** 标记已注入 */
  const markInjected = (rulesToMark: readonly Rule[]): void => {
    markInjectedByNames(rulesToMark.map((rule) => rule.name));
  };

  /** 按名标记已注入（不回退既有记录：迟到的重试提醒保留豁免） */
  const markInjectedByNames = (ruleNames: readonly string[], deliveryTurn?: number): void => {
    const lastInjectedAt = Math.max(deliveryTurn ?? messageCount, messageCount);
    for (const rawName of ruleNames) {
      const ruleName = rawName.trim();
      if (ruleName.length === 0) {
        continue;
      }
      const record = injectionRecords.get(ruleName);
      if (!record) {
        injectionRecords.set(ruleName, { lastInjectedAt });
      } else {
        record.lastInjectedAt = Math.max(record.lastInjectedAt, lastInjectedAt);
      }
    }
  };

  /** 快照整体替换：以新管理器形状重建注册集，保留仍在名单内的注入状态 */
  const replaceRules = (snapshot: readonly Rule[]): Set<string> => {
    const registered = new Set<string>();
    rules.clear();
    canMatchText = false;
    canMatchThinking = false;
    for (const rule of snapshot) {
      if (addRule(rule)) {
        registered.add(rule.name);
      }
    }
    buffers.clear();
    if (readSettings().enabled) {
      for (const name of [...injectionRecords.keys()]) {
        if (!registered.has(name)) {
          injectionRecords.delete(name);
        }
      }
    }
    return registered;
  };

  return {
    addRule,
    replaceRules,
    checkDelta,
    checkSnapshot,
    judgedCandidates,
    claim,
    markInjected,
    markInjectedByNames,
    getInjectedRuleNames: () => [...injectionRecords.keys()],
    restoreInjected: (ruleNames: readonly string[]) => {
      for (const name of ruleNames) {
        injectionRecords.set(name, { lastInjectedAt: 0 });
      }
    },
    resetBuffer: () => {
      buffers.clear();
    },
    clearStream: (streamKey: string) => {
      buffers.delete(streamKey);
    },
    hasRules: () => readSettings().enabled && rules.size > 0,
    getRules: () => [...rules.values()].map((entry) => entry.rule),
    incrementMessageCount: () => {
      messageCount += 1;
    },
    getMessageCount: () => messageCount,
    getSettings: readSettings,
  };
}

/** 进程级共享 TTSR 管理器（分桶面与会话面共享同一注册集） */
let sharedManager: ReturnType<typeof createTtsrManager> | undefined;

/**
 * 获取进程级共享 TTSR 管理器（懒创建；分桶漏斗与流匹配通道共享）
 */
export function getSharedTtsrManager(): ReturnType<typeof createTtsrManager> {
  if (!sharedManager) {
    sharedManager = createTtsrManager();
  }
  return sharedManager;
}

/**
 * 重置进程级共享管理器（测试用）
 */
export function resetSharedTtsrManagerForTests(): void {
  sharedManager = undefined;
}

/**
 * 会话分桶面适配：把 TTSR 管理器收窄为 ruleBuckets 漏斗所需的
 * addRule/replaceRules 最小形状（供 preparePromptInputs 等消费方直接传入）。
 * @param manager 完整管理器（缺省取进程级共享实例）
 * @returns 分桶漏斗可用的最小管理器
 */
export function asBucketTtsrManager(
  manager: ReturnType<typeof createTtsrManager> = getSharedTtsrManager(),
): { addRule: (rule: Rule) => boolean; replaceRules: (rules: readonly Rule[]) => Set<string> } {
  return {
    addRule: (rule) => manager.addRule(rule),
    replaceRules: (rulesSnapshot) => manager.replaceRules(rulesSnapshot),
  };
}
