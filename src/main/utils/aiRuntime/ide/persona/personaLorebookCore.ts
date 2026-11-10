/**
 * personaLorebookCore — 世界书归一、扫描、预算、递归、互斥组与计时效果纯核心。
 *
 * 实现最近 N 条消息扫描、主/副关键词、概率、预算、递归、
 * inclusion group、sticky/cooldown/delay 与位置分发。
 * 本模块不做文件 IO，便于单测覆盖。
 */
import { expandCardMacros, stripUnsafeMarkup } from './personaCardCodec';
import {
  LOREBOOK_LOGIC,
  LOREBOOK_POSITION,
  type LorebookDepthEntry,
  type LorebookEntry,
  type LorebookEntrySummary,
  type LorebookLogic,
  type LorebookMatchedEntry,
  type LorebookPosition,
  type LorebookRole,
  type LorebookScanInput,
  type LorebookScanResult,
  type LorebookSummary,
  type LorebookThreadState,
  type NormalizedLorebook,
} from './personaLorebookTypes';

/** 默认扫描深度 */
export const LOREBOOK_DEFAULT_SCAN_DEPTH = 2;

/** 默认深度插入距离 */
export const LOREBOOK_DEFAULT_DEPTH = 4;

/** 默认分组权重 */
export const LOREBOOK_DEFAULT_WEIGHT = 100;

/** 最大扫描深度 */
export const LOREBOOK_MAX_SCAN_DEPTH = 1000;

/** 上下文预算占比（百分比） */
export const LOREBOOK_BUDGET_PERCENT = 25;

/** 上下文预算上限（token） */
export const LOREBOOK_BUDGET_CAP = 4096;

/** 最大递归轮数 */
export const LOREBOOK_MAX_RECURSION_ROUNDS = 10;

/** 已知内容装饰器 */
const KNOWN_DECORATORS = new Set(['@@activate', '@@dont_activate']);

/** 对象读取 */
function toRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** 字符串读取 */
function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** 布尔读取 */
function readBoolean(value: unknown): boolean {
  return value === true;
}

/** 数字读取 */
function readNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** 字符串数组读取（兼容逗号分隔单串） */
function readStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

/** 限制整数范围 */
function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.floor(value)));
}

/** 归一位置 */
function normalizePosition(value: unknown, fallback: LorebookPosition): LorebookPosition {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 7) {
    return value as LorebookPosition;
  }
  return fallback;
}

/** 归一角色 */
function normalizeRole(value: unknown): LorebookRole {
  if (value === 1 || value === 'user') {
    return 'user';
  }
  if (value === 2 || value === 'assistant') {
    return 'assistant';
  }
  return 'system';
}

/** 归一选择性逻辑 */
function normalizeLogic(value: unknown): LorebookLogic {
  return value === LOREBOOK_LOGIC.NOT_ALL ||
    value === LOREBOOK_LOGIC.NOT_ANY ||
    value === LOREBOOK_LOGIC.AND_ALL
    ? value
    : LOREBOOK_LOGIC.AND_ANY;
}

/** 归一可空数字 */
function nullableNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.floor(value);
  }
  return null;
}

/** 归一延迟递归层级 */
function normalizeDelayUntilRecursion(value: unknown): number {
  if (value === true) {
    return 1;
  }
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

/** 解析内容装饰器并从正文移除 */
export function parseDecorators(content: string): { decorators: string[]; content: string } {
  const decorators: string[] = [];
  const kept: string[] = [];
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (KNOWN_DECORATORS.has(trimmed)) {
      decorators.push(trimmed);
    } else {
      kept.push(line);
    }
  }
  return { decorators, content: kept.join('\n') };
}

/** 归一单条世界书条目 */
function normalizeEntry(raw: unknown, fallbackUid: string): LorebookEntry | null {
  const record = toRecord(raw);
  if (!record) {
    return null;
  }
  const extensions = toRecord(record.extensions) ?? {};
  const parsedContent = parseDecorators(readString(record.content));
  const positionFallback =
    record.position === 'before_char' ? LOREBOOK_POSITION.before : LOREBOOK_POSITION.after;
  const rawUid = record.id ?? record.uid;
  const uid = String(rawUid ?? fallbackUid);
  return {
    uid,
    keys: readStringList(record.keys ?? record.key),
    secondaryKeys: readStringList(record.secondary_keys ?? record.keysecondary),
    content: parsedContent.content,
    comment: readString(record.comment) || readString(record.name) || uid,
    enabled: record.enabled !== false && record.disable !== true,
    constant: readBoolean(record.constant),
    selective: readBoolean(record.selective),
    selectiveLogic: normalizeLogic(extensions.selectiveLogic ?? extensions.selective_logic ?? record.selectiveLogic),
    order: readNumber(record.insertion_order ?? record.order, 100),
    position: normalizePosition(extensions.position, positionFallback),
    depth: clampInt(readNumber(extensions.depth, LOREBOOK_DEFAULT_DEPTH), 0, LOREBOOK_MAX_SCAN_DEPTH),
    role: normalizeRole(extensions.role),
    probability: clampInt(readNumber(extensions.probability, 100), 0, 100),
    useProbability: extensions.useProbability !== false && extensions.use_probability !== false,
    caseSensitive:
      typeof extensions.case_sensitive === 'boolean' ? extensions.case_sensitive : null,
    matchWholeWords:
      typeof extensions.match_whole_words === 'boolean' ? extensions.match_whole_words : null,
    useGroupScoring:
      typeof extensions.use_group_scoring === 'boolean' ? extensions.use_group_scoring : null,
    scanDepth:
      typeof extensions.scan_depth === 'number' && extensions.scan_depth >= 0
        ? clampInt(extensions.scan_depth, 0, LOREBOOK_MAX_SCAN_DEPTH)
        : null,
    group: readString(extensions.group ?? record.group),
    groupOverride: readBoolean(extensions.group_override ?? record.groupOverride),
    groupWeight: readNumber(extensions.group_weight ?? record.groupWeight, LOREBOOK_DEFAULT_WEIGHT),
    preventRecursion: readBoolean(extensions.prevent_recursion ?? record.preventRecursion),
    excludeRecursion: readBoolean(extensions.exclude_recursion ?? record.excludeRecursion),
    delayUntilRecursion: normalizeDelayUntilRecursion(extensions.delay_until_recursion ?? record.delayUntilRecursion),
    sticky: nullableNumber(extensions.sticky ?? record.sticky),
    cooldown: nullableNumber(extensions.cooldown ?? record.cooldown),
    delay: nullableNumber(extensions.delay ?? record.delay),
    ignoreBudget: readBoolean(extensions.ignore_budget ?? extensions.ignoreBudget ?? record.ignoreBudget),
    triggers: readStringList(extensions.triggers ?? record.triggers),
    decorators: parsedContent.decorators,
    matchPersonaDescription: readBoolean(extensions.match_persona_description ?? record.matchPersonaDescription),
    matchCharacterDescription: readBoolean(extensions.match_character_description ?? record.matchCharacterDescription),
    matchCharacterPersonality: readBoolean(extensions.match_character_personality ?? record.matchCharacterPersonality),
    matchCharacterDepthPrompt: readBoolean(extensions.match_character_depth_prompt ?? record.matchCharacterDepthPrompt),
    matchScenario: readBoolean(extensions.match_scenario ?? record.matchScenario),
    matchCreatorNotes: readBoolean(extensions.match_creator_notes ?? record.matchCreatorNotes),
  };
}

/**
 * 归一世界书（兼容数组与对象条目、蛇形与驼峰扩展字段）
 * @param raw 原始世界书
 * @returns 归一世界书
 */
export function normalizeLorebook(raw: unknown): NormalizedLorebook {
  const record = toRecord(raw) ?? {};
  const rawEntries = record.entries;
  const entryValues: Array<{ value: unknown; fallback: string }> = [];
  if (Array.isArray(rawEntries)) {
    rawEntries.forEach((value, index) => entryValues.push({ value, fallback: String(index) }));
  } else if (rawEntries && typeof rawEntries === 'object') {
    for (const [key, value] of Object.entries(rawEntries as Record<string, unknown>)) {
      entryValues.push({ value, fallback: key });
    }
  }
  const seen = new Set<string>();
  const entries: LorebookEntry[] = [];
  for (const item of entryValues) {
    const entry = normalizeEntry(item.value, item.fallback);
    if (!entry) {
      continue;
    }
    if (seen.has(entry.uid)) {
      entry.uid = `${entry.uid}#${entries.length}`;
    }
    seen.add(entry.uid);
    entries.push(entry);
  }
  return {
    name: readString(record.name) || '世界书',
    entries,
    scanDepth: clampInt(
      readNumber(record.scan_depth ?? record.scanDepth, LOREBOOK_DEFAULT_SCAN_DEPTH),
      0,
      LOREBOOK_MAX_SCAN_DEPTH,
    ),
    tokenBudget:
      typeof record.token_budget === 'number' && record.token_budget > 0
        ? Math.floor(record.token_budget)
        : typeof record.tokenBudget === 'number' && record.tokenBudget > 0
          ? Math.floor(record.tokenBudget)
          : null,
    recursive: record.recursive_scanning !== false && record.recursiveScanning !== false,
    original: raw,
  };
}

/** 生成条目摘要 */
function toEntrySummary(entry: LorebookEntry): LorebookEntrySummary {
  return {
    uid: entry.uid,
    comment: entry.comment,
    keys: entry.keys,
    secondaryKeys: entry.secondaryKeys,
    enabled: entry.enabled,
    constant: entry.constant,
    order: entry.order,
    position: entry.position,
    depth: entry.depth,
    group: entry.group,
    sticky: entry.sticky,
    cooldown: entry.cooldown,
    delay: entry.delay,
    probability: entry.probability,
  };
}

/**
 * 生成世界书摘要（设置页只读展示）
 * @param lorebook 归一世界书
 * @returns 摘要
 */
export function summarizeLorebook(lorebook: NormalizedLorebook): LorebookSummary {
  return {
    name: lorebook.name,
    entryCount: lorebook.entries.length,
    enabledCount: lorebook.entries.filter((entry) => entry.enabled).length,
    scanDepth: lorebook.scanDepth,
    tokenBudget: lorebook.tokenBudget,
    recursive: lorebook.recursive,
    entries: lorebook.entries.map(toEntrySummary),
  };
}

/** 创建空线程状态 */
export function createEmptyLorebookThreadState(turn = 0): LorebookThreadState {
  return { turn, sticky: {}, cooldown: {}, updatedAt: 0 };
}

/** 克隆线程状态 */
function cloneThreadState(state: LorebookThreadState, turn: number): LorebookThreadState {
  return {
    turn,
    sticky: structuredClone(state.sticky),
    cooldown: structuredClone(state.cooldown),
    updatedAt: state.updatedAt,
  };
}

/** 估算世界书 token（中文按 1.5、其他按 0.25 字符近似） */
export function estimateLorebookTokens(text: string): number {
  if (!text) {
    return 0;
  }
  let total = 0;
  for (const char of text) {
    total += (char.codePointAt(0) ?? 0) >= 0x2e80 ? 1.5 : 0.25;
  }
  return Math.ceil(total);
}

/** 解析 /pattern/flags 形式关键词 */
function parseRegexKey(key: string): RegExp | null {
  const matched = /^\/([\s\S]+)\/([a-z]*)$/i.exec(key.trim());
  if (!matched) {
    return null;
  }
  try {
    return new RegExp(matched[1], matched[2]);
  } catch {
    return null;
  }
}

/** 转义正则字符 */
function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 匹配单个关键词
 * @param haystack 待扫描文本
 * @param needle 关键词
 * @param entry 条目
 * @returns 是否命中
 */
function matchKey(haystack: string, needle: string, entry: LorebookEntry): boolean {
  if (!needle) {
    return false;
  }
  const regex = parseRegexKey(needle);
  if (regex) {
    return regex.test(haystack);
  }
  const caseSensitive = entry.caseSensitive ?? false;
  const source = caseSensitive ? haystack : haystack.toLowerCase();
  const target = caseSensitive ? needle : needle.toLowerCase();
  const wholeWords = entry.matchWholeWords ?? false;
  if (!wholeWords) {
    return source.includes(target);
  }
  if (/\s+/.test(target)) {
    return source.includes(target);
  }
  return new RegExp(`(?:^|\\W)(${escapeRegex(target)})(?:$|\\W)`).test(source);
}

/** 构建扫描文本 */
function buildHaystack(
  entry: LorebookEntry,
  input: LorebookScanInput,
  recursionBuffer: string[],
): string {
  const depth = entry.scanDepth ?? input.lorebook.scanDepth;
  if (depth <= 0) {
    return '';
  }
  const parts = input.messages.slice(0, depth);
  const data = input.globalScanData;
  if (entry.matchPersonaDescription && data.personaDescription) {
    parts.push(data.personaDescription);
  }
  if (entry.matchCharacterDescription && data.characterDescription) {
    parts.push(data.characterDescription);
  }
  if (entry.matchCharacterPersonality && data.characterPersonality) {
    parts.push(data.characterPersonality);
  }
  if (entry.matchCharacterDepthPrompt && data.characterDepthPrompt) {
    parts.push(data.characterDepthPrompt);
  }
  if (entry.matchScenario && data.scenario) {
    parts.push(data.scenario);
  }
  if (entry.matchCreatorNotes && data.creatorNotes) {
    parts.push(data.creatorNotes);
  }
  if (recursionBuffer.length > 0) {
    parts.push(...recursionBuffer);
  }
  return parts.join('\n');
}

/** 匹配辅助关键词 */
function matchSecondaryKeys(
  haystack: string,
  entry: LorebookEntry,
  input: LorebookScanInput,
): boolean {
  const logic = entry.selectiveLogic;
  let hasAnyMatch = false;
  let hasAllMatch = true;
  for (const key of entry.secondaryKeys) {
    const matched = matchKey(
      haystack,
      expandCardMacros(key, { char: input.charName, user: input.userName }),
      entry,
    );
    if (matched) {
      hasAnyMatch = true;
      if (logic === LOREBOOK_LOGIC.AND_ANY) {
        return true;
      }
    } else {
      hasAllMatch = false;
      if (logic === LOREBOOK_LOGIC.NOT_ALL) {
        return true;
      }
    }
  }
  if (logic === LOREBOOK_LOGIC.NOT_ANY) {
    return !hasAnyMatch;
  }
  if (logic === LOREBOOK_LOGIC.AND_ALL) {
    return hasAllMatch;
  }
  return false;
}

/** 计算条目匹配得分（用于分组评分） */
function scoreEntry(
  entry: LorebookEntry,
  input: LorebookScanInput,
  recursionBuffer: string[],
): number {
  const haystack = buildHaystack(entry, input, recursionBuffer);
  const primary = entry.keys.filter((key) =>
    matchKey(haystack, expandCardMacros(key, { char: input.charName, user: input.userName }), entry),
  ).length;
  if (primary === 0) {
    return 0;
  }
  if (!entry.selective || entry.secondaryKeys.length === 0) {
    return primary;
  }
  const secondary = entry.secondaryKeys.filter((key) =>
    matchKey(haystack, expandCardMacros(key, { char: input.charName, user: input.userName }), entry),
  ).length;
  if (entry.selectiveLogic === LOREBOOK_LOGIC.AND_ANY) {
    return primary + secondary;
  }
  if (entry.selectiveLogic === LOREBOOK_LOGIC.AND_ALL) {
    return secondary === entry.secondaryKeys.length ? primary + secondary : primary;
  }
  return primary;
}

/** 计算计时效果与当前激活集合 */
function evaluateTimedEffects(
  entries: LorebookEntry[],
  state: LorebookThreadState,
  turn: number,
): { sticky: Set<string>; cooldown: Set<string>; delay: Set<string> } {
  const byUid = new Map(entries.map((entry) => [entry.uid, entry]));
  const sticky = new Set<string>();
  const cooldown = new Set<string>();
  const delay = new Set<string>();
  for (const [uid, effect] of Object.entries(state.sticky)) {
    if (turn <= effect.start && !effect.protected) {
      delete state.sticky[uid];
      continue;
    }
    if (turn >= effect.end) {
      delete state.sticky[uid];
      const entry = byUid.get(uid);
      if (entry?.cooldown) {
        state.cooldown[uid] = { start: turn, end: turn + entry.cooldown, protected: true };
        cooldown.add(uid);
      }
      continue;
    }
    sticky.add(uid);
  }
  for (const [uid, effect] of Object.entries(state.cooldown)) {
    if (turn <= effect.start && !effect.protected) {
      delete state.cooldown[uid];
      continue;
    }
    if (turn >= effect.end) {
      delete state.cooldown[uid];
      continue;
    }
    cooldown.add(uid);
  }
  for (const entry of entries) {
    if (entry.delay && turn < entry.delay) {
      delay.add(entry.uid);
    }
  }
  return { sticky, cooldown, delay };
}

/** 记录已激活条目的计时效果 */
function setTimedEffects(
  matched: Map<string, LorebookMatchedEntry>,
  entries: LorebookEntry[],
  state: LorebookThreadState,
  turn: number,
): void {
  const byUid = new Map(entries.map((entry) => [entry.uid, entry]));
  for (const uid of matched.keys()) {
    const entry = byUid.get(uid);
    if (!entry) {
      continue;
    }
    if (entry.sticky && !state.sticky[uid]) {
      state.sticky[uid] = { start: turn, end: turn + entry.sticky, protected: false };
    }
    if (entry.cooldown && !state.cooldown[uid]) {
      state.cooldown[uid] = { start: turn, end: turn + entry.cooldown, protected: false };
    }
  }
}

/** 拆分互斥分组 */
function splitGroups(entry: LorebookEntry): string[] {
  return entry.group
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/** 按互斥组过滤本轮激活条目 */
function filterInclusionGroups(args: {
  newEntries: LorebookEntry[];
  matched: Map<string, LorebookMatchedEntry>;
  byUid: Map<string, LorebookEntry>;
  input: LorebookScanInput;
  recursionBuffer: string[];
  timed: { sticky: Set<string>; cooldown: Set<string>; delay: Set<string> };
  rng: () => number;
}): void {
  const { newEntries, matched, byUid, timed, rng } = args;
  const groups = new Map<string, LorebookEntry[]>();
  for (const entry of newEntries) {
    for (const key of splitGroups(entry)) {
      const list = groups.get(key) ?? [];
      list.push(entry);
      groups.set(key, list);
    }
  }
  const removeEntry = (entry: LorebookEntry): void => {
    const index = newEntries.indexOf(entry);
    if (index >= 0) {
      newEntries.splice(index, 1);
    }
  };
  const removeAllBut = (group: LorebookEntry[], chosen: LorebookEntry | null): void => {
    for (const entry of group) {
      if (entry !== chosen) {
        removeEntry(entry);
      }
    }
  };
  for (const [key, originalGroup] of groups) {
    let group = originalGroup;
    const stickyEntries = group.filter((entry) => timed.sticky.has(entry.uid));
    const hasSticky = stickyEntries.length > 0;
    if (hasSticky) {
      group = stickyEntries;
      for (const entry of originalGroup) {
        if (!timed.sticky.has(entry.uid)) {
          removeEntry(entry);
        }
      }
    }
    for (const entry of [...group]) {
      if (timed.cooldown.has(entry.uid) || timed.delay.has(entry.uid)) {
        removeEntry(entry);
        group = group.filter((item) => item !== entry);
      }
    }
    if (hasSticky) {
      continue;
    }
    const scored = group.filter((entry) => entry.useGroupScoring === true);
    if (scored.length > 0) {
      const scores = new Map(
        group.map((entry) => [entry.uid, scoreEntry(entry, args.input, args.recursionBuffer)]),
      );
      const maxScore = Math.max(...group.map((entry) => scores.get(entry.uid) ?? 0));
      for (const entry of scored) {
        if ((scores.get(entry.uid) ?? 0) < maxScore) {
          removeEntry(entry);
          group = group.filter((item) => item !== entry);
        }
      }
    }
    const alreadyActivated = [...matched.keys()].some((uid) => {
      const entry = byUid.get(uid);
      return entry ? splitGroups(entry).includes(key) : false;
    });
    if (alreadyActivated) {
      removeAllBut(group, null);
      continue;
    }
    if (group.length <= 1) {
      continue;
    }
    const priority = group
      .filter((entry) => entry.groupOverride)
      .sort((left, right) => right.order - left.order);
    if (priority.length > 0) {
      removeAllBut(group, priority[0]);
      continue;
    }
    const totalWeight = group.reduce(
      (sum, entry) => sum + Math.max(0, entry.groupWeight),
      0,
    );
    if (totalWeight <= 0) {
      removeAllBut(group, group[0]);
      continue;
    }
    const roll = rng() * totalWeight;
    let current = 0;
    let winner: LorebookEntry | null = null;
    for (const entry of group) {
      current += Math.max(0, entry.groupWeight);
      if (roll <= current) {
        winner = entry;
        break;
      }
    }
    removeAllBut(group, winner ?? group[0]);
  }
}

/** 展开条目宏并清理可执行标签 */
function expandEntryContent(entry: LorebookEntry, input: LorebookScanInput): string {
  return stripUnsafeMarkup(
    expandCardMacros(entry.content, { char: input.charName, user: input.userName }),
  ).trim();
}

/**
 * 执行世界书扫描
 * @param input 扫描输入
 * @returns 扫描结果
 */
export function matchLorebook(input: LorebookScanInput): LorebookScanResult {
  const lorebook = input.lorebook;
  const rng = input.rng ?? Math.random;
  const state = cloneThreadState(input.state ?? createEmptyLorebookThreadState(input.turn), input.turn);
  // info 与 ST 一致：全局按插入顺序从高到低扫描与占用预算
  const sortedEntries = [...lorebook.entries].sort((left, right) => right.order - left.order);
  const timed = evaluateTimedEffects(sortedEntries, state, input.turn);
  const byUid = new Map(sortedEntries.map((entry) => [entry.uid, entry]));
  const matched = new Map<string, LorebookMatchedEntry>();
  const failed = new Set<string>();
  const recursionBuffer: string[] = [];
  let allActivatedText = '';
  let overflowed = false;
  const budget =
    lorebook.tokenBudget ??
    Math.min(
      Math.max(1, Math.round((input.maxContextTokens * LOREBOOK_BUDGET_PERCENT) / 100)),
      LOREBOOK_BUDGET_CAP,
    );
  const delayLevels = [
    ...new Set(
      sortedEntries
        .filter((entry) => entry.delayUntilRecursion > 0)
        .map((entry) => entry.delayUntilRecursion),
    ),
  ].sort((left, right) => left - right);
  let currentDelayLevel = delayLevels.shift() ?? 0;
  let recursion = false;
  let rounds = 0;
  while (rounds < LOREBOOK_MAX_RECURSION_ROUNDS) {
    rounds += 1;
    const activatedNow = new Map<string, LorebookEntry>();
    for (const entry of sortedEntries) {
      if (failed.has(entry.uid) || matched.has(entry.uid) || !entry.enabled) {
        continue;
      }
      if (entry.triggers.length > 0 && !entry.triggers.includes('normal')) {
        continue;
      }
      const isSticky = timed.sticky.has(entry.uid);
      const isCooldown = timed.cooldown.has(entry.uid);
      if (timed.delay.has(entry.uid)) {
        continue;
      }
      if (isCooldown && !isSticky) {
        continue;
      }
      if (!recursion && entry.delayUntilRecursion > 0 && !isSticky) {
        continue;
      }
      if (recursion && entry.delayUntilRecursion > currentDelayLevel && !isSticky) {
        continue;
      }
      if (recursion && lorebook.recursive && entry.excludeRecursion && !isSticky) {
        continue;
      }
      if (entry.decorators.includes('@@activate')) {
        activatedNow.set(entry.uid, entry);
        continue;
      }
      if (entry.decorators.includes('@@dont_activate')) {
        continue;
      }
      if (entry.constant || isSticky) {
        activatedNow.set(entry.uid, entry);
        continue;
      }
      if (entry.keys.length === 0) {
        continue;
      }
      const haystack = buildHaystack(entry, input, recursionBuffer);
      const primaryMatched = entry.keys.some((key) =>
        matchKey(
          haystack,
          expandCardMacros(key, { char: input.charName, user: input.userName }),
          entry,
        ),
      );
      if (!primaryMatched) {
        continue;
      }
      if (entry.selective && entry.secondaryKeys.length > 0 && !matchSecondaryKeys(haystack, entry, input)) {
        continue;
      }
      activatedNow.set(entry.uid, entry);
    }
    if (activatedNow.size === 0) {
      if (!recursion && delayLevels.length > 0) {
        recursion = true;
        continue;
      }
      if (recursion && delayLevels.length > 0) {
        currentDelayLevel = delayLevels.shift() ?? currentDelayLevel;
        continue;
      }
      break;
    }
    if (activatedNow.size > 1) {
      const orderIndex = new Map(sortedEntries.map((entry, index) => [entry.uid, index]));
      const sorted = [...activatedNow.values()].sort((left, right) => {
        const stickyDiff =
          (timed.sticky.has(right.uid) ? 1 : 0) - (timed.sticky.has(left.uid) ? 1 : 0);
        return (
          stickyDiff || (orderIndex.get(left.uid) ?? 0) - (orderIndex.get(right.uid) ?? 0)
        );
      });
      activatedNow.clear();
      for (const entry of sorted) {
        activatedNow.set(entry.uid, entry);
      }
    }
    const newEntries = [...activatedNow.values()];
    filterInclusionGroups({
      newEntries,
      matched,
      byUid,
      input,
      recursionBuffer,
      timed,
      rng,
    });
    let newContent = '';
    for (const entry of newEntries) {
      if (overflowed && !entry.ignoreBudget) {
        continue;
      }
      const isSticky = timed.sticky.has(entry.uid);
      if (!isSticky && entry.useProbability && entry.probability < 100) {
        if (rng() * 100 > entry.probability) {
          failed.add(entry.uid);
          continue;
        }
      }
      const content = expandEntryContent(entry, input);
      newContent += `${content}\n`;
      const used = estimateLorebookTokens(allActivatedText) + estimateLorebookTokens(newContent);
      if (!entry.ignoreBudget && used >= budget) {
        overflowed = true;
        continue;
      }
      matched.set(entry.uid, {
        uid: entry.uid,
        comment: entry.comment,
        position: entry.position,
        depth: entry.depth,
        role: entry.role,
        order: entry.order,
        content,
      });
    }
    const successfulForRecursion = newEntries.filter(
      (entry) => !failed.has(entry.uid) && !entry.preventRecursion,
    );
    let nextRecursion = false;
    if (lorebook.recursive && !overflowed && successfulForRecursion.length > 0) {
      nextRecursion = true;
    }
    if (!nextRecursion && delayLevels.length > 0) {
      nextRecursion = true;
      currentDelayLevel = delayLevels.shift() ?? currentDelayLevel;
    }
    if (!nextRecursion) {
      break;
    }
    const recursionText = successfulForRecursion
      .map((entry) => expandEntryContent(entry, input))
      .filter(Boolean)
      .join('\n');
    if (recursionText) {
      recursionBuffer.push(recursionText);
      allActivatedText = `${recursionText}\n${allActivatedText}`;
    }
    recursion = true;
  }
  setTimedEffects(matched, sortedEntries, state, input.turn);
  state.turn = input.turn;
  state.updatedAt = Date.now();
  const matchedList = [...matched.values()];
  return {
    matched: matchedList,
    blockText: buildLorebookBlock(matchedList),
    depthEntries: buildLorebookDepthEntries(matchedList),
    state,
    overflowed,
  };
}

/**
 * 构造轮次上下文世界书块（按位置与插入顺序排序）
 * @param matched 命中条目
 * @returns 文本块或 null
 */
export function buildLorebookBlock(matched: LorebookMatchedEntry[]): string | null {
  const visible = matched
    .filter((entry) => entry.position !== LOREBOOK_POSITION.atDepth || entry.role === 'system')
    .sort((left, right) => left.position - right.position || left.order - right.order);
  const contents = visible.map((entry) => entry.content.trim()).filter(Boolean);
  if (contents.length === 0) {
    return null;
  }
  return [
    '【世界书】',
    '（以下为与本轮相关的设定，仅供本轮参考，不属于用户发言内容）',
    ...contents,
  ].join('\n\n');
}

/**
 * 构造历史深度注入条目（system 角色已进入轮次块）
 * @param matched 命中条目
 * @returns 深度条目
 */
export function buildLorebookDepthEntries(
  matched: LorebookMatchedEntry[],
): LorebookDepthEntry[] {
  const grouped = new Map<string, LorebookDepthEntry>();
  for (const entry of matched) {
    if (entry.position !== LOREBOOK_POSITION.atDepth || entry.role === 'system') {
      continue;
    }
    const key = `${entry.depth}\u0000${entry.role}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.content = `${existing.content}\n${entry.content}`;
    } else {
      grouped.set(key, {
        depth: entry.depth,
        role: entry.role,
        content: entry.content,
      });
    }
  }
  return [...grouped.values()];
}

/**
 * 将深度条目插入历史（深度 N = 距末尾第 N 条之前；0 = 追加到末尾）
 * @param messages 历史消息
 * @param entries 深度条目
 * @returns 新历史数组
 */
export function insertLorebookDepthEntries<
  T extends { role: 'user' | 'assistant'; content: string },
>(messages: T[], entries: LorebookDepthEntry[]): T[] {
  if (entries.length === 0) {
    return messages;
  }
  const grouped = new Map<string, { index: number; role: 'user' | 'assistant'; content: string }>();
  for (const entry of entries) {
    const index = Math.max(0, Math.min(messages.length, messages.length - entry.depth));
    const key = `${index}\u0000${entry.role}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.content = `${existing.content}\n${entry.content}`;
    } else {
      grouped.set(key, { index, role: entry.role, content: entry.content });
    }
  }
  const inserts = [...grouped.values()].sort((left, right) => right.index - left.index);
  const result = [...messages];
  for (const insert of inserts) {
    result.splice(insert.index, 0, {
      role: insert.role,
      content: insert.content,
    } as T);
  }
  return result;
}
