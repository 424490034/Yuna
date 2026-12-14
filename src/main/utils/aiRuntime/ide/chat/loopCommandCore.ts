/**
 * /loop 循环命令纯核心（循环体解析）
 *
 * 口径：
 * - 参数只取词元序列：可选前导上限（轮数/时长）+ 可选条件循环（--while/--until 或 while/until + 条件命令）+ 循环体提示词；
 * - 条件命令为单一 shell 词（含空格时用引号包裹），每轮执行并按 exit code 决定续轮/暂停；
 * - stop/status 子命令归此处解析（含中文别名）；无参数启动由桥接层按当前运行态解释为开/关切换；
 * - 上限仅要求正数，不设硬钳制（时长单位非法、条件缺命令/引号未闭合、未知标志仍视为硬错误并附用法指引），
 *   防止错字静默变成提示词；
 * - 其余词元一律并入提示词（纯散文保持启动循环的原行为）；
 * - 本模块为纯逻辑，不触 I/O 与消息队列；上限熔断与状态机见 loopCommandRuntime，条件执行见 loopConditionRunner。
 */

/** 循环上限声明（用户显式指定的轮数或时长） */
export type LoopLimitConfig =
  | { kind: 'iterations'; iterations: number }
  | { kind: 'duration'; durationMs: number };

/** 条件循环声明（每轮末执行 shell 条件命令，按 exit code 三态决定续轮/停止） */
export interface LoopConditionConfig {
  /** 条件模式：while=条件成立续轮；until=条件达成停轮 */
  mode: 'while' | 'until';
  /** 条件命令（独立子进程执行，非交互 shell） */
  command: string;
}

/** 解析错误结论 */
export interface LoopArgsError {
  kind: 'error';
  /** 面向用户的错误说明（含用法指引） */
  message: string;
}

/** 解析结论：启动（含可选提示词/上限/条件循环）/ 停止 / 状态 / 错误 */
export type ParsedLoopCommandArgs =
  | { kind: 'start'; prompt?: string; limit?: LoopLimitConfig; condition?: LoopConditionConfig }
  | { kind: 'stop' }
  | { kind: 'status' }
  | LoopArgsError;

/** 用法指引（错误文案尾缀，指向正确写法） */
export const LOOP_USAGE =
  '用法：/loop [轮数|时长] [--while|--until <条件命令>] <提示词>；示例：/loop 10 修复测试、/loop --until "bun test" 修复、/loop 20m 盯日志、/loop stop';

/** 时长单位 → 毫秒（支持秒/分钟/小时，含常见简写） */
const TIME_UNITS_MS: Readonly<Record<string, number>> = {
  s: 1_000,
  sec: 1_000,
  secs: 1_000,
  second: 1_000,
  seconds: 1_000,
  m: 60_000,
  min: 60_000,
  mins: 60_000,
  minute: 60_000,
  minutes: 60_000,
  h: 3_600_000,
  hr: 3_600_000,
  hrs: 3_600_000,
  hour: 3_600_000,
  hours: 3_600_000,
};

/** 停止子命令词元（含中文别名） */
const STOP_TOKENS = new Set(['stop', '停止']);

/** 状态子命令词元（含中文别名） */
const STATUS_TOKENS = new Set(['status', '状态']);

/** 条件循环标志 → 模式（--while=成立续轮；--until=达成停轮） */
const CONDITION_FLAGS: Readonly<Record<string, 'while' | 'until'>> = {
  '--while': 'while',
  '--until': 'until',
};

/** 条件循环裸关键词 → 模式（兼容无 -- 前缀的简写） */
const CONDITION_KEYWORDS: Readonly<Record<string, 'while' | 'until'>> = {
  while: 'while',
  until: 'until',
};

/**
 * /loop 参数解析入口（词元数组口径，兼容既有调用方）
 *
 * @param args 已按空白切分的参数词元（斜杠命令解析层给出）
 * @returns 解析结论；上限/条件形态但非法时返回硬错误（防止错字静默变成提示词）
 */
export function parseLoopCommandArgs(args: string[]): ParsedLoopCommandArgs {
  return parseLoopCommandText(args.join(' '));
}

/**
 * /loop 参数解析入口（原文口径：保留引号结构，条件命令可含空格）
 *
 * @param text 斜杠命令参数原文（/loop 后余文）
 * @returns 解析结论；上限/条件形态但非法时返回硬错误
 */
export function parseLoopCommandText(text: string): ParsedLoopCommandArgs {
  const trimmed = text.trim();
  if (!trimmed) {
    return { kind: 'start', prompt: undefined, limit: undefined };
  }
  const headSplit = splitFirstWord(trimmed);
  const head = headSplit.first.toLowerCase();
  if (STOP_TOKENS.has(head)) {
    return { kind: 'stop' };
  }
  if (STATUS_TOKENS.has(head)) {
    return { kind: 'status' };
  }
  // info 条件标志/关键词可在首位（无上限声明）或紧跟上限之后
  const headCondition = parseConditionPrefix(trimmed);
  if (headCondition && 'error' in headCondition) {
    return { kind: 'error', message: `${headCondition.error}${LOOP_USAGE}` };
  }
  if (headCondition) {
    return conditionStart(headCondition, undefined);
  }
  if (!/^[+-]?\d/.test(headSplit.first)) {
    // info 纯散文保持启动循环的原行为
    return { kind: 'start', prompt: trimmed, limit: undefined };
  }
  const limitResult = takeLoopLimitText(trimmed);
  if ('error' in limitResult) {
    return { kind: 'error', message: limitResult.error };
  }
  const afterLimit = parseConditionPrefix(limitResult.rest);
  if (afterLimit && 'error' in afterLimit) {
    return { kind: 'error', message: `${afterLimit.error}${LOOP_USAGE}` };
  }
  if (afterLimit) {
    return conditionStart(afterLimit, limitResult.limit);
  }
  const prompt = limitResult.rest.trim();
  return { kind: 'start', ...(prompt ? { prompt } : {}), limit: limitResult.limit };
}

/** 条件解析结论（模式 + 条件命令 + 余下提示词） */
interface ParsedConditionPrefix {
  /** 条件模式 */
  mode: 'while' | 'until';
  /** 条件命令（已去引号） */
  command: string;
  /** 条件之后的提示词原文 */
  rest: string;
}

/**
 * 识别原文起始处的条件标志/关键词并读取条件命令
 * @param text 原文（可含上限已剥离后的余文）
 * @returns 条件结论 / 错误 / null（非条件开头）
 */
function parseConditionPrefix(
  text: string,
): ParsedConditionPrefix | { error: string } | null {
  const trimmed = text.trim();
  if (!trimmed) {
    return null;
  }
  // info 标志形态：--while / --until，支持 --flag=cmd 与 --flag cmd
  const flagMatch = /^(--while|--until)(\s*=\s*|\s+|$)/i.exec(trimmed);
  if (flagMatch) {
    const mode = CONDITION_FLAGS[flagMatch[1].toLowerCase()];
    const afterFlag = trimmed.slice(flagMatch[0].length).trim();
    if (!afterFlag) {
      return {
        error: `缺少条件命令：${flagMatch[1]} 后需跟随一条 shell 命令（含空格时用引号包裹）。`,
      };
    }
    const word = readConditionCommandWord(afterFlag);
    if ('error' in word) {
      return { error: word.error };
    }
    return { mode, command: word.value.trim(), rest: word.rest.trim() };
  }
  // info 未知 -- 标志按硬错误处理，防止错字静默变成提示词
  if (trimmed.startsWith('--')) {
    const name = /^(--[a-z][a-z-]*)/i.exec(trimmed)?.[1] ?? trimmed;
    return { error: `未知的 /loop 标志「${name}」。` };
  }
  // info 裸关键词形态：while / until
  const bareMatch = /^(while|until)(?=\s|$)/i.exec(trimmed);
  if (!bareMatch) {
    return null;
  }
  const mode = CONDITION_KEYWORDS[bareMatch[1].toLowerCase()];
  const afterKeyword = trimmed.slice(bareMatch[0].length).trim();
  if (!afterKeyword) {
    return {
      error: '缺少条件命令：while/until 后需跟随一条 shell 命令（含空格时用引号包裹）。',
    };
  }
  const word = readConditionCommandWord(afterKeyword);
  if ('error' in word) {
    return { error: word.error };
  }
  return { mode, command: word.value.trim(), rest: word.rest.trim() };
}

/** 由条件结论组装启动参数（提示词为空时省略字段） */
function conditionStart(
  condition: ParsedConditionPrefix,
  limit: LoopLimitConfig | undefined,
): ParsedLoopCommandArgs {
  return {
    kind: 'start',
    ...(condition.rest ? { prompt: condition.rest } : {}),
    ...(limit ? { limit } : {}),
    condition: { mode: condition.mode, command: condition.command },
  };
}

/** 拆出首个空白分隔词与剩余原文（无词返回空串） */
function splitFirstWord(text: string): { first: string; rest: string } {
  const start = /\S/.exec(text);
  if (!start) {
    return { first: '', rest: '' };
  }
  const tail = /\s/.exec(text.slice(start.index));
  const end = tail ? start.index + tail.index : text.length;
  return { first: text.slice(start.index, end), rest: text.slice(end).replace(/^\s+/, '') };
}

/**
 * 读取条件命令词：引号包裹整体取用（可含空格），否则取首个空白前词段
 * 引号未闭合、缺词或取值以 - 开头（像被漏解析的标志）返回错误
 */
function readConditionCommandWord(
  text: string,
): { value: string; rest: string } | { error: string } {
  const quoted = /^'([^']*)'\s*|^"([^"]*)"\s*/.exec(text);
  if (quoted) {
    return { value: quoted[1] ?? quoted[2] ?? '', rest: text.slice(quoted[0].length) };
  }
  if (text.startsWith("'") || text.startsWith('"')) {
    return { error: '条件命令引号未闭合（需成对单/双引号包裹）。' };
  }
  const bare = /^\S+/.exec(text);
  if (!bare) {
    return { error: '缺少条件命令：while/until 后需跟随一条 shell 命令（含空格时用引号包裹）。' };
  }
  if (bare[0].startsWith('-')) {
    return {
      error: '条件命令不能以 - 开头（疑似标志错位）；含空格时请用引号包裹。',
    };
  }
  return { value: bare[0], rest: text.slice(bare[0].length) };
}

/** 拆分上限词元的结论 */
type TakeLimitResult =
  | { limit?: LoopLimitConfig; rest: string }
  | { error: string };

/**
 * 从原文拆出可选的前导上限（轮数或时长），返回剩余原文
 *
 * @param text 非空原文（首词为数字/符号开头）
 * @returns 上限与剩余原文；错误时返回 error 字段
 */
function takeLoopLimitText(text: string): TakeLimitResult {
  const { first, rest } = splitFirstWord(text);
  if (/^\d+$/.test(first)) {
    // info 纯整数：后随时间单位词元时按时长解析，否则按轮数解析
    const unitSplit = splitFirstWord(rest);
    if (TIME_UNITS_MS[unitSplit.first.toLowerCase()] !== undefined) {
      return makeDuration(first, unitSplit.first.toLowerCase(), unitSplit.rest);
    }
    return makeIterations(first, rest);
  }
  // info 紧凑/复合时长：10m、1h30m
  if (/^(?:\d+[a-z]+)+$/.test(first.toLowerCase())) {
    return makeCompoundDuration(first.toLowerCase(), rest);
  }
  return { error: `无法识别的循环上限「${first}」。${LOOP_USAGE}` };
}

/** 构造轮数上限（非法值返回错误；仅要求正数，不设上限） */
function makeIterations(amountText: string, rest: string): TakeLimitResult {
  const amount = Number(amountText);
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    return { error: `循环轮数必须为正整数。${LOOP_USAGE}` };
  }
  return { limit: { kind: 'iterations', iterations: amount }, rest };
}

/** 构造时长上限（非法值返回错误；仅要求正数，不设上限） */
function makeDuration(amountText: string, unit: string, rest: string): TakeLimitResult {
  const amount = Number(amountText);
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    return { error: `循环时长必须为正数。${LOOP_USAGE}` };
  }
  return { limit: { kind: 'duration', durationMs: amount * TIME_UNITS_MS[unit] }, rest };
}

/** 构造复合时长上限（1h30m 等，非法单位返回错误） */
function makeCompoundDuration(token: string, rest: string): TakeLimitResult {
  const segments = token.match(/\d+[a-z]+/g) ?? [];
  let totalMs = 0;
  for (const segment of segments) {
    const match = /^(\d+)([a-z]+)$/.exec(segment);
    if (!match) {
      return { error: `无法识别的循环时长「${token}」。${LOOP_USAGE}` };
    }
    const unitMs = TIME_UNITS_MS[match[2]];
    if (unitMs === undefined) {
      return { error: `循环时长单位仅支持秒/分钟/小时。${LOOP_USAGE}` };
    }
    const amount = Number(match[1]);
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      return { error: `循环时长必须为正数。${LOOP_USAGE}` };
    }
    totalMs += amount * unitMs;
  }
  if (totalMs <= 0) {
    return { error: `循环时长必须为正数。${LOOP_USAGE}` };
  }
  return { limit: { kind: 'duration', durationMs: totalMs }, rest };
}
