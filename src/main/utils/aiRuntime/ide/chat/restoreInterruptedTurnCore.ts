/**
 * 中断轮恢复核心
 *
 * 口径：
 * - 进程重启后，若存在仍在窗口内、未完成的轮检查点，则恢复其 partial 产出；
 * - 结构化载荷优先落库（工具块保留，回放层为未完成调用合成结果，避免孤立 tool result）；
 * - 续跑转录由结构化工具轨迹生成，未完成调用单独标注，避免重复执行已完成步骤；
 * - 旧记录缺少结构化字段时降级为纯文本产出；
 * - 过期检查点不恢复（避免旧残留混入）。
 */

import { parseAgentAssistantPayload } from './structuredAssistantCore';
import { transcriptChunkToText } from './subAgentTranscriptCore';

/** 轮检查点 */
export interface InterruptedTurnCheckpoint {
  /** 线程 id */
  threadId: string;
  /** 最近更新时间 */
  updatedAt: number;
  /** 已产出的纯文本 */
  text: string;
  /** 结构化载荷（可选） */
  structured?: string;
}

/** 恢复配置 */
export interface RestoreInterruptedTurnOptions {
  /** 恢复窗口（毫秒，缺省 24 小时） */
  maxAgeMs?: number;
  /** 当前时间 */
  now?: number;
  /** 开关（缺省开启） */
  enabled?: boolean;
}

/** 默认恢复窗口 */
export const INTERRUPTED_TURN_RESTORE_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * 判断检查点是否应恢复
 *
 * @param checkpoint 检查点（缺省返回 false）
 * @param options 配置
 * @returns 是否恢复
 */
export function shouldRestoreInterruptedTurn(
  checkpoint: InterruptedTurnCheckpoint | undefined,
  options: RestoreInterruptedTurnOptions = {},
): boolean {
  if (!checkpoint || options.enabled === false) {
    return false;
  }
  if (!checkpoint.text.trim() && !checkpoint.structured) {
    return false;
  }
  const now = options.now ?? Date.now();
  const maxAgeMs = options.maxAgeMs ?? INTERRUPTED_TURN_RESTORE_WINDOW_MS;
  return now - checkpoint.updatedAt <= maxAgeMs;
}

/** 结构化载荷是否含可落库块（旧记录缺失/畸形时返回 false） */
function hasStructuredParts(structured: string | undefined): boolean {
  if (!structured?.trim()) {
    return false;
  }
  const payload = parseAgentAssistantPayload(structured);
  return !!payload && payload.parts.length > 0;
}

/**
 * 构造恢复消息（失败状态，保留 partial 产出）
 *
 * 结构化载荷优先：保留工具块（未完成调用 result 为空，回放层会合成中断结果），
 * 避免只落纯文本导致工具调用/结果配对丢失。
 *
 * @param checkpoint 检查点
 * @returns 落库消息
 */
export function buildInterruptedTurnMessage(
  checkpoint: InterruptedTurnCheckpoint,
): { role: 'assistant'; content: string; status: 'failed' } {
  if (hasStructuredParts(checkpoint.structured)) {
    return {
      role: 'assistant',
      content: checkpoint.structured as string,
      status: 'failed',
    };
  }
  const body = checkpoint.text.trim() || '（中断轮未产出可读文本）';
  return {
    role: 'assistant',
    content: `${body}\n\n[本轮因应用退出中断，已恢复部分产出]`,
    status: 'failed',
  };
}

/** 结构化工具轨迹 → 续跑转录（文本 + [tool]/[result] 标记；未完成调用不补 result） */
function structuredPartsToTranscript(structured: string): string {
  const payload = parseAgentAssistantPayload(structured);
  if (!payload) {
    return '';
  }
  const chunks: string[] = [];
  for (const part of payload.parts) {
    if (part.type === 'text') {
      chunks.push(transcriptChunkToText({ kind: 'text', text: part.text }));
      continue;
    }
    chunks.push(
      transcriptChunkToText({
        kind: 'tool-call',
        name: part.name,
        argsJson: JSON.stringify(part.args),
      }),
    );
    if (part.result) {
      chunks.push(
        transcriptChunkToText({
          kind: 'tool-result',
          name: part.name,
          success: part.success,
        }),
      );
    }
  }
  return chunks.join('');
}

/**
 * 构造续跑转录：优先用结构化工具轨迹（可识别未完成调用），旧记录降级纯文本。
 *
 * @param checkpoint 检查点
 * @returns 转录文本（空返回 null，调用方仅落库失败消息不自动续跑）
 */
export function buildInterruptedTurnTranscript(
  checkpoint: InterruptedTurnCheckpoint,
): string | null {
  if (hasStructuredParts(checkpoint.structured)) {
    const transcript = structuredPartsToTranscript(checkpoint.structured as string).trim();
    if (transcript) {
      return transcript;
    }
  }
  const text = checkpoint.text.trim();
  return text ? text : null;
}
