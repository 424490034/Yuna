/**
 * handoffPipelineCore — 交接（handoff）生成管线纯核心。
 *
 * 1. 侧请求：复用主链路的系统提示与工具（同一上下文构建），交接指令作为尾部 user 消息追加，
 *    并沿用同一 prompt 缓存键，使缓存前缀与上一轮一致（唯一分歧点是尾部消息）。
 * 2. 工具选择：默认 toolChoice=none；provider 明确拒绝显式 none 时兼容重试一次 auto，
 *    但忽略返回的工具调用块，仅拼接文本块。
 * 3. 提交：产物包装为压缩条目提交到当前会话，会话 id / 文件 / 缓存键保持不变，
 *    firstKeptEntryId 之后的近期历史原样保留（仅被摘要的前缀被替换）。
 * 4. 完整性：输出因长度上限截断（finishReason=length）或正文为空时拒绝构造压缩条目，
 *    避免半截交接文档替换会话历史。
 */

import { resolveSummaryText } from './summaryCompletenessCore';

/** 侧请求构建入参 */
export interface HandoffSideRequestInput {
  /** 主链路系统提示 */
  systemPrompt: string;
  /** 主链路工具规格（提供方形态） */
  tools: readonly unknown[];
  /** 主链路历史（提供方形态消息） */
  messages: readonly unknown[];
  /** 交接指令文本（作为尾部 user 消息） */
  instruction: string;
  /** 与主链路一致的 prompt 缓存键 */
  promptCacheKey: string;
}

/** 侧请求构建结果 */
export interface HandoffSideRequest {
  /** 系统提示（与主链路一致） */
  systemPrompt: string;
  /** 工具规格拷贝 */
  tools: unknown[];
  /** 历史拷贝 + 尾部 user 指令消息 */
  messages: unknown[];
  /** prompt 缓存键（与主链路一致） */
  promptCacheKey: string;
  /** 工具选择策略 */
  toolChoice: 'none' | 'auto';
}

/**
 * 构建交接侧请求：系统提示与工具沿用主链路，指令追加为尾部 user 消息，
 * 缓存键沿用主链路值，工具选择默认 none。
 */
export function buildHandoffSideRequest(input: HandoffSideRequestInput): HandoffSideRequest {
  return {
    systemPrompt: input.systemPrompt,
    tools: [...input.tools],
    // info 指令置尾部 user 消息：与主链路缓存前缀一致，尾部是唯一分歧点
    messages: [...input.messages, { role: 'user', content: input.instruction }],
    promptCacheKey: input.promptCacheKey,
    toolChoice: 'none',
  };
}

/** 工具选择兼容重试：provider 拒绝显式 none 时改用 auto，否则维持 none */
export function resolveHandoffToolChoice(rejectedExplicitNone: boolean): 'none' | 'auto' {
  return rejectedExplicitNone ? 'auto' : 'none';
}

/** 提供方返回的内容块（宽松形状：仅关心 type 与可选 text） */
export interface HandoffContentBlock {
  /** 块类型 */
  type: string;
  /** 文本块内容 */
  text?: string;
}

/**
 * 提取交接文本：仅拼接 text 块（工具调用块忽略），以换行连接；
 * 无文本块时返回空串（调用方据此判定手动路径失败、自动路径回落下一方法）。
 */
export function extractHandoffText(blocks: readonly HandoffContentBlock[]): string {
  const parts: string[] = [];
  for (const block of blocks) {
    if (block.type === 'text' && typeof block.text === 'string') {
      parts.push(block.text);
    }
  }
  return parts.join('\n');
}

/** 交接产物提交入参 */
export interface HandoffCompactionInput {
  /** 交接文档正文 */
  document: string;
  /** 模型结束原因（网关归一后 finishReason；length 表示输出被截断，必须拒绝） */
  finishReason?: string;
  /** 摘要边界：此后历史原样保留 */
  firstKeptEntryId: string;
  /** 交接前 token 估算 */
  tokensBefore: number;
  /** 交接后 token 投影 */
  tokensAfter: number;
  /** 汇总区间读取过的文件 */
  readFiles?: readonly string[];
  /** 汇总区间修改过的文件 */
  modifiedFiles?: readonly string[];
}

/** 交接压缩条目（提交到当前会话的产物形状） */
export interface HandoffCompactionEntry {
  /** 条目类型 */
  type: 'compaction';
  /** 方法标识 */
  method: 'handoff';
  /** 交接文档正文 */
  summary: string;
  /** 摘要边界 */
  firstKeptEntryId: string;
  /** 交接前 token 估算 */
  tokensBefore: number;
  /** 交接后 token 投影 */
  tokensAfter: number;
  /** 文件操作详情（读/改文件清单） */
  details?: { readFiles: string[]; modifiedFiles: string[] };
  /** 是否来自扩展（交接路径恒为 false） */
  fromExtension: false;
}

/**
 * 把交接文档包装为压缩条目：method 固定 handoff，fromExtension 恒为 false，
 * 文件操作合并为 details；不包含任何会话 id 字段，提交不改会话身份。
 * 完整性守卫：长度截断或空产物直接抛错，调用方不得把它当作完整交接文档提交。
 */
export function buildHandoffCompactionEntry(input: HandoffCompactionInput): HandoffCompactionEntry {
  // info 与摘要共用完成度判定：length 截断/空正文一律拒绝，避免半截文档替换历史
  const documentOutcome = resolveSummaryText({
    finishReason: input.finishReason,
    text: input.document,
    label: '交接文档',
  });
  if (!documentOutcome.ok) {
    throw new Error(`交接产物不可提交：${documentOutcome.message}`);
  }
  const readFiles = [...(input.readFiles ?? [])];
  const modifiedFiles = [...(input.modifiedFiles ?? [])];
  const hasFiles = readFiles.length > 0 || modifiedFiles.length > 0;
  return {
    type: 'compaction',
    method: 'handoff',
    summary: documentOutcome.text,
    firstKeptEntryId: input.firstKeptEntryId,
    tokensBefore: input.tokensBefore,
    tokensAfter: input.tokensAfter,
    ...(hasFiles ? { details: { readFiles, modifiedFiles } } : {}),
    fromExtension: false,
  };
}

/** 判定交接产物是否为非空白内容（手动路径空产物应判失败） */
export function hasHandoffContent(document: string): boolean {
  return document.trim().length > 0;
}
