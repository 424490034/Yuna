/**
 * acpStepCaptionCore — 从 ACP 实时块派生工具步摘要输入（纯函数）。
 *
 * 取每个已完成工具步：其前最近一段助手发言 + 工具调用的用途、状态与结果，
 * 拼成一段记录文本；以工具调用 id 作为步骤键，保证同一步骤只请求一次。
 * 同时保留「最近一步」单条派生，供需要末步摘要的调用方使用。
 */

import type { AcpLiveBlock } from './acpStreamAdapter';

/** 摘要输入 */
export interface StepCaptionInput {
  /** 步骤键（工具调用 id，幂等缓存键） */
  key: string;
  /** 步骤记录文本 */
  digest: string;
}

/** 工具结果文本上限：避免超长输出进入小模型 */
const TOOL_TEXT_MAX_CHARS = 3_000;

/** 取字符串末尾若干字符 */
function tail(text: string, max: number): string {
  const trimmed = text.trim();
  return trimmed.length <= max ? trimmed : trimmed.slice(trimmed.length - max);
}

/** 提取工具内容里的可读结果文本（内容片段/差异摘要） */
export function toolContentText(block: Extract<AcpLiveBlock, { type: 'tool' }>): string {
  if (block.terminalText && block.terminalText.trim()) {
    return tail(block.terminalText, TOOL_TEXT_MAX_CHARS);
  }
  const parts: string[] = [];
  for (const item of block.content ?? []) {
    if (item.type === 'content') {
      parts.push(item.text);
    } else {
      const added = (item.newText ?? '').length;
      const removed = (item.oldText ?? '').length;
      parts.push(`${item.path} (+${added}/-${removed})`);
    }
  }
  if (parts.length > 0) {
    return tail(parts.join('\n'), TOOL_TEXT_MAX_CHARS);
  }
  if (typeof block.rawOutput === 'string' && block.rawOutput.trim()) {
    return tail(block.rawOutput, TOOL_TEXT_MAX_CHARS);
  }
  return '';
}

/** 判断工具是否已到终态（避免对进行中的步骤提前摘要） */
function isToolSettled(status: string): boolean {
  const normalized = status.toLowerCase();
  return (
    normalized === 'completed' ||
    normalized === 'done' ||
    normalized === 'success' ||
    normalized === 'failed' ||
    normalized === 'error'
  );
}

/** 由工具块与其前置发言拼出一条摘要输入 */
function makeInput(
  tool: Extract<AcpLiveBlock, { type: 'tool' }>,
  said: string,
): StepCaptionInput {
  const result = toolContentText(tool);
  const lines = [
    said ? `助手发言：${said}` : '',
    `工具调用：${tool.title || tool.toolKind}（${tool.toolKind}）`,
    `状态：${tool.status}`,
    result ? `结果：\n${result}` : '结果：（无输出）',
  ].filter(Boolean);
  return { key: tool.toolCallId, digest: lines.join('\n') };
}

/**
 * 从实时块派生每个已完成工具步的摘要输入（按出现顺序）。
 * @param blocks ACP 实时块序列
 */
export function buildStepCaptionInputs(blocks: readonly AcpLiveBlock[]): StepCaptionInput[] {
  const out: StepCaptionInput[] = [];
  let said = '';
  for (const block of blocks) {
    if (block.type === 'text' && block.text.trim()) {
      said = block.text.trim();
    } else if (block.type === 'tool' && isToolSettled(block.status)) {
      out.push(makeInput(block, said));
    }
  }
  return out;
}

/**
 * 从实时块派生最近一步的摘要输入；无可摘要的已完成工具步时返回 null。
 * @param blocks ACP 实时块序列
 */
export function buildStepCaptionInput(blocks: readonly AcpLiveBlock[]): StepCaptionInput | null {
  let lastTool: Extract<AcpLiveBlock, { type: 'tool' }> | null = null;
  let toolIndex = -1;
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    const block = blocks[i]!;
    if (block.type === 'tool' && isToolSettled(block.status)) {
      lastTool = block;
      toolIndex = i;
      break;
    }
  }
  if (!lastTool) {
    return null;
  }
  // 取工具调用前的最近一段助手发言
  let said = '';
  for (let i = toolIndex - 1; i >= 0; i -= 1) {
    const block = blocks[i]!;
    if (block.type === 'text' && block.text.trim()) {
      said = block.text.trim();
      break;
    }
  }
  return makeInput(lastTool, said);
}
