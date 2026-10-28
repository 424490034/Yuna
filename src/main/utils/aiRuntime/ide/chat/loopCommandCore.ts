/**
 * /loop 循环命令纯核心（循环体解析）
 *
 * 口径：
 * - 参数只取词元序列：可选前导上限（轮数/时长）+ 循环体提示词；
 * - stop/status 子命令归此处解析（含中文别名）；
 * - 上限形态但非法（-1、1.5h、10x、超钳制）视为硬错误并附用法指引，防止错字静默变成提示词；
 * - 其余词元一律并入提示词（纯散文保持启动循环的原行为）；
 * - 本模块为纯逻辑，不触 I/O 与消息队列；上限熔断与状态机见 loopCommandRuntime。
 */

/** 循环上限声明（用户显式指定的轮数或时长） */
export type LoopLimitConfig =
  | { kind: 'iterations'; iterations: number }
  | { kind: 'duration'; durationMs: number };

/** 解析错误结论 */
export interface LoopArgsError {
  kind: 'error';
  /** 面向用户的错误说明（含用法指引） */
  message: string;
}

/** 解析结论：启动（含可选提示词与上限）/ 停止 / 状态 / 错误 */
export type ParsedLoopCommandArgs =
  | { kind: 'start'; prompt?: string; limit?: LoopLimitConfig }
  | { kind: 'stop' }
  | { kind: 'status' }
  | LoopArgsError;

/** 用法指引（错误文案尾缀，指向正确写法） */
export const LOOP_USAGE =
  '用法：/loop [轮数|时长] <提示词>；示例：/loop 10 修复测试、/loop 20m 盯日志、/loop stop';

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

/**
 * /loop 参数解析入口
 *
 * @param args 已按空白切分的参数词元（斜杠命令解析层给出）
 * @returns 解析结论；limit 形态但非法时返回硬错误（防止错字静默变成提示词）
 */
export function parseLoopCommandArgs(args: string[]): ParsedLoopCommandArgs {
  const tokens = args.map((token) => token.trim()).filter((token) => token.length > 0);
  if (tokens.length === 0) {
    return { kind: 'start', prompt: undefined, limit: undefined };
  }
  const head = tokens[0].toLowerCase();
  if (STOP_TOKENS.has(head)) {
    return { kind: 'stop' };
  }
  if (STATUS_TOKENS.has(head)) {
    return { kind: 'status' };
  }
  // info 首词元为数字/符号开头才尝试按上限解析；其余词元直接并入提示词
  if (!/^[+-]?\d/.test(tokens[0])) {
    return { kind: 'start', prompt: tokens.join(' '), limit: undefined };
  }
  const limitResult = takeLoopLimit(tokens);
  if ('error' in limitResult) {
    return { kind: 'error', message: limitResult.error };
  }
  const rest = limitResult.rest.join(' ').trim();
  return { kind: 'start', ...(rest ? { prompt: rest } : {}), limit: limitResult.limit };
}

/** 拆分上限词元的结论 */
type TakeLimitResult =
  | { limit?: LoopLimitConfig; rest: string[] }
  | { error: string };

/**
 * 从词元序列拆出可选的前导上限（轮数或时长）
 *
 * @param tokens 非空词元序列（首词元为数字/符号开头）
 * @returns 上限与剩余词元；错误时返回 error 字段
 */
function takeLoopLimit(tokens: string[]): TakeLimitResult {
  const head = tokens[0].toLowerCase();
  if (/^\d+$/.test(head)) {
    // info 纯整数：后随时间单位词元时按时长解析，否则按轮数解析
    const unit = tokens[1]?.toLowerCase();
    if (unit && TIME_UNITS_MS[unit] !== undefined) {
      return makeDuration(head, unit, tokens.slice(2));
    }
    return makeIterations(head, tokens.slice(1));
  }
  // info 紧凑/复合时长：10m、1h30m
  if (/^(?:\d+[a-z]+)+$/.test(head)) {
    return makeCompoundDuration(head, tokens.slice(1));
  }
  return { error: `无法识别的循环上限「${tokens[0]}」。${LOOP_USAGE}` };
}

/** 构造轮数上限（非法值返回错误） */
function makeIterations(amountText: string, rest: string[]): TakeLimitResult {
  const amount = Number(amountText);
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    return { error: `循环轮数必须为正整数。${LOOP_USAGE}` };
  }
  if (amount > LOOP_MAX_ROUNDS_HARD_CAP) {
    return { error: `循环轮数不能超过 ${LOOP_MAX_ROUNDS_HARD_CAP}。${LOOP_USAGE}` };
  }
  return { limit: { kind: 'iterations', iterations: amount }, rest };
}

/** 构造时长上限（非法值返回错误） */
function makeDuration(amountText: string, unit: string, rest: string[]): TakeLimitResult {
  const amount = Number(amountText);
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    return { error: `循环时长必须为正数。${LOOP_USAGE}` };
  }
  const durationMs = amount * TIME_UNITS_MS[unit];
  if (durationMs > LOOP_MAX_DURATION_MS) {
    return { error: `循环时长不能超过 24 小时。${LOOP_USAGE}` };
  }
  return { limit: { kind: 'duration', durationMs }, rest };
}

/** 构造复合时长上限（1h30m 等，非法单位返回错误） */
function makeCompoundDuration(token: string, rest: string[]): TakeLimitResult {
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
  if (totalMs <= 0 || totalMs > LOOP_MAX_DURATION_MS) {
    return { error: `循环时长必须为正数且不超过 24 小时。${LOOP_USAGE}` };
  }
  return { limit: { kind: 'duration', durationMs: totalMs }, rest };
}

/** 轮数硬钳制（单次 /loop 允许声明的最大轮数） */
export const LOOP_MAX_ROUNDS_HARD_CAP = 1000;

/** 总时长硬钳制（单次 /loop 允许声明的最大时长：24 小时） */
export const LOOP_MAX_DURATION_MS = 24 * 60 * 60 * 1000;
