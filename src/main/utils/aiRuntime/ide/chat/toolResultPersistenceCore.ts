/**
 * toolResultPersistenceCore — 超大工具结果落盘持久化纯核心（洋葱圈 Core 层）
 * ：超阈值结果写盘、结果替换为可回读的 preview 消息，
 * 模型可经 read_file 回读完整原文（落盘目录位于工作区内，read_file 边界覆盖）。
 * 修复此前「注释声明与实现不符」：grep 20K/MCP 32K/命令 100K 均为内存截断原文即弃。
 */

import { promises as fsp } from 'node:fs';
import * as path from 'node:path';

import { buildMiddleTruncateMeta, countLines, formatTruncateNotice } from './toolOutputMetaCore';
import { LOCAL_SCRATCH_REL_DIR, buildLocalRef, formatLocalRefNotice } from './localScratchCore';

/** 落盘预览头段字符预算（20K 字符） */
export const PERSIST_HEAD_CHARS = 20_000;

/** 落盘预览尾段字符预算（20K 字符，保证尾部告警可见） */
export const PERSIST_TAIL_CHARS = 20_000;

/** 头/尾单侧最大行数（超长单行不挤占对侧预算） */
export const PERSIST_SIDE_LINES = 500;

/** MCP/LSP 类默认阈值 */
const DEFAULT_THRESHOLD_CHARS = 100_000;

/** 命令/浏览器类阈值 */
const COMMAND_THRESHOLD_CHARS = 30_000;

/** 搜索类阈值（与 grep 内存输出预算一致） */
const SEARCH_THRESHOLD_CHARS = 20_000;

/**
 * 未列名工具通用阈值（50KB，全工具统一截断口径）：
 * list_dir/web_fetch/IDE 代理工具/task 系列等此前为 null（永不持久化），
 * 超大结果全量回灌下一步请求是单请求 token 失控的主因之一
 */
const GENERIC_THRESHOLD_CHARS = 50_000;

/**
 * 单工具结果持久化阈值：
 * null = 永不持久化（结果必须完整，如 view_image 已压缩的多模态）
 */
export function thresholdCharsForTool(toolName: string): number | null {
  // info read 结果由 IDE 原生 read 自行做摘要/分页/硬上限，落盘预览只会诱导模型再 read 一次；
  // info 与读输出预算语义一致：读结果不再二次落盘
  if (toolName === 'read' || toolName === 'read_file') {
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
  // info 兜底：未列名工具（含 read_file 分页——行数上限拦不住超长单行）一律 50K 闸
  return GENERIC_THRESHOLD_CHARS;
}

/** 路径段清洗（非法字符折叠为 _，截 80，空回退字面量） */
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
): { fullPath: string; displayPath: string; localRef: string | null } {
  const fileName = `${sanitizePathPart(toolName)}-${sanitizePathPart(toolCallId)}.txt`;
  if (workspaceRoot) {
    // info 工作区内会话 scratch（.yuna/local/tool-results/<threadId>/）：相对路径喂给模型
    // info （read_file 边界内可回读），并附 local:// 引用作为同一文件的稳定地址
    const refRel = `tool-results/${sanitizePathPart(threadId)}/${fileName}`;
    const relativeDir = `${LOCAL_SCRATCH_REL_DIR}/tool-results/${sanitizePathPart(threadId)}`;
    return {
      fullPath: path.join(workspaceRoot, ...relativeDir.split('/'), fileName),
      displayPath: `${relativeDir}/${fileName}`,
      localRef: buildLocalRef(refRel),
    };
  }
  // info 无工作区回退临时目录（displayPath 同 fullPath 绝对路径；scratch 引用不可用）
  const fullPath = path.join(
    process.env.TMPDIR || process.env.TEMP || '.',
    'yuna-tool-results',
    sanitizePathPart(threadId),
    fileName,
  );
  return { fullPath, displayPath: fullPath, localRef: null };
}

/** 取头部预览：先按字符预算切，再按行数上限收口，避免超长单行吃满头部预算 */
function takeHeadPreview(content: string): string {
  const clipped = content.slice(0, PERSIST_HEAD_CHARS);
  const lines = clipped.split('\n');
  if (lines.length <= PERSIST_SIDE_LINES) {
    return clipped;
  }
  return lines.slice(0, PERSIST_SIDE_LINES).join('\n');
}

/** 取尾部预览：先按字符预算切，再保留最后 N 行，确保尾部 limit/parse 告警可见 */
function takeTailPreview(content: string): string {
  const clipped = content.slice(-PERSIST_TAIL_CHARS);
  const lines = clipped.split('\n');
  if (lines.length <= PERSIST_SIDE_LINES) {
    return clipped;
  }
  return lines.slice(-PERSIST_SIDE_LINES).join('\n');
}

/**
 * 构建头+尾预览（中段省略）：大结果落盘后的内联视图。
 * 检索类工具（grep/ast_grep）的截断与解析告警位于结果尾部，只保留头部会让模型丢失关键信号。
 * @param content 完整工具结果文本
 * @returns preview 预览正文（含中段标记与截断提示）；无需省略时返回原文且 notice 为空
 */
function buildMiddlePreview(content: string): { preview: string; notice: string } {
  const head = takeHeadPreview(content);
  const tail = takeTailPreview(content);
  // info 原始内容可完整放进头尾预算时无需省略标记
  if (head.length + tail.length >= content.length) {
    return { preview: content, notice: '' };
  }
  // info 中段省略标记给出省略行数与字符数，便于模型判断信息量
  const omittedChars = Math.max(0, content.length - head.length - tail.length);
  const omittedLines = Math.max(0, countLines(content) - countLines(head) - countLines(tail));
  const marker = `\n\n[... ${omittedLines} lines (${omittedChars} chars) omitted ...]\n\n`;
  const notice = formatTruncateNotice(buildMiddleTruncateMeta({ original: content, head, tail }));
  return { preview: `${head}${marker}${tail}\n${notice}`, notice };
}

/** 构建 preview 替换消息 */
export function buildPersistedPreviewMessage(
  toolName: string,
  displayPath: string,
  originalSize: number,
  content: string,
  localRef?: string | null,
): string {
  const { preview } = buildMiddlePreview(content);
  return [
    '[Large tool result persisted]',
    `Tool: ${toolName}`,
    `Path: ${displayPath}`,
    `Original size: ${originalSize} chars`,
    // info local:// 引用行（同一文件的稳定地址；长结果避免全量入上下文的核心手段）
    ...(localRef ? [formatLocalRefNotice(localRef, originalSize)] : []),
    'Preview:',
    preview,
    // info 回读指引：完整原文在工作区内，read 直接取回（不再重跑命令/搜索）
    '(Full output saved to the path above — use read to retrieve it instead of re-running the tool.)',
  ].join('\n');
}

/** 持久化失败降级的内存截断 preview（错误不吞也不致命，尾部告警同样保留） */
function truncatedFallback(resultText: string): string {
  return buildMiddlePreview(resultText).preview;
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
  // info 预览本身可完整容纳时不落盘：否则写盘后内联体积不降反增（有效阈值取工具阈值与头尾预算的较大者）
  const effectiveThreshold = Math.max(threshold ?? 0, PERSIST_HEAD_CHARS + PERSIST_TAIL_CHARS);
  if (threshold === null || resultText.length <= effectiveThreshold || !toolCallId) {
    return { resultText, persisted: false };
  }
  const { fullPath, displayPath, localRef } = persistPathFor(
    workspaceRoot,
    threadId,
    toolName,
    toolCallId,
  );
  try {
    await fsp.mkdir(path.dirname(fullPath), { recursive: true });
    await fsp.writeFile(fullPath, resultText, 'utf8');
    return {
      resultText: buildPersistedPreviewMessage(
        toolName,
        displayPath,
        resultText.length,
        resultText,
        localRef,
      ),
      persisted: true,
    };
  } catch {
    // info 落盘失败降级为内存截断 preview（不中断回合，原文长度在提示中保留）
    return { resultText: truncatedFallback(resultText), persisted: false };
  }
}

