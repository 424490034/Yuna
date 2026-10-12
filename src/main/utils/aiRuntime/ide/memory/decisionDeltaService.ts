/**
 * decisionDeltaService — 决策增量入队 Service 层（记忆抽取 → 决策文档）
 * 抽取产出的记忆条目先经字面证据探针校验（evidence 必须取自当轮对话源的字面子串，
 * 防模型臆造决策），通过后写入无锁队列；队列由 drainDecisionQueue 合并进 decisions.md。
 */

import { aiLogger } from '../../../logger';
import {
  admitDecisionDelta,
  decisionKindFromMemoryType,
  probeEvidence,
  type DecisionDelta,
  type DecisionFriction,
} from './decisionDeltaCore';
import { appendDecisionDelta } from './decisionDeltaQueue';

/** 待入队的抽取条目（结构兼容记忆抽取产出，避免反向依赖 memdir） */
export interface DecisionCandidateNote {
  /** 记忆标题（作为决策 statement） */
  title: string;
  /** 记忆正文（提供证据片段来源与理由） */
  content: string;
  /** 记忆类型（映射决策类型与摩擦度） */
  type?: string;
}

/** 批量入队入参（超过 3 个字段按对象入参） */
export interface EnqueueDecisionDeltasParams {
  /** 记忆目录绝对路径（队列根目录位于其下） */
  memoryDir: string;
  /** 本轮抽取条目 */
  notes: readonly DecisionCandidateNote[];
  /** 当轮对话源文本（evidence 必须是其字面子串） */
  sourceText: string;
  /** 会话标识（队列目录分段） */
  sessionId: string;
  /** 当前时间戳（缺省 Date.now） */
  now?: number;
}

/** 理由字段长度上限（决策文档单行可读性） */
const RATIONALE_MAX_CHARS = 200;

/** 摩擦度推导：feedback 为纠正型高强度，project 中等，其余低强度 */
function frictionForNote(type: string | undefined): DecisionFriction {
  const corrective = type === 'feedback';
  return {
    corrective,
    resolved: true,
    level: corrective ? 'high' : type === 'project' ? 'medium' : 'low',
  };
}

/**
 * 单条抽取条目 → 决策 delta
 * 无字面证据（探针找不到当轮对话源片段）或结构不合法时返回 null，调用方丢弃该候选
 */
export function buildDecisionDeltaFromNote(
  note: DecisionCandidateNote,
  sourceText: string,
  sessionId: string,
  now: number,
): DecisionDelta | null {
  const statement = note.title.trim();
  if (!statement) {
    return null;
  }
  const evidence = probeEvidence(statement, note.content, sourceText);
  if (!evidence) {
    return null;
  }
  const type = note.type?.trim();
  const rationale = note.content.replace(/\s+/g, ' ').trim().slice(0, RATIONALE_MAX_CHARS);
  const delta = admitDecisionDelta(
    {
      statement,
      kind: decisionKindFromMemoryType(type ?? ''),
      source: 'contextual_resolution',
      evidence,
      ...(rationale ? { rationale } : {}),
      friction: frictionForNote(type),
    },
    sourceText,
    sessionId,
    now,
  );
  return delta ?? null;
}

/**
 * 抽取条目批量入队（逐条独立入队，单条失败不影响其余）
 * @returns 实际入队条数（0 表示无条目通过证据校验）
 */
export async function enqueueDecisionDeltasFromNotes(
  params: EnqueueDecisionDeltasParams,
): Promise<number> {
  const now = params.now ?? Date.now();
  let queued = 0;
  for (const note of params.notes) {
    const delta = buildDecisionDeltaFromNote(note, params.sourceText, params.sessionId, now);
    if (!delta) {
      continue;
    }
    const file = await appendDecisionDelta(params.memoryDir, delta);
    if (file) {
      queued += 1;
    }
  }
  if (queued > 0) {
    aiLogger.info(
      `[decision-delta] 入队决策增量: count=${queued}, session=${params.sessionId}`,
    );
  }
  return queued;
}
