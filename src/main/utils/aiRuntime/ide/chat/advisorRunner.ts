/**
 * advisorRunner — 旁路第二模型审阅的守卫管线（IO 执行体入口）。
 *
 * 管线：入口隔离/挂起检查 → 工具结果驱逐 → 增量切分 → 有界装配 →
 * 暂停门控 → 看门狗模型调用（限流/失败退避重试）→ 分级解析 → 循环挂起判定 →
 * 发射守卫 → 隔离登记 → 观测发射。失败 fail-open 返回空数组，绝不抛出。
 */
import { STRATEGY_OBSERVE_SALVAGE_ROUND } from '../../core/strategy-events/eventTypes';
import { emitObserve } from '../../core/strategy-events/strategyEventBus';
import { buildAdvisorReviewInput, parseAdvisorNotes, type AdvisorNote } from './advisorCore';
import { admitAdvisorEmission, resetAdvisorEmission } from './advisorEmissionGuardCore';
import { resetAdvisorDelta, splitAdvisorDelta } from './advisorDeltaSplitCore';
import { evictAdvisorToolResults } from './advisorEvictionCore';
import { isAdvisorSuspended, recordAdvisorLoopOutcome, resetAdvisorLoopGuard } from './advisorLoopGuardCore';
import { callAdvisorModelWithRetry, observeAdvisorDisposition, type AdvisorReviewOptions } from './advisorModelCall';
import { clearAdvisorQuarantine, isAdvisorQuarantined } from './advisorQuarantineCore';

export type { AdvisorReviewOptions } from './advisorModelCall';

/**
 * 执行一次 advisor 审阅：守卫管线（驱逐→切分→看门狗调用→解析→挂起判定→发射守卫）。
 * 失败（网络/模型异常）返回空数组，绝不抛出（调用方为 fire-and-forget）。
 */
export async function runAdvisorReview(options: AdvisorReviewOptions): Promise<AdvisorNote[]> {
  // 线程级守卫基（隔离舱/挂起/切分/发射共用的键；无线程时回退作用域键防跨工作区串扰）
  const basis = options.threadId || options.scopeKey || 'advisor-anonymous';
  // 审阅起始时间（驱逐观测耗时用）
  const startedAt = Date.now();
  try {
    // 入口隔离检查：配额冷却期内直接短路
    if (isAdvisorQuarantined(basis)) {
      return [];
    }
    // 入口挂起检查：循环守卫挂起期内跳过审阅
    if (isAdvisorSuspended(basis)) {
      return [];
    }
    // 工具结果驱逐：大工具结果按预算裁剪（保留头尾）
    const eviction = evictAdvisorToolResults(options.transcript, options.evictionBudgetBytes);
    // 驱逐观测：发生驱逐时发射 salvage 观测（块数/字节可追溯）
    if (eviction.evicted.length > 0) {
      emitObserve(
        STRATEGY_OBSERVE_SALVAGE_ROUND,
        {
          roundIndex: eviction.evicted.length,
          action: 'advisor-evict',
          ageMs: Date.now() - startedAt,
          maxBytes: eviction.evicted.reduce((sum, entry) => sum + entry.originalBytes, 0),
        },
        { ...(options.threadId ? { threadId: options.threadId } : {}) },
      );
    }
    // 增量切分：只审新增段（无新增跳过本轮）
    const delta = splitAdvisorDelta(basis, eviction.transcript);
    if (delta.mode === 'skip') {
      return [];
    }
    // 有界装配：切分结果按字节上限截断
    const transcript = buildAdvisorReviewInput(delta.segment);
    // 模型调用（限流/失败退避重试 + 看门狗超时中止）
    const attempt = await callAdvisorModelWithRetry(
      options,
      `审阅以下主 agent 的 transcript，按 <severity>: <正文> 格式输出旁注（无问题则不输出）：\n\n${transcript}`,
      basis,
    );
    if (attempt.kind === 'dropped') {
      return [];
    }
    // 解析全量与新增旁注（previouslySeen 过滤跨轮重复）
    const totalNotes = parseAdvisorNotes(attempt.raw);
    const newNotes = parseAdvisorNotes(attempt.raw, options.previouslySeen);
    // 循环挂起判定：连续全重复达阈值挂起并告警；新指纹恢复
    const loopVerdict = recordAdvisorLoopOutcome(basis, {
      produced: newNotes.length,
      duplicated: totalNotes.length - newNotes.length,
    });
    if (loopVerdict.justSuspended) {
      observeAdvisorDisposition({
        threadId: options.threadId,
        action: 'suspend',
        reason: `连续 ${loopVerdict.repeats} 轮重复旁注，挂起至保持期结束`,
        retryable: false,
        cont: false,
      });
    }
    // 发射守卫：单轮与速率上限（blocker 豁免），超限丢弃计数
    const emission = admitAdvisorEmission(basis, newNotes);
    return emission.admitted;
  } catch {
    // info fire-and-forget 语义：审阅失败静默返回空（不抛出、不阻断主链路）
    return [];
  }
}

/** 清除线程全部 advisor 守卫状态（线程删除联动/测试复位） */
export function resetAdvisorRuntimeGuards(threadId: string): void {
  const basis = threadId || 'advisor-anonymous';
  resetAdvisorLoopGuard(basis);
  resetAdvisorEmission(basis);
  resetAdvisorDelta(basis);
  clearAdvisorQuarantine(basis);
}
