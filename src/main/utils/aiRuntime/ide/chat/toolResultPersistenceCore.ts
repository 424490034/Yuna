/**
 * toolResultPersistenceCore — 超大工具结果落盘持久化编排核心（洋葱圈 Core 层）
 * 职责：超阈值结果写盘、结果替换为可回读的 preview 消息；
 * 落盘前先做形态豁免与节省门判定：结构化结果按形态保留，收益不足时保留原样。
 */

import { promises as fsp } from 'node:fs';
import * as path from 'node:path';

import { aiLogger } from '../../../logger';
import {
  buildBaseDecision,
  type ToolResultRetentionDecision,
} from './toolResultPersistenceDecisionCore';
import {
  persistPathFor,
  thresholdCharsForTool,
} from './toolResultPersistenceTargetCore';
import {
  PERSIST_HEAD_CHARS,
  PERSIST_TAIL_CHARS,
  buildMiddlePreview,
  formatPersistedPreviewMessage,
} from './toolResultPreviewCore';
import { buildStructuredRetention } from './toolResultRetentionCore';
import {
  evaluateSavingsGate,
  isStructuredToolResultShape,
  resolveToolResultShapePolicy,
} from './toolResultShapeCore';

export { sanitizePathPart, persistPathFor, thresholdCharsForTool } from './toolResultPersistenceTargetCore';
export type {
  ToolResultRetentionAction,
  ToolResultRetentionDecision,
} from './toolResultPersistenceDecisionCore';
export { PERSIST_HEAD_CHARS, PERSIST_TAIL_CHARS };

/** 构建 preview 替换消息（兼容既有调用方：纯文本头+尾预览） */
export function buildPersistedPreviewMessage(
  toolName: string,
  displayPath: string,
  originalSize: number,
  content: string,
  localRef?: string | null,
): string {
  const { preview } = buildMiddlePreview(content);
  return formatPersistedPreviewMessage({ toolName, displayPath, originalSize, preview, localRef });
}

/** 选择保留正文：结构化形态走形态化摘要，其余走头+尾预览 */
function selectRetentionBody(args: {
  toolName: string;
  resultText: string;
}): { body: string; retention: 'plain' | 'structured' } {
  const policy = resolveToolResultShapePolicy(args);
  if (isStructuredToolResultShape(policy.kind)) {
    const structured = buildStructuredRetention({ kind: policy.kind, text: args.resultText });
    if (structured) {
      return {
        body: `${structured.body}\n[structured preview: ${structured.kind}; full output saved to the path above]`,
        retention: 'structured',
      };
    }
  }
  return { body: buildMiddlePreview(args.resultText).preview, retention: 'plain' };
}

/** 记录落盘决策并返回统一结果（豁免/跳过/落盘/降级均带原因） */
function finish(args: {
  toolName: string;
  resultText: string;
  persisted: boolean;
  decision: ToolResultRetentionDecision;
}): { resultText: string; persisted: boolean; decision: ToolResultRetentionDecision } {
  const { toolName, resultText, persisted, decision } = args;
  // info 只记录发生保留/跳过决策的路径，避免每个小结果都刷日志
  if (decision.action !== 'unchanged' && decision.action !== 'below-threshold') {
    aiLogger.debug(
      `[tool-result-retention] tool=${toolName} shape=${decision.shape} action=${decision.action} ` +
        `reason=${decision.reason} saved=${decision.savedChars}chars/${decision.savedTokens}tok`,
    );
  }
  return { resultText, persisted, decision };
}

/**
 * 超大工具结果落盘持久化入口：
 * 1) 形态豁免：结构化结果在预算内原样返回；
 * 2) 未超阈值原样返回；
 * 3) 节省门：压缩收益不足时保留原样；
 * 4) 写盘成功返回 preview 替换消息，失败降级为内存预览。
 */
export async function persistLargeToolResultIfNeeded(args: {
  toolName: string;
  toolCallId: string;
  resultText: string;
  workspaceRoot: string | undefined;
  threadId: string;
}): Promise<{ resultText: string; persisted: boolean; decision: ToolResultRetentionDecision }> {
  const { toolName, toolCallId, resultText, workspaceRoot, threadId } = args;
  const policy = resolveToolResultShapePolicy({ toolName, resultText });
  const base = buildBaseDecision({
    shape: policy.kind,
    exemptEligible: policy.exemptEligible,
    exempt: policy.exempt,
    originalChars: resultText.length,
  });
  // info 形态豁免：结构化结果在预算内整读，避免被头尾预览切断
  if (policy.exempt) {
    return finish({
      toolName,
      resultText,
      persisted: false,
      decision: {
        ...base,
        action: 'exempt-whole',
        reason: 'exempt-whole',
        resultChars: resultText.length,
        savedChars: 0,
        savedTokens: 0,
        retention: 'none',
      },
    });
  }
  const threshold = thresholdCharsForTool(toolName);
  // info 预览本身可完整容纳时不落盘（有效阈值取工具阈值与头尾预算的较大者）
  const effectiveThreshold = Math.max(threshold ?? 0, PERSIST_HEAD_CHARS + PERSIST_TAIL_CHARS);
  if (threshold === null || resultText.length <= effectiveThreshold) {
    return finish({
      toolName,
      resultText,
      persisted: false,
      decision: {
        ...base,
        action: threshold === null ? 'unchanged' : 'below-threshold',
        reason: threshold === null ? 'tool-threshold-null' : 'below-effective-threshold',
        resultChars: resultText.length,
        savedChars: 0,
        savedTokens: 0,
        retention: 'none',
      },
    });
  }
  if (!toolCallId) {
    return finish({
      toolName,
      resultText,
      persisted: false,
      decision: {
        ...base,
        action: 'no-call-id',
        reason: 'missing-call-id',
        resultChars: resultText.length,
        savedChars: 0,
        savedTokens: 0,
        retention: 'none',
      },
    });
  }
  const candidate = selectRetentionBody({ toolName, resultText });
  const gate = evaluateSavingsGate({ originalText: resultText, shapedText: candidate.body });
  // info 节省门：收益不足时保留原样，避免写盘后内联体积不降反增
  if (!gate.applied) {
    return finish({
      toolName,
      resultText,
      persisted: false,
      decision: {
        ...base,
        action: 'gate-skip',
        reason: gate.reason,
        resultChars: resultText.length,
        savedChars: gate.savedChars,
        savedTokens: gate.savedTokens,
        retention: candidate.retention,
      },
    });
  }
  const { fullPath, displayPath, localRef } = persistPathFor({
    workspaceRoot,
    threadId,
    toolName,
    toolCallId,
  });
  try {
    await fsp.mkdir(path.dirname(fullPath), { recursive: true });
    await fsp.writeFile(fullPath, resultText, 'utf8');
    const message = formatPersistedPreviewMessage({
      toolName,
      displayPath,
      originalSize: resultText.length,
      preview: candidate.body,
      localRef,
      shape: policy.kind,
      retention: candidate.retention === 'structured' ? policy.kind : 'head+tail',
    });
    return finish({
      toolName,
      resultText: message,
      persisted: true,
      decision: {
        ...base,
        action: 'persisted',
        reason: gate.reason,
        resultChars: message.length,
        savedChars: gate.savedChars,
        savedTokens: gate.savedTokens,
        retention: candidate.retention,
      },
    });
  } catch {
    const fallback = buildMiddlePreview(resultText);
    const fallbackGate = evaluateSavingsGate({
      originalText: resultText,
      shapedText: fallback.preview,
    });
    // info 落盘失败且内存预览收益不足时也保留原文（不中断回合，不制造无效截断）
    if (!fallbackGate.applied) {
      return finish({
        toolName,
        resultText,
        persisted: false,
        decision: {
          ...base,
          action: 'gate-skip',
          reason: 'persist-failed-gate-skip',
          resultChars: resultText.length,
          savedChars: fallbackGate.savedChars,
          savedTokens: fallbackGate.savedTokens,
          retention: 'none',
        },
      });
    }
    return finish({
      toolName,
      resultText: fallback.preview,
      persisted: false,
      decision: {
        ...base,
        action: 'persist-failed',
        reason: 'write-failed',
        resultChars: fallback.preview.length,
        savedChars: fallbackGate.savedChars,
        savedTokens: fallbackGate.savedTokens,
        retention: 'plain',
      },
    });
  }
}
