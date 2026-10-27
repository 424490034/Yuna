/**
 * prewalk 内置步骤
 *
 * 每个步骤复用既有真实核验函数（生产路径在用），不做占位实现：
 * - 账本一致性预检：checkEntryConsistency（生产调用见 ideChatService 发送前双向核验）；
 * - 上下文预算预检：estimateHistoryTokens + computeCompactTokenLimit
 *   （与轮次上下文归因快照、压缩触发判定同一套估算内核）。
 */
import type { ModelMessage } from 'ai';
import { checkEntryConsistency } from '../contextEntries/entryConsistency';
import { projectMessageContent } from '../contextEntries/sendPathWiring';
import { estimateHistoryTokens } from '../chatContextCore';
import { computeCompactTokenLimit } from '../../../../../../shared/ai/ideContextWindow';
import type {
  PrewalkStepContext,
  PrewalkStepDefinition,
  PrewalkStepOutcome,
} from './prewalkTypes';

/** 账本一致性预检步骤 id */
export const LEDGER_CONSISTENCY_STEP_ID = 'ledger-consistency';

/** 上下文预算预检步骤 id */
export const CONTEXT_BUDGET_STEP_ID = 'context-budget';

/** 账本一致性预检：核验条目账本派生视图与发送基线是否一致（只告警不阻断） */
async function runLedgerConsistencyStep(context: PrewalkStepContext): Promise<PrewalkStepOutcome> {
  const report = checkEntryConsistency(context.entries, context.sendMessages);
  if (report.ok) {
    return { status: 'ok', issues: [] };
  }
  return {
    status: 'warn',
    issues: report.issues.slice(0, 5).map((issue) => ({
      code: issue.code,
      message: issue.message,
    })),
  };
}

/** 消息 → 估算条目（与账本初始化的正文投影同口径） */
function toEstimateItem(message: ModelMessage): { role: string; content: string } {
  return { role: message.role, content: projectMessageContent(message) };
}

/** 上下文预算预检：估算本轮发送 token 与压缩触发线比较，超线产出告警 */
async function runContextBudgetStep(context: PrewalkStepContext): Promise<PrewalkStepOutcome> {
  const items = [
    { role: 'system', content: context.systemText },
    ...context.sendMessages.map(toEstimateItem),
  ];
  const estimated = estimateHistoryTokens(items, {
    modelId: context.modelId,
    vendorId: context.vendorId,
  });
  const limit = computeCompactTokenLimit(context.contextWindowTokens, context.maxOutputTokens);
  const metrics = { estimatedTokens: estimated, limitTokens: limit };
  if (estimated > limit) {
    return {
      status: 'warn',
      issues: [
        {
          code: 'over-budget',
          message: `发送估算 ${estimated} tokens 超过压缩触发线 ${limit}，首轮即可能触发压缩`,
        },
      ],
      metrics,
    };
  }
  return { status: 'ok', issues: [], metrics };
}

/** 内置步骤集（顺序即执行顺序） */
export const BUILTIN_PREWALK_STEPS: readonly PrewalkStepDefinition[] = [
  { id: LEDGER_CONSISTENCY_STEP_ID, name: '账本一致性预检', run: runLedgerConsistencyStep },
  { id: CONTEXT_BUDGET_STEP_ID, name: '上下文预算预检', run: runContextBudgetStep },
];
