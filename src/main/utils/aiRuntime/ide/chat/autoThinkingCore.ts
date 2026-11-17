/**
 * autoThinkingCore — auto-thinking 难度分类纯核心：宿主执行轻量 LLM 分类，
 * 核心负责提示词构建、响应解析、档位映射与统一判官候选链执行。
 */
// info 策略钩子总线：判官拒答（触发候选回退）时发射观测事件（fire-and-forget）
import { emitObserve } from '../../core/strategy-events/strategyEventBus';
import { STRATEGY_OBSERVE_ERROR_CLASSIFIED } from '../../core/strategy-events/eventTypes';
// info 统一判官基础设施：缓存 / 冷却 / 熔断 / 执行体（Y5 分类迁移接入）
import { JudgmentCache, judgmentFingerprint } from '../../core/judgment/judgmentCache';
import { JudgmentCooldown, JudgmentRunner, JudgmentTimeoutCooldown, type JudgmentAttemptResult, type JudgmentCostGate, type JudgmentCostGateEvent, type JudgmentTimeoutEvent } from '../../core/judgment/judgmentRunner';
import { JudgmentCircuit } from '../../core/judgment/judgmentCircuit';
import { preprocessTinyMessage } from '../../core/tinyMessagePreprocess';
/** 难度分类结果 */
export type AutoThinkingDifficulty = 'low' | 'medium' | 'high';

// info 分类决策类型：difficulty 之外新增 refusal（判官拒答）——宿主捕获拒答错误后回退下一候选模型重试一次
export type AutoThinkingClassification = AutoThinkingDifficulty | 'refusal';

// info 判官拒绝话术特征（判官未按单档位词输出且命中拒绝语义时判定为拒答，触发候选回退）
const AUTO_THINKING_REFUSAL_PATTERNS: RegExp[] = [
  /\bcannot\b/i, /\bcan't\b/i, /\bcannot't\b/i, /\bunable\b/i, /\brefuse\b/i, /\bnot able\b/i,
  /\bwill not\b/i, /\bwon't\b/i, /\bsorry\b/i, /\bapolog/i, /无法/, /不能/, /难以/, /抱歉/, /拒绝/, /不予/,
];

// info 中文/英文档位答案特征（命中即按档位解析，不进入拒答判定）
const AUTO_THINKING_LEVEL_HINT_PATTERN = /简单|低|容易|复杂|高|困难|\b(?:low|medium|high)\b/;

/**
 * 识别判官拒答输出：不含档位词且命中拒绝话术时判定为拒答（档位词优先，不误判）。
 */
export function isAutoThinkingRefusal(text: string): boolean {
  if (AUTO_THINKING_LEVEL_HINT_PATTERN.test(text)) {
    return false;
  }
  return AUTO_THINKING_REFUSAL_PATTERNS.some((pattern) => pattern.test(text));
}

/** 判官拒答错误（宿主捕获后回退下一候选模型重试一次；全部候选拒答后走既有 high 档兜底，判定调用总数不超过候选链长度） */
export class AutoThinkingRefusalError extends Error {
  constructor() {
    super('auto-thinking 分类器拒答（判官输出拒绝话术）');
    this.name = 'AutoThinkingRefusalError';
  }
}

/** 分类器超时（分类是请求前的额外一跳；4s 上限避免慢网关阻塞主轮） */
export const AUTO_THINKING_CLASSIFIER_TIMEOUT_MS = 4_000;

/** 分类器输出预算（回答限定一个单词，200 token 富余） */
export const AUTO_THINKING_CLASSIFIER_MAX_OUTPUT_TOKENS = 200;

/** 分类器输入截断上限（分类只需语义概貌，长输入截头即可） */
export const AUTO_THINKING_INPUT_MAX_CHARS = 4000;

/** 分类失败时的回退档位（与全局思考档位缺省一致，保持既有行为） */
export const AUTO_THINKING_FALLBACK_LEVEL: 'low' | 'medium' | 'high' | 'max' = 'high';

/**
 * 分类失败时的回退档位：优先沿用该线程上次成功分类值，缺失时才用固定 high
 * @param lastSuccessful 线程上次成功分类档位
 * @returns 回退档位
 */
export function resolveAutoThinkingFallback(
  lastSuccessful: AutoThinkingDifficulty | undefined,
): AutoThinkingDifficulty {
  return lastSuccessful ?? (AUTO_THINKING_FALLBACK_LEVEL === 'max' ? 'high' : AUTO_THINKING_FALLBACK_LEVEL);
}

/** 分类器 system 提示词（输出限定单词；档位判据三档成文） */
export const AUTO_THINKING_CLASSIFIER_SYSTEM_PROMPT = [
  'You classify the complexity of a user request for a coding agent.',
  'Reply with exactly one word: low, medium, or high.',
  '- low: trivial lookups, single tiny edits, simple factual questions, format-only changes',
  '- medium: normal feature work, refactors within a few files, debugging with clear symptoms',
  '- high: architecture design, cross-module changes, hard debugging, performance work, long multi-step tasks',
].join('\n');

/** 构建分类器输入（截断 + 边界标签包裹，防历史内容伪造系统指令） */
export function buildAutoThinkingClassifierPrompt(lastUserText: string): string {
  const trimmed = lastUserText.trim();
  const bounded =
    trimmed.length > AUTO_THINKING_INPUT_MAX_CHARS
      ? `${trimmed.slice(0, AUTO_THINKING_INPUT_MAX_CHARS)}\n…（超长部分已省略）`
      : trimmed;
  return `<user_request>\n${bounded}\n</user_request>\n\nClassify the complexity. Reply with one word only.`;
}

/**
 * 从分类器响应解析分类决策（首个 low/medium/high 词 → 中文响应兜底映射 → 其余回退 medium；
 * 判官输出拒绝话术时返回 refusal，由档位映射层抛出拒答错误交宿主回退下一候选模型）
 */
export function parseAutoThinkingDifficulty(text: string): AutoThinkingClassification {
  // info 拒答识别先于兜底映射：拒绝话术不得静默映射成 medium（会跳过候选回退）
  if (isAutoThinkingRefusal(text)) {
    // info 观测：分类器拒答（宿主捕获后回退下一候选模型重试一次）
    emitObserve(STRATEGY_OBSERVE_ERROR_CLASSIFIED, {
      phase: 'auto-thinking-classifier', action: 'refusal-fallback', retryable: true,
      truncated: false, transport: 'classifier', cont: false,
      reason: '判官输出拒绝话术，回退下一候选模型',
    }, {});
    return 'refusal';
  }

  const normalized = text.toLowerCase();
  const match = /\b(low|medium|high)\b/.exec(normalized);
  if (match) {
    return match[1] as AutoThinkingDifficulty;
  }
  // info 中文响应兜底（模型未按单英文词输出时）
  if (/简单|低|容易/.test(normalized)) {
    return 'low';
  }
  if (/复杂|高|困难/.test(normalized)) {
    return 'high';
  }
  return 'medium';
}

/**
 * 难度 → 思考档位映射（auto 不升 max：max 是用户显式选择档，分类只覆盖低/中/高三档）。
 * refusal 不是档位答案：抛出拒答错误，宿主捕获后回退下一候选模型重试一次，
 * 全部候选拒答后走既有 high 档兜底（候选链有限，判定调用不无限重试）。
 */
export function resolveAutoThinkingLevel(
  difficulty: AutoThinkingClassification,
): 'low' | 'medium' | 'high' {
  if (difficulty === 'refusal') {
    throw new AutoThinkingRefusalError();
  }
  return difficulty;
}

/** 统一判官分类候选（判定候选链单项） */
export interface AutoThinkingJudgeCandidate {
  /** 候选标识（模型 ID；缓存/冷却/熔断按此维度隔离） */
  id: string;
  /** 模型调用体（输入分类提示词与中止信号，返回原始文本或带用量的结果） */
  run: (prompt: string, signal: AbortSignal) => Promise<string | JudgmentAttemptResult>;
}

/** 统一判官分类执行体依赖（缓存/冷却/熔断/超时实例组） */
export interface AutoThinkingJudgeDeps {
  /** 判定结果缓存（提示词指纹 × 候选 → 档位） */
  cache: JudgmentCache<AutoThinkingDifficulty>;
  /** 候选拒绝冷却（持久性拒绝后 5min 内跳过） */
  cooldown: JudgmentCooldown;
  /** 连续拒绝熔断（多候选链防反复撞墙） */
  circuit: JudgmentCircuit;
  /** 候选超时冷却（卡死候选短时跳过；缺省不冷却，测试可注入隔离实例） */
  timeout?: JudgmentTimeoutCooldown;
  /** 单次分类调用硬超时（缺省取分类器既有 4s 上限） */
  attemptTimeoutMs?: number;
  /** 超时可观测回调（仅真实超时触发一次） */
  onTimeout?: (event: JudgmentTimeoutEvent) => void;
}

/** 统一判官分类入参 */
export interface AutoThinkingJudgeOptions {
  /** 用户最近请求文本（内部做与宿主同口径的小模型预处理） */
  lastUserText: string;
  /** 判定候选链（首个成功者生效，拒绝/失败换下一候选） */
  candidates: readonly AutoThinkingJudgeCandidate[];
  /** 是否启用结果缓存（缺省 true：同输入不重复调模型） */
  useCache?: boolean;
  /** 执行体依赖（缺省模块级共享实例，测试可注入隔离实例） */
  deps?: AutoThinkingJudgeDeps;
  /** 成本门（缺省不设成本门；宿主按线程预算注入） */
  costGate?: JudgmentCostGate;
  /** 成本门事件（可观测） */
  onCostGate?: (event: JudgmentCostGateEvent) => void;
}

/** 统一判官分类结论 */
export interface AutoThinkingJudgeOutcome {
  /** 分类档位（全部候选未判定时为 undefined，宿主走既有 high 兜底） */
  level: AutoThinkingDifficulty | undefined;
  /** 实际生效候选标识（缓存命中/模型成功时存在） */
  candidateId: string | undefined;
  /** 模型调用总次数（缓存命中不计） */
  calls: number;
}

/** 模块级共享判官依赖（生产路径：跨请求复用缓存/冷却/熔断/超时状态） */
const sharedAutoThinkingJudgeDeps: AutoThinkingJudgeDeps = {
  cache: new JudgmentCache<AutoThinkingDifficulty>(),
  cooldown: new JudgmentCooldown(),
  circuit: new JudgmentCircuit(),
  timeout: new JudgmentTimeoutCooldown(),
  attemptTimeoutMs: AUTO_THINKING_CLASSIFIER_TIMEOUT_MS,
  // info 观测：候选硬超时（冷却窗口内只打点一次，不刷屏）
  onTimeout: (event) =>
    emitObserve(
      STRATEGY_OBSERVE_ERROR_CLASSIFIED,
      {
        phase: 'auto-thinking-classifier', action: 'timeout-cooldown', retryable: false,
        truncated: false, transport: 'classifier', cont: false,
        reason: `判官候选超时（${event.timeoutMs}ms），冷却 ${event.cooldownMs}ms`,
      },
      {},
    ),
};

/**
 * auto-thinking 难度分类统一判官入口（候选链语义与宿主内联实现一致）：
 * 逐候选经统一 runner 执行（缓存命中 → 冷却/熔断守卫 → 瞬态重试模型调用 →
 * 解析映射），拒答/空响应/失败换下一候选；全部候选未判定时返回 undefined
 * （high 兜底与 fallbackUsed 观测由宿主既有路径发射，此处不重复打点）。
 */
export async function classifyAutoThinkingViaJudge(
  options: AutoThinkingJudgeOptions,
): Promise<AutoThinkingJudgeOutcome> {
  const deps = options.deps ?? sharedAutoThinkingJudgeDeps;
  const runner = new JudgmentRunner<AutoThinkingDifficulty>({
    cache: deps.cache,
    cooldown: deps.cooldown,
    circuit: deps.circuit,
    timeoutCooldown: deps.timeout,
    attemptTimeoutMs: deps.attemptTimeoutMs,
    onTimeout: deps.onTimeout,
  });
  const costGateOptions = { ...(options.costGate ? { costGate: options.costGate } : {}), ...(options.onCostGate ? { onCostGate: options.onCostGate } : {}) };
  // info 输入预处理与宿主同口径：小模型噪声清洗后再截断包标签
  const prompt = buildAutoThinkingClassifierPrompt(preprocessTinyMessage(options.lastUserText));
  let calls = 0;
  for (const candidate of options.candidates) {
    const outcome = await runner.run({
      cacheKey: `${candidate.id}:${judgmentFingerprint(prompt)}`,
      candidateId: candidate.id,
      ...costGateOptions,
      run: async (signal) => {
        calls += 1;
        const result = await candidate.run(prompt, signal);
        const text = typeof result === 'string' ? result : result.text;
        // info 空响应按候选失败处理（与宿主口径一致：换下一候选，不落缓存）
        if (!text.trim()) {
          throw new Error('auto-thinking 分类器空响应');
        }
        return typeof result === 'string' ? text : result;
      },
      // info 档位映射沿用领域解析：拒答错误由 runner 归入候选失败，换下一候选
      parse: (raw) => resolveAutoThinkingLevel(parseAutoThinkingDifficulty(raw)),
      useCache: options.useCache,
    });
    if (outcome.source === 'cache' || outcome.source === 'model') {
      return { level: outcome.value, candidateId: candidate.id, calls };
    }
  }
  return { level: undefined, candidateId: undefined, calls };
}
