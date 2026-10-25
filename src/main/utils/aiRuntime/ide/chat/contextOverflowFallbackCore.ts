/**
 * contextOverflowFallbackCore — 上下文超限兜底纯核心。
 *
 * 链路：provider 报超限 → 压缩上下文 → 重试同一模型 → 仍失败则按候选顺序降级换模型。
 * 压缩失败不阻断重试（不同模型的上下文窗口可能更大），失败原因逐条进入尝试链。
 */

/** 兜底尝试记录 */
export interface OverflowAttempt {
  /** 本次尝试的模型 */
  modelId: string;
  /** 失败原因 */
  reason: string;
}

/** 兜底结论 */
export interface OverflowFallbackResult {
  /** 是否已解决（压缩后重试成功） */
  resolved: boolean;
  /** 是否已降级换模型 */
  degraded: boolean;
  /** 最终使用的模型 */
  finalModelId: string;
  /** 尝试链 */
  attempts: OverflowAttempt[];
  /** 告警文案（非空表示发生过降级或最终仍失败） */
  warning?: string;
}

/** 兜底输入 */
export interface OverflowFallbackInput {
  /** 首选模型 */
  modelId: string;
  /** 候选降级模型（按优先级） */
  fallbackModelIds?: string[];
  /** 压缩动作（返回压缩后上下文；抛错视为压缩失败） */
  compact: () => Promise<string>;
  /** 重试动作（抛错视为该模型仍失败） */
  retry: (modelId: string) => Promise<void>;
}

/** 归一化错误描述 */
function describeError(error: unknown): string {
  if (error instanceof Error) {
    return error.message || error.name;
  }
  return String(error);
}

/** 归一化候选模型列表：去空、去重并剔除首选模型 */
function normalizeCandidates(modelId: string, fallbackModelIds: readonly string[] | undefined): string[] {
  const seen = new Set<string>([modelId]);
  const out: string[] = [];
  for (const raw of fallbackModelIds ?? []) {
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (!value || seen.has(value)) {
      continue;
    }
    seen.add(value);
    out.push(value);
  }
  return out;
}

/** 渲染尝试链文案（供调用点日志与告警复用） */
export function renderOverflowAttemptChain(attempts: readonly OverflowAttempt[]): string {
  if (attempts.length === 0) {
    return '（无失败记录）';
  }
  return attempts
    .map((item, index) => `${index + 1}) ${item.modelId}: ${item.reason}`)
    .join('；');
}

/**
 * 构造统一尝试计划：首选模型在前，候选去空、去重后按给定顺序追加。
 * 调用点据此逐个真实尝试，而不是只取首个候选。
 */
export function buildOverflowAttemptPlan(
  modelId: string,
  candidateModelIds?: readonly string[],
): string[] {
  return [modelId, ...normalizeCandidates(modelId, candidateModelIds)];
}

/** 追加一条失败尝试（返回新数组，便于跨轮递归透传） */
export function appendOverflowAttempt(
  attempts: readonly OverflowAttempt[] | undefined,
  attempt: OverflowAttempt,
): OverflowAttempt[] {
  return [...(attempts ?? []), attempt];
}

/** 从统一计划中取下一个未尝试模型（按计划顺序，跳过已尝试集合） */
export function pickNextOverflowModel(
  plan: readonly string[],
  triedModelIds: readonly string[],
): string | undefined {
  const tried = new Set(triedModelIds.map((id) => id.trim()));
  for (const candidate of plan) {
    if (!tried.has(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

/** 构造兜底失败告警（含完整尝试链，便于用户与日志定位每个候选的失败原因） */
export function buildOverflowExhaustedWarning(attempts: readonly OverflowAttempt[]): string {
  return `上下文超限兜底失败，全部候选模型均未成功；尝试链：${renderOverflowAttemptChain(attempts)}`;
}

/** 压缩并重试：压缩失败仅记录原因，不阻断重试 */
async function compactAndRetry(
  input: OverflowFallbackInput,
  modelId: string,
  attempts: OverflowAttempt[],
): Promise<boolean> {
  try {
    await input.compact();
  } catch (error) {
    attempts.push({ modelId, reason: `上下文压缩失败：${describeError(error)}` });
  }
  try {
    await input.retry(modelId);
    return true;
  } catch (error) {
    attempts.push({ modelId, reason: describeError(error) });
    return false;
  }
}

/**
 * 执行上下文超限兜底：
 * 首选模型直试 → 压缩后重试同一模型 → 逐个降级候选（每次降级前再压缩一次）；
 * 全部失败时返回 resolved=false 并给出含尝试链的告警。
 */
export async function runOverflowFallback(
  input: OverflowFallbackInput,
): Promise<OverflowFallbackResult> {
  const attempts: OverflowAttempt[] = [];
  const preferred = input.modelId;
  try {
    await input.retry(preferred);
    return { resolved: true, degraded: false, finalModelId: preferred, attempts };
  } catch (error) {
    attempts.push({ modelId: preferred, reason: describeError(error) });
  }
  if (await compactAndRetry(input, preferred, attempts)) {
    return { resolved: true, degraded: false, finalModelId: preferred, attempts };
  }
  const candidates = normalizeCandidates(preferred, input.fallbackModelIds);
  let degraded = false;
  for (const candidate of candidates) {
    degraded = true;
    if (await compactAndRetry(input, candidate, attempts)) {
      return {
        resolved: true,
        degraded: true,
        finalModelId: candidate,
        attempts,
        warning: `上下文超限，已降级切换模型：${preferred} → ${candidate}；尝试链：${renderOverflowAttemptChain(attempts)}`,
      };
    }
  }
  return {
    resolved: false,
    degraded,
    finalModelId: preferred,
    attempts,
    warning: buildOverflowExhaustedWarning(attempts),
  };
}
