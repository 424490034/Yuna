/**
 * toolResultPersistenceCore — 超大工具结果落盘持久化纯核心（洋葱圈 Core 层）
 * 对齐 Async toolResultPersistence：超阈值结果写盘、结果替换为可回读的 preview 消息，
 * 模型可经 read_file 回读完整原文（落盘目录位于工作区内，read_file 边界覆盖）。
 * 修复此前「注释声明对齐、实现缺位」：grep 20K/MCP 32K/命令 100K 均为内存截断原文即弃。
 */

import { promises as fsp } from 'node:fs';
import * as path from 'node:path';

/** 替换消息中 preview 的最大字符数（对齐 Async PERSIST_PREVIEW_CHARS） */
export const PERSIST_PREVIEW_CHARS = 4_000;

/** MCP/LSP 类默认阈值（对齐 Async DEFAULT_THRESHOLD_CHARS） */
const DEFAULT_THRESHOLD_CHARS = 100_000;

/** 命令/浏览器类阈值（对齐 Async BASH_THRESHOLD_CHARS） */
const COMMAND_THRESHOLD_CHARS = 30_000;

/** 搜索类阈值（对齐 Async SEARCH_THRESHOLD_CHARS，与 grep 内存输出预算一致） */
const SEARCH_THRESHOLD_CHARS = 20_000;

/**
 * 单工具结果持久化阈值（对齐 Async maxResultSizeCharsForTool）：
 * null = 永不持久化（结果本身有上限或必须完整，如 read_file 分页 / view_image 已压缩）
 */
export function thresholdCharsForTool(toolName: string): number | null {
  if (toolName === 'read_file') {
    return null;
  }
  if (toolName === 'run_command' || toolName === 'terminal' || toolName === 'view_image') {
    return COMMAND_THRESHOLD_CHARS;
  }
  if (toolName === 'grep') {
    return SEARCH_THRESHOLD_CHARS;
  }
  if (
    toolName.startsWith('mcp__') ||
    toolName === 'read_mcp_resource' ||
    toolName === 'list_mcp_resource' ||
    toolName === 'lsp_diagnostics'
  ) {
    return DEFAULT_THRESHOLD_CHARS;
  }
  return null;
}

/** 路径段清洗（对齐 Async sanitizePathPart：非法字符折叠为 _，截 80，空回退字面量） */
export function sanitizePathPart(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80);
  return cleaned || 'item';
}

/** 计算落盘路径（工作区内相对路径供模型 read_file 回读；无工作区回退系统临时目录） */
export function persistPathFor(
  workspaceRoot: string | undefined,
  threadId: string,
  toolName: string,
  toolCallId: string,
): { fullPath: string; displayPath: string } {
  const fileName = `${sanitizePathPart(toolName)}-${sanitizePathPart(toolCallId)}.txt`;
  if (workspaceRoot) {
    // info 工作区内 .yuna/tool-results/<threadId>/：相对路径喂给模型（read_file 边界内可回读）
    const relativeDir = `.yuna/tool-results/${sanitizePathPart(threadId)}`;
    return {
      fullPath: path.join(workspaceRoot, ...relativeDir.split('/'), fileName),
      displayPath: `${relativeDir}/${fileName}`,
    };
  }
  // info 无工作区回退临时目录（displayPath 同 fullPath 绝对路径）
  const fullPath = path.join(
    process.env.TMPDIR || process.env.TEMP || '.',
    'yuna-tool-results',
    sanitizePathPart(threadId),
    fileName,
  );
  return { fullPath, displayPath: fullPath };
}

/** 构建 preview 替换消息（对齐 Async buildPersistedPreviewMessage 模板） */
export function buildPersistedPreviewMessage(
  toolName: string,
  displayPath: string,
  originalSize: number,
  content: string,
): string {
  const preview =
    content.length > PERSIST_PREVIEW_CHARS
      ? `${content.slice(0, PERSIST_PREVIEW_CHARS)}\n... (preview truncated)`
      : content;
  return [
    '[Large tool result persisted]',
    `Tool: ${toolName}`,
    `Path: ${displayPath}`,
    `Original size: ${originalSize} chars`,
    'Preview:',
    preview,
    // info 回读指引：完整原文在工作区内，read_file 直接取回（不再重跑命令/搜索）
    '(Full output saved to the path above — use read_file to retrieve it instead of re-running the tool.)',
  ].join('\n');
}

/** 持久化失败降级的内存截断 preview（对齐 Async 失败降级语义：错误不吞也不致命） */
function truncatedFallback(resultText: string): string {
  return `${resultText.slice(0, PERSIST_PREVIEW_CHARS)}\n... (truncated after persistence fallback)`;
}

/**
 * 超大工具结果落盘持久化入口：
 * 未超阈值原样返回；超阈值写盘并返回 preview 替换消息（失败降级为内存截断，原文不丢审计线索）
 * @returns 替换后的结果文本与是否发生了持久化（发生时调用方应清空结构化结果防预算旁路）
 */
export async function persistLargeToolResultIfNeeded(args: {
  toolName: string;
  toolCallId: string;
  resultText: string;
  workspaceRoot: string | undefined;
  threadId: string;
}): Promise<{ resultText: string; persisted: boolean }> {
  const { toolName, toolCallId, resultText, workspaceRoot, threadId } = args;
  const threshold = thresholdCharsForTool(toolName);
  if (threshold === null || resultText.length <= threshold || !toolCallId) {
    return { resultText, persisted: false };
  }
  const { fullPath, displayPath } = persistPathFor(
    workspaceRoot,
    threadId,
    toolName,
    toolCallId,
  );
  try {
    await fsp.mkdir(path.dirname(fullPath), { recursive: true });
    await fsp.writeFile(fullPath, resultText, 'utf8');
    return {
      resultText: buildPersistedPreviewMessage(toolName, displayPath, resultText.length, resultText),
      persisted: true,
    };
  } catch {
    // info 落盘失败降级为内存截断 preview（不中断回合，原文长度在提示中保留）
    return { resultText: truncatedFallback(resultText), persisted: false };
  }
}
