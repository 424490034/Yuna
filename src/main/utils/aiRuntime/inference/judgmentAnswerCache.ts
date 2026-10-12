/**
 * judgmentAnswerCache — 判定答案缓存 + 候选拒绝冷却（洋葱圈纯核心）
 * 每个判定请求拆成「状态 + 逐条问题」：状态按规范化 JSON 取 sha256，问题按
 * (name, type, instruction, criteria) 逐条缓存；重复状态下的已答问题本地命中，
 * 只有未答问题才发往 provider。候选被 401/402/403 直接拒绝后进入 5min 冷却，
 * 避免每次判定重建候选链时重复付费并空转凭据轮换。
 */

import crypto from 'node:crypto';

/** 候选拒绝冷却时长（毫秒） */
export const CANDIDATE_REJECTION_COOLDOWN_MS = 5 * 60 * 1000;

/** 缓存状态条目上限（超出按最久未用淘汰） */
export const DEFAULT_MAX_CACHED_STATES = 64;

/** 判定问题定义（与判定请求契约一致的最小形状） */
export interface JudgmentQuestion {
  type: string;
  instructions: string;
  criteria?: unknown;
}

/** 规范化 JSON 序列化（对象键排序，保证同构状态取到同一 sha256） */
export function stableStringifyJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringifyJson(item)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${stableStringifyJson(record[key])}`)
    .join(',')}}`;
}

/** 状态字面量 → sha256（缓存主键） */
export function canonicalStateKey(value: unknown): string {
  return crypto
    .createHash('sha256')
    .update(stableStringifyJson(value))
    .digest('hex');
}

/** 问题键：name + 类型 + 指令 + 判据（criteria 缺失统一为 null，与 SQL NULL 不碰撞语义一致） */
export function questionKeyOf(name: string, question: JudgmentQuestion): string {
  return stableStringifyJson({
    name,
    type: question.type,
    instruction: question.instructions,
    criteria: question.criteria ?? null,
  });
}

/** 判定答案为任意可序列化结构（调用方定义） */
export type JudgmentAnswer = unknown;

/** 缓存命中结果 */
export interface CachedJudgmentAnswers {
  /** 已答问题：name → answer */
  answers: Record<string, JudgmentAnswer>;
  /** 未答问题名（仅这些需要发往 provider） */
  pending: string[];
}

/** 进程内判定答案缓存（状态 × 模型 → 问题 → 答案） */
export class JudgmentAnswerCache {
  /** stateKey+model → (questionKey → answer) */
  private readonly entries = new Map<string, Map<string, JudgmentAnswer>>();

  constructor(private readonly maxStates: number = DEFAULT_MAX_CACHED_STATES) {}

  /** 状态+模型维度的桶（命中即刷新 LRU 顺序） */
  private bucket(stateKey: string, model: string): Map<string, JudgmentAnswer> {
    const key = `${stateKey}\u0000${model}`;
    const existing = this.entries.get(key);
    if (existing) {
      this.entries.delete(key);
      this.entries.set(key, existing);
      return existing;
    }
    const created = new Map<string, JudgmentAnswer>();
    this.entries.set(key, created);
    if (this.entries.size > this.maxStates) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) {
        this.entries.delete(oldest);
      }
    }
    return created;
  }

  /** 查已答问题并给出未答清单（只发未答问题） */
  lookup(
    stateKey: string,
    model: string,
    questions: Readonly<Record<string, JudgmentQuestion>>,
  ): CachedJudgmentAnswers {
    const bucket = this.bucket(stateKey, model);
    const answers: Record<string, JudgmentAnswer> = {};
    const pending: string[] = [];
    for (const name of Object.keys(questions)) {
      const cached = bucket.get(questionKeyOf(name, questions[name]));
      if (cached === undefined) {
        pending.push(name);
      } else {
        answers[name] = cached;
      }
    }
    return { answers, pending };
  }

  /** 记录本轮作答（逐条问题键写入同一状态桶） */
  record(
    stateKey: string,
    model: string,
    questions: Readonly<Record<string, JudgmentQuestion>>,
    answers: Readonly<Record<string, JudgmentAnswer>>,
  ): void {
    const bucket = this.bucket(stateKey, model);
    for (const name of Object.keys(answers)) {
      const question = questions[name];
      if (!question) {
        continue;
      }
      bucket.set(questionKeyOf(name, question), answers[name]);
    }
  }

  /** 已缓存状态数量（可观测/测试用） */
  size(): number {
    return this.entries.size;
  }

  /** 清空缓存 */
  clear(): void {
    this.entries.clear();
  }
}

/** 是否为「候选被直接拒绝」类状态码（凭据失效 / 计费上限 / 无权限） */
export function isCandidateRejectionStatus(status: number): boolean {
  return status === 401 || status === 402 || status === 403;
}

/** 候选拒绝冷却表（候选 ID → 冷却截止时间） */
export class ModelCandidateCooldown {
  private readonly until = new Map<string, number>();

  constructor(private readonly cooldownMs: number = CANDIDATE_REJECTION_COOLDOWN_MS) {}

  /** 标记候选被拒绝；非 401/402/403 忽略（返回是否已进入冷却） */
  markRejected(candidateId: string, status: number, now: number = Date.now()): boolean {
    if (!isCandidateRejectionStatus(status)) {
      return false;
    }
    this.until.set(candidateId, now + this.cooldownMs);
    return true;
  }

  /** 候选是否仍在冷却 */
  isCoolingDown(candidateId: string, now: number = Date.now()): boolean {
    const deadline = this.until.get(candidateId);
    if (deadline === undefined) {
      return false;
    }
    if (deadline <= now) {
      this.until.delete(candidateId);
      return false;
    }
    return true;
  }

  /** 过滤出当前可用候选（保持原顺序） */
  filterAvailable<T extends string>(candidateIds: readonly T[], now: number = Date.now()): T[] {
    return candidateIds.filter((id) => !this.isCoolingDown(id, now));
  }

  /** 清空冷却记录 */
  clear(): void {
    this.until.clear();
  }
}
