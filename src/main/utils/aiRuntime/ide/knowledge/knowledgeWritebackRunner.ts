/**
 * knowledgeWritebackRunner — 单个回写任务执行体（提取→准备→落库/直接写入→汇总）
 *
 * 执行失败直接抛出，由队列层统一记录错误并按退避策略重试；已完成写入的候选
 * 通过 (jobId, dedupeKey) 候选行幂等复用，重试不会重复写入。
 */
import { KnowledgeWritebackCandidateStore } from '../../../nodeServer/store/ai/knowledgeWritebackCandidateStore';
import type { AIKnowledgeWritebackJob } from '../../../nodeServer/types/ai/knowledgeType';
import { resolveEffectiveMounts } from './knowledgeMountService';
import { selectWritableMounts } from './knowledgeMountCore';
import { readKnowledgeWritebackSettings } from './knowledgeSettingsReader';
import { extractCandidatesForJob } from './knowledgeWritebackExtract';
import { prepareWritebackCandidates } from './knowledgeWritebackPrepare';
import {
  applyPreparedCandidate,
  buildCandidateRow,
  finishWritebackJob,
  resolveWritableBases,
} from './knowledgeWritebackRunnerHelpers';
import {
  decideCandidateDisposition,
  summarizeWritebackResult,
} from './knowledgeWritebackPolicyCore';
import { makeCandidateDedupeKey } from './knowledgeWritebackValidateCore';
import type { WritebackBaseOutcomeSummary } from './knowledgeWritebackSummaryCore';

/**
 * 执行已认领的回写任务（失败时抛出，由队列层按重试策略处理）
 * @param job 已认领任务（attempts 已递增）
 */
export async function executeWritebackJob(job: AIKnowledgeWritebackJob): Promise<void> {
  const settings = readKnowledgeWritebackSettings();
  // info 实时解析有效挂载，仅保留可写项（含本轮显式排除）
  const mounts = await resolveEffectiveMounts({
    threadId: job.threadId,
    workspaceRoot: job.workspaceRoot || undefined,
  });
  const bases = await resolveWritableBases(selectWritableMounts(mounts), settings);
  if (bases.length === 0) {
    await finishWritebackJob(job, 'skipped', JSON.stringify({ outcome: 'unmounted', bases: [] }));
    return;
  }
  // info 独立模型提取 + 候选准备
  const extraction = await extractCandidatesForJob({ job, bases, settings });
  const preparedResult = await prepareWritebackCandidates({
    extracted: extraction.candidates,
    bases,
  });
  // info 初始化逐库计数并记录提取阶段丢弃项
  const outcomes = new Map<number, WritebackBaseOutcomeSummary>();
  for (const base of bases) {
    outcomes.set(base.baseId, {
      baseId: base.baseId,
      baseName: base.name,
      written: 0,
      pending: 0,
      skipped: 0,
      rejectedSensitive: 0,
    });
  }
  for (const skipped of extraction.skipped) {
    const outcome = skipped.baseId !== null ? outcomes.get(skipped.baseId) : undefined;
    if (!outcome) {
      continue;
    }
    if (skipped.reason.includes('敏感内容')) {
      outcome.rejectedSensitive += 1;
    } else {
      outcome.skipped += 1;
    }
  }
  // info 逐候选持久化/直接应用；非冲突错误抛出触发任务重试
  for (const prepared of preparedResult.prepared) {
    const outcome = outcomes.get(prepared.candidate.baseId);
    if (!outcome) {
      continue;
    }
    const dedupeKey = makeCandidateDedupeKey(prepared.candidate);
    let row = await KnowledgeWritebackCandidateStore.findWritebackCandidateByDedupe(
      job.id,
      dedupeKey,
    );
    if (row) {
      // info 重试幂等：已写入/已拒绝的候选不再重复处理
      if (row.status === 'approved') {
        if (row.appliedItemId) {
          outcome.written += 1;
        } else {
          outcome.skipped += 1;
        }
        continue;
      }
      if (row.status === 'rejected') {
        outcome.skipped += 1;
        continue;
      }
    }
    // info 决定处置：冲突原因强制待审核，其余按挂载模式与阈值
    const disposition = prepared.conflictReason
      ? 'candidate'
      : decideCandidateDisposition({
          writeMode: prepared.base.writeMode,
          policy: prepared.base.writebackPolicy,
          confidence: prepared.candidate.confidence,
          action: prepared.candidate.action,
        });
    if (disposition === 'skip') {
      outcome.skipped += 1;
      continue;
    }
    if (!row) {
      row = buildCandidateRow(job, prepared, dedupeKey, prepared.conflictReason);
      await KnowledgeWritebackCandidateStore.createWritebackCandidate(row);
    } else if (prepared.conflictReason && row.reviewNote !== prepared.conflictReason) {
      // info 重试时刷新冲突说明与归一后的候选字段
      await KnowledgeWritebackCandidateStore.updateWritebackCandidate(row.id, {
        action: prepared.candidate.action,
        targetItemId: prepared.candidate.targetItemId,
        title: prepared.candidate.title,
        markdown: prepared.candidate.markdown,
        oldText: prepared.candidate.oldText,
        baseVersion: prepared.baseVersion,
        baseHash: prepared.baseHash,
        reviewNote: prepared.conflictReason,
      });
      row = { ...row, reviewNote: prepared.conflictReason, action: prepared.candidate.action };
    }
    if (disposition === 'candidate') {
      outcome.pending += 1;
      continue;
    }
    // info 直接写入路径
    const applied = await applyPreparedCandidate(job, prepared, row);
    if (applied.ok) {
      await KnowledgeWritebackCandidateStore.updateWritebackCandidate(row.id, {
        status: 'approved',
        appliedItemId: applied.appliedItemId || null,
        reviewedAt: +new Date(),
        reviewNote: '',
      });
      if (applied.skipped) {
        outcome.skipped += 1;
      } else {
        outcome.written += 1;
      }
    } else if (applied.conflict) {
      await KnowledgeWritebackCandidateStore.updateWritebackCandidate(row.id, {
        reviewNote: applied.reason,
      });
      outcome.pending += 1;
    } else {
      await KnowledgeWritebackCandidateStore.updateWritebackCandidate(row.id, {
        reviewNote: `应用失败: ${applied.error}`,
      });
      throw new Error(applied.error);
    }
  }
  // info 汇总结果并完成任务
  const summary = summarizeWritebackResult([...outcomes.values()]);
  await finishWritebackJob(job, 'completed', JSON.stringify(summary));
}
