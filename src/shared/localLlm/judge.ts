/**
 * 评审模型（judge）：让一个模型读同一任务的两个回答，判断哪个更好。用于写作基准与对比。
 */

// 裁决（候选术语）：a = 候选 a 胜
export type JudgeWinner = 'a' | 'b' | 'tie';

// 一条裁决
export interface JudgeVerdict {
  winner: JudgeWinner;
  reason: string;
  // 评审模型名称
  model: string;
  // ISO 时间
  at: string;
  // 正反两次判断结果一致时为 true；不一致为 false（并按平局处理）；只评一次时缺省
  consistent?: boolean;
}

// 上限
export const JUDGE_REASON_MAX = 600;
export const JUDGE_CRITERIA_MAX = 2000;
export const JUDGE_MAX_ITEMS = 2000;

// 默认评审标准
export const DEFAULT_JUDGE_CRITERIA =
  'Which response does the task better? Judge accuracy, helpfulness and how well it follows the instructions; for writing, also prose quality, voice and vividness. Length is not quality.';

// 一对要评审的回答
export interface JudgeItem {
  key: string;
  task: string;
  a: string;
  b: string;
}

// 来源
export type JudgeSource = 'compare' | 'wbench';

// 评审任务
export interface JudgeJob {
  source: JudgeSource;
  sourceId: string;
  modelId: string;
  criteria: string;
  // 正反各问一次；两次不一致按平局
  bothOrders: boolean;
  items: JudgeItem[];
}

// 任务进度
export interface JudgeProgress {
  jobId: string;
  source: JudgeSource;
  sourceId: string;
  done: number;
  total: number;
  note: string | null;
  // 任务结束时设置：'done' / 'stopped' / 错误信息
  ended?: 'done' | 'stopped' | { error: string };
}

// 一条裁决事件
export interface JudgeVerdictEvent {
  jobId: string;
  source: JudgeSource;
  sourceId: string;
  key: string;
  verdict: JudgeVerdict;
}

// 超长回答截取首尾
export function clipForJudge(text: string, max = 12000): string {
  if (text.length <= max) return text;
  const half = Math.floor((max - 40) / 2);
  return `${text.slice(0, half)}\n\n[... ${(text.length - 2 * half).toLocaleString()} characters left out ...]\n\n${text.slice(-half)}`;
}

// 给评审模型的消息
export function judgeMessages(
  task: string,
  first: string,
  second: string,
  criteria: string,
): { role: 'system' | 'user'; content: string }[] {
  const system =
    'You are a fair, strict judge comparing two responses to the same task. Read both fully. Do not let their order or length sway you. ' +
    'Answer with JSON only, no other text: {"reason": "<one or two sentences>", "winner": "1" | "2" | "tie"}.';
  const user =
    `${criteria.trim() || DEFAULT_JUDGE_CRITERIA}\n\n` +
    `<task>\n${clipForJudge(task, 8000)}\n</task>\n\n<response_1>\n${clipForJudge(first)}\n</response_1>\n\n<response_2>\n${clipForJudge(second)}\n</response_2>`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

// 去掉思考段
function stripThinking(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .replace(/^[\s\S]*<\/think>/, '')
    .trim();
}

// 解析评审回答：'1' / '2' / 'tie' 与理由；无裁决返回 null
export function parseJudgeAnswer(raw: string): { pick: '1' | '2' | 'tie'; reason: string } | null {
  const text = stripThinking(raw);
  const norm = (v: unknown): '1' | '2' | 'tie' | null => {
    const s = String(v ?? '')
      .trim()
      .toLowerCase()
      .replace(/^response[\s_]*/, '');
    return s === '1' || s === 'a' || s === 'first'
      ? '1'
      : s === '2' || s === 'b' || s === 'second'
        ? '2'
        : s === 'tie' || s === 'draw' || s === 'equal'
          ? 'tie'
          : null;
  };
  const cut = (r: string): string => r.replace(/\s+/g, ' ').trim().slice(0, JUDGE_REASON_MAX);
  const objects = text.match(/\{[^{}]*\}/g) ?? [];
  for (const o of objects.reverse()) {
    try {
      const j = JSON.parse(o) as { winner?: unknown; reason?: unknown };
      const pick = norm(j.winner);
      if (pick) return { pick, reason: cut(typeof j.reason === 'string' ? j.reason : '') };
    } catch {
      // 不是 JSON，看下一个
    }
  }
  const m = text.match(/winner\W{0,4}(?:is\s+)?(?:response[\s_]*)?(1|2|tie|a|b)\b/i);
  if (m) {
    const pick = norm(m[1]);
    if (pick) return { pick, reason: cut(text.replace(m[0], '')) };
  }
  return null;
}

// 展示的 pick 换算为候选术语（swapped = 候选 b 被展示为第一个）
export function winnerOf(pick: '1' | '2' | 'tie', swapped: boolean): JudgeWinner {
  if (pick === 'tie') return 'tie';
  return (pick === '1') !== swapped ? 'a' : 'b';
}

// 正反两次裁决合并：一致取相同胜者，否则平局
export function combineOrders(
  first: { winner: JudgeWinner; reason: string },
  second: { winner: JudgeWinner; reason: string },
): { winner: JudgeWinner; reason: string; consistent: boolean } {
  if (first.winner === second.winner) {
    return { winner: first.winner, reason: first.reason, consistent: true };
  }
  return {
    winner: 'tie',
    reason: `Changed its mind when the order was swapped. First: ${first.reason || first.winner}`.slice(
      0,
      JUDGE_REASON_MAX,
    ),
    consistent: false,
  };
}

// 校验存储的裁决；无效返回 null
export function cleanVerdict(v: unknown): JudgeVerdict | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (o.winner !== 'a' && o.winner !== 'b' && o.winner !== 'tie') return null;
  if (typeof o.reason !== 'string' || typeof o.model !== 'string' || typeof o.at !== 'string') {
    return null;
  }
  return {
    winner: o.winner,
    reason: o.reason.slice(0, JUDGE_REASON_MAX),
    model: o.model,
    at: o.at,
    ...(typeof o.consistent === 'boolean' ? { consistent: o.consistent } : {}),
  };
}

// 评审与用户的一致度（双方都做了决定的对比，跳过不算）
export function agreement(
  pairs: { vote: string | null; judge?: JudgeVerdict | null }[],
): { both: number; agree: number } {
  let both = 0;
  let agree = 0;
  for (const p of pairs) {
    if (!p.judge || !p.vote || p.vote === 'skip') continue;
    both += 1;
    if (p.vote === p.judge.winner) agree += 1;
  }
  return { both, agree };
}

// 校验并裁剪评审任务
export function cleanJob(raw: unknown): JudgeJob {
  const j = (raw ?? {}) as Partial<JudgeJob>;
  if (j.source !== 'compare' && j.source !== 'wbench') throw new Error('无效的评审任务。');
  if (typeof j.sourceId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(j.sourceId)) {
    throw new Error('无效的评审任务。');
  }
  if (typeof j.modelId !== 'string' || !j.modelId) throw new Error('选择一个评审模型。');
  if (!Array.isArray(j.items) || j.items.length === 0) throw new Error('还没有可评审的回答。');
  if (j.items.length > JUDGE_MAX_ITEMS) {
    throw new Error(`每个任务最多 ${JUDGE_MAX_ITEMS.toLocaleString()} 对。`);
  }
  const items: JudgeItem[] = j.items.map((i) => {
    if (!i || typeof i.key !== 'string' || typeof i.task !== 'string' || typeof i.a !== 'string' || typeof i.b !== 'string') {
      throw new Error('无效的评审任务。');
    }
    return { key: i.key, task: i.task, a: i.a, b: i.b };
  });
  return {
    source: j.source,
    sourceId: j.sourceId,
    modelId: j.modelId,
    criteria: typeof j.criteria === 'string' ? j.criteria.slice(0, JUDGE_CRITERIA_MAX) : '',
    bothOrders: j.bothOrders === true,
    items,
  };
}
