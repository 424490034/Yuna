/**
 * discussionModerator — 主持人模式调度分析模块
 *
 * 每轮用户语音后由主持人（小模型）分析：
 * 结合角色名录 + 近期历史决定本轮调用哪些专家（≤2）、主持人是否插话、是否收敛。
 * 分析失败（非法 JSON / 异常 / 超时）一律返回 null，调用方降级为单助手直答，讨论不中断。
 */

/** 主持人分析回调（依赖注入窄接口；默认接 chatDeps 的 generateOnce） */
export type ModeratorAnalyzeFn = (opts: {
  /** 系统提示词（含角色名录与输出格式约定） */
  system: string;
  /** 对话消息（user 携带问题与近期历史） */
  messages: { role: 'user' | 'assistant'; content: string }[];
  /** 最大输出 token */
  maxOutputTokens: number;
  /** 中止信号 */
  abortSignal?: AbortSignal;
}) => Promise<string>;

/** 主持人决策 */
export interface ModeratorDecision {
  /** 本轮待发言专家 id（最多 2 个，收敛时为空） */
  nextSpeakers: string[];
  /** 主持人本轮是否插话/引导 */
  moderatorSpeaks: boolean;
  /** 主持人插话/引导文本（moderatorSpeaks=true 时存在） */
  moderatorText?: string;
  /** 是否收敛（true 时调用方走收敛流程） */
  converge: boolean;
}

/** 主持人分析输入 */
export interface ModeratorAnalysisInput {
  /** 当前用户输入（最新转写文本） */
  question: string;
  /** 近期历史（主持人视角摘要输入，最新在后） */
  history: { role: 'user' | 'assistant'; text: string }[];
  /** 角色名录文本（moderatorRoster 构建） */
  roster: string;
  /** 合法专家 id 白名单（名录内的 assignmentKey/ id） */
  validIds: string[];
  /** 讨论深度 */
  depth: 1 | 2 | 3;
}

/** 分析默认超时（毫秒） */
const ANALYZE_TIMEOUT_MS = 20000;

/** 主持人分析系统提示词（名录 + 输出 JSON 格式约定） */
function buildModeratorAnalysisPrompt(input: ModeratorAnalysisInput): string {
  const roster = input.roster || '- 无可用角色';
  return [
    '你是多人语音讨论的主持人。你的职责是调度讨论节奏，不替专家作答。',
    `讨论深度：${input.depth}（1 简洁 / 2 均衡 / 3 深入）。`,
    '',
    '可用专家名录（assignmentKey 即发言 id）：',
    roster,
    '',
    '调度规则：',
    '- 每轮最多点名 2 名专家（nextSpeakers），按发言顺序排列。',
    '- 需要引导、追问、纠偏或阶段总结时由主持人插话（moderatorSpeaks=true 并给 moderatorText）。',
    '- 讨论已充分覆盖问题或用户要求结论时置 converge=true，nextSpeakers 留空。',
    '- 只从名录中的专家里点名；不确定时宁可少点。',
    '',
    '只输出一个 JSON 对象，不要输出其他内容：',
    '{"nextSpeakers":["<assignmentKey>"],"moderatorSpeaks":true,"moderatorText":"<插话，可为空>","converge":false}',
  ].join('\n');
}

/** 宽松 JSON 提取（剥离代码围栏与前后噪声，取首个平衡大括号段） */
function extractJson(raw: string): unknown {
  const cleaned = raw.replace(/```(?:json)?/g, '');
  const start = cleaned.indexOf('{');
  if (start < 0) {
    return null;
  }
  let depth = 0;
  for (let i = start; i < cleaned.length; i++) {
    if (cleaned[i] === '{') {
      depth++;
    } else if (cleaned[i] === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(cleaned.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/** 归一化专家 id（小写并去除 -/_ 分隔符差异） */
function normalizeExpertId(id: string): string {
  return id.toLowerCase().replace(/[-_]/g, '');
}

/**
 * 将模型输出的专家 id 解析到合法名录 id（导出供编排层复用）
 * 匹配顺序：全等 → 归一化全等（-/_ 变体）→ 归一化前缀（模型常输出短 id，如 backend → backend-expert）；未命中丢弃，最多 limit 个且去重
 */
export function resolveSpeakers(rawIds: unknown, validIds: string[], limit = 2): string[] {
  if (!Array.isArray(rawIds)) {
    return [];
  }
  const exactSet = new Set(validIds);
  const normMap = new Map<string, string>();
  for (const valid of validIds) {
    const norm = normalizeExpertId(valid);
    if (!normMap.has(norm)) {
      normMap.set(norm, valid);
    }
  }
  const out: string[] = [];
  for (const raw of rawIds) {
    if (out.length >= limit) {
      break;
    }
    if (typeof raw !== 'string' || raw.length === 0) {
      continue;
    }
    const norm = normalizeExpertId(raw);
    const normHit = normMap.get(norm);
    const prefixHit = validIds.find((v) => !out.includes(v) && normalizeExpertId(v).startsWith(norm));
    const hit = exactSet.has(raw) && !out.includes(raw) ? raw : normHit && !out.includes(normHit) ? normHit : prefixHit;
    if (hit) {
      out.push(hit);
    }
  }
  return out;
}

/**
 * 主持人分析：返回决策；任何失败（解析失败/异常/超时）返回 null
 * 调用方以 null 触发单助手直答降级，讨论不中断
 * @param externalSignal 外部中止信号（VAD 打断/结束收敛；与超时任一触发即中止，中止的 null 由调用方按打断语义处理）
 */
export async function analyzeModerator(
  input: ModeratorAnalysisInput,
  deps: { analyzeOnce: ModeratorAnalyzeFn },
  externalSignal?: AbortSignal,
): Promise<ModeratorDecision | null> {
  // 超时控制：20s 未返回即视为分析失败；外部信号（打断/收敛）任一触发即中止
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ANALYZE_TIMEOUT_MS);
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort);
  try {
    // 近期历史压成对话行（最新在后，主持人只需概览）
    const historyText = input.history
      .slice(-10)
      .map((m) => `${m.role === 'user' ? '用户' : '讨论'}：${m.text}`)
      .join('\n');

    const raw = await deps.analyzeOnce({
      system: buildModeratorAnalysisPrompt(input),
      messages: [
        {
          role: 'user',
          content: `近期讨论：\n${historyText || '（无）'}\n\n用户最新输入：\n${input.question}`,
        },
      ],
      // info 思考模型思考 token 计入输出预算：512 会被挤空导致正文为空，给足余量
      maxOutputTokens: 2048,
      abortSignal: controller.signal,
    });

    const parsed = extractJson(raw) as {
      nextSpeakers?: unknown;
      moderatorSpeaks?: unknown;
      moderatorText?: unknown;
      converge?: unknown;
    } | null;
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }

    // 专家 id 归一化解析（-/_ 变体与短 id 前缀映射到合法名录 id）+ ≤2 截断 + 去重
    const speakers = resolveSpeakers(parsed.nextSpeakers, input.validIds);
    const converge = parsed.converge === true;

    // 收敛优先：忽略 nextSpeakers 与插话
    if (converge) {
      return { nextSpeakers: [], moderatorSpeaks: false, converge: true };
    }

    const moderatorSpeaks = parsed.moderatorSpeaks === true;
    return {
      nextSpeakers: speakers,
      moderatorSpeaks,
      moderatorText: moderatorSpeaks && typeof parsed.moderatorText === 'string' ? parsed.moderatorText : undefined,
      converge: false,
    };
  } catch {
    // 分析失败降级（含 abort 超时/外部打断）
    return null;
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}
