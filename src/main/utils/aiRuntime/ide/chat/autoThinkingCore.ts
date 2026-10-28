/**
 * autoThinkingCore — auto-thinking 难度分类纯核心（洋葱圈 Core 层）
 * ：将用户最近请求交给主模型做一次轻量分类（temperature 0、≤200 token 输出），
 * 按难度映射思考档位——简单问题不浪费推理 token，复杂问题自动升档。
 * LLM 调用由宿主执行，核心只负责提示词构建、响应解析与档位映射（纯函数）。
 */
// info 策略钩子总线：判官拒答（触发候选回退）时发射观测事件（fire-and-forget）
import { emitObserve } from '../../core/strategy-events/strategyEventBus';
import { STRATEGY_OBSERVE_ERROR_CLASSIFIED } from '../../core/strategy-events/eventTypes';

/** 难度分类结果 */
export type AutoThinkingDifficulty = 'low' | 'medium' | 'high';

// info 分类决策类型：difficulty 之外新增 refusal（判官拒答）——宿主捕获拒答错误后回退下一候选模型重试一次
export type AutoThinkingClassification = AutoThinkingDifficulty | 'refusal';

// info 判官拒绝话术特征（判官未按单档位词输出且命中拒绝语义时判定为拒答，触发候选回退）
const AUTO_THINKING_REFUSAL_PATTERNS: RegExp[] = [
  /\bcannot\b/i,
  /\bcan't\b/i,
  /\bcannot't\b/i,
  /\bunable\b/i,
  /\brefuse\b/i,
  /\bnot able\b/i,
  /\bwill not\b/i,
  /\bwon't\b/i,
  /\bsorry\b/i,
  /\bapolog/i,
  /无法/,
  /不能/,
  /难以/,
  /抱歉/,
  /拒绝/,
  /不予/,
];

// info 中文/英文档位答案特征（命中即按档位解析，不进入拒答判定）
const AUTO_THINKING_LEVEL_HINT_PATTERN = /简单|低|容易|复杂|高|困难|\b(?:low|medium|high)\b/;

/**
 * 识别判官拒答输出：不含任何档位答案特征且命中拒绝话术特征时判定为拒答。
 * 档位答案优先（含档位词的响应即便夹带其他表述也按档位解析，不误判为拒答）；
 * 空响应与非档位非拒绝输出不算拒答（分别由宿主空响应分支与 medium 回退既有路径处理）。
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

/** 分类器超时（分类是请求前的额外一跳；15s 与辅助 judge 判定同量级，慢网关实测往返可达 7s） */
export const AUTO_THINKING_CLASSIFIER_TIMEOUT_MS = 15_000;

/** 分类器输出预算（回答限定一个单词，200 token 富余） */
export const AUTO_THINKING_CLASSIFIER_MAX_OUTPUT_TOKENS = 200;

/** 分类器输入截断上限（分类只需语义概貌，长输入截头即可） */
export const AUTO_THINKING_INPUT_MAX_CHARS = 4000;

/** 分类失败时的回退档位（与全局思考档位缺省一致，保持既有行为） */
export const AUTO_THINKING_FALLBACK_LEVEL: 'low' | 'medium' | 'high' | 'max' = 'high';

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
    emitObserve(
      STRATEGY_OBSERVE_ERROR_CLASSIFIED,
      {
        phase: 'auto-thinking-classifier',
        action: 'refusal-fallback',
        retryable: true,
        truncated: false,
        transport: 'classifier',
        cont: false,
        reason: '判官输出拒绝话术，回退下一候选模型',
      },
      {},
    );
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
