/**
 * titleDriftCore — 标题漂移判官纯核心（无 IO）。
 *
 * 职责：从最近对话裁剪出有界窗口、生成判官提示词、解析漂移结论；
 * 模型调用由 Runner 层完成，本模块只做窗口、提示词与解析。
 */

/** 判官读取的最近对话字符窗口 */
export const TITLE_DRIFT_CONTEXT_CHARS = 3000;

/** 单轮最多保留字符数（防一条长回复独占窗口） */
export const TITLE_DRIFT_TURN_CHARS = 1000;

/** 触发一次漂移判官所需的操作员提示数间隔 */
export const TITLE_DRIFT_PROMPT_INTERVAL = 5;

/** 判官系统提示词（只做标题是否仍贴合最近对话的二分类） */
export const TITLE_DRIFT_JUDGE_SYSTEM_PROMPT =
  '你是会话标题漂移判官。判断给定标题是否仍能概括最近对话正在处理的任务。' +
  '最近工作属于被标题指称的任务、其步骤或同一目标的后续时判为 FITS；' +
  '最近请求已转向标题未指称的另一任务、主题或目标时判为 STALE。' +
  '只输出 FITS 或 STALE，不要解释。';

/** 判官对比的一轮对话 */
export interface TitleDriftTurn {
  /** 角色 */
  role: 'user' | 'assistant';
  /** 已展开为可读正文的文本 */
  text: string;
}

/** 可参与漂移判官的原始消息（正文已展开） */
export interface TitleDriftSourceMessage {
  /** 角色 */
  role: string;
  /** 可读正文 */
  text: string;
}

/** 窗口裁剪选项 */
export interface TitleDriftWindowOptions {
  /** 总字符窗口（缺省 TITLE_DRIFT_CONTEXT_CHARS） */
  contextChars?: number;
  /** 单轮字符上限（缺省 TITLE_DRIFT_TURN_CHARS） */
  turnChars?: number;
}

/** 漂移判官调度输入 */
export interface TitleDriftScheduleInput {
  /** 当前累计操作员提示数 */
  userPromptCount: number;
  /** 上次判定时的提示数 */
  lastCheckedPromptCount: number;
  /** 间隔（缺省 TITLE_DRIFT_PROMPT_INTERVAL） */
  interval?: number;
}

/**
 * 判断是否到达下一次标题漂移判定点。
 * @param input 计数与间隔
 * @returns 需要判定 true
 */
export function shouldCheckTitleDrift(input: TitleDriftScheduleInput): boolean {
  const rawInterval = input.interval;
  const interval =
    typeof rawInterval === 'number' && Number.isFinite(rawInterval) && rawInterval > 0
      ? Math.floor(rawInterval)
      : TITLE_DRIFT_PROMPT_INTERVAL;
  return input.userPromptCount - input.lastCheckedPromptCount >= interval;
}

/**
 * 构建最近对话窗口：从最新消息向前取用户/助手正文，超出窗口停止；
 * 窗口内没有用户消息时向前补入最近一条用户提示（工具循环的长回复很少说明用户请求）。
 * @param messages 原始消息（正文已展开）
 * @param options 窗口选项
 * @returns 按时间正序的对话轮次
 */
export function buildTitleDriftTurns(
  messages: readonly TitleDriftSourceMessage[],
  options?: TitleDriftWindowOptions,
): TitleDriftTurn[] {
  const contextChars =
    typeof options?.contextChars === 'number' && options.contextChars > 0
      ? Math.floor(options.contextChars)
      : TITLE_DRIFT_CONTEXT_CHARS;
  const turnChars =
    typeof options?.turnChars === 'number' && options.turnChars > 0
      ? Math.floor(options.turnChars)
      : TITLE_DRIFT_TURN_CHARS;
  const turns: TitleDriftTurn[] = [];
  let chars = 0;
  let index = messages.length - 1;
  for (; index >= 0; index -= 1) {
    const turn = toDriftTurn(messages[index], turnChars);
    if (!turn) {
      continue;
    }
    if (turns.length > 0 && chars + turn.text.length > contextChars) {
      break;
    }
    turns.push(turn);
    chars += turn.text.length;
  }
  turns.reverse();
  if (turns.some((turn) => turn.role === 'user')) {
    return turns;
  }
  for (; index >= 0; index -= 1) {
    const turn = toDriftTurn(messages[index], turnChars);
    if (turn?.role === 'user') {
      return [turn, ...turns];
    }
  }
  return turns;
}

/**
 * 单条原始消息转窗口轮次：空文本丢弃，超长按单轮上限截断。
 * @param message 原始消息
 * @param turnChars 单轮字符上限
 * @returns 窗口轮次；不可用 undefined
 */
function toDriftTurn(
  message: TitleDriftSourceMessage | undefined,
  turnChars: number,
): TitleDriftTurn | undefined {
  if (!message) {
    return undefined;
  }
  const role = message.role === 'assistant' ? 'assistant' : 'user';
  const text = String(message.text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, turnChars);
  return text ? { role, text } : undefined;
}

/**
 * 把窗口渲染为可读上下文（标题重生成与判官共用的稳定格式）。
 * @param turns 窗口轮次
 * @returns 可读上下文
 */
export function renderTitleDriftContext(turns: readonly TitleDriftTurn[]): string {
  return turns
    .map((turn) => `${turn.role === 'user' ? '用户' : '助手'}：${turn.text}`)
    .join('\n\n');
}

/**
 * 构建判官用户提示词：标题 + 最近对话。
 * @param title 当前标题
 * @param recent 最近对话窗口
 * @returns 判官提示词
 */
export function buildTitleDriftJudgePrompt(
  title: string,
  recent: readonly TitleDriftTurn[],
): string {
  return (
    `【当前标题】\n${title.trim() || '（空）'}\n\n` +
    `【最近对话】\n${renderTitleDriftContext(recent) || '（无）'}\n\n` +
    '请判断标题是否仍贴合最近对话。'
  );
}

/** 判为贴合的首 token 集合 */
const FITS_TOKENS = new Set(['fits', 'fit', 'yes', 'true', '是', '符合', '仍符合']);

/** 判为漂移的首 token 集合 */
const STALE_TOKENS = new Set(['stale', 'drift', 'drifted', 'no', 'false', '否', '不符合', '漂移', '已漂移']);

/**
 * 解析判官输出：优先识别 0~1 拟合概率（<0.5 判漂移），否则识别 FITS/STALE 首 token。
 * @param raw 模型原始输出
 * @returns 是否漂移；无法解析 undefined
 */
export function parseTitleDriftVerdict(raw: string): boolean | undefined {
  const text = String(raw ?? '').trim().toLowerCase();
  if (!text) {
    return undefined;
  }
  const probability = /\b(0?\.\d+|1(?:\.0+)?|0)\b/.exec(text);
  if (probability) {
    const value = Number(probability[1]);
    if (Number.isFinite(value) && value >= 0 && value <= 1) {
      return value < 0.5;
    }
  }
  const first = text.split(/[\s,.;:!?，。；：！？]+/).filter(Boolean)[0] ?? '';
  if (FITS_TOKENS.has(first)) {
    return false;
  }
  if (STALE_TOKENS.has(first)) {
    return true;
  }
  return undefined;
}
