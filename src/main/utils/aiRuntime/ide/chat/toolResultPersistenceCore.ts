/**
 * toolResultPersistenceCore — 超大工具结果落盘持久化纯核心（洋葱圈 Core 层）
 * ：超阈值结果写盘、结果替换为可回读的 preview 消息，
 * 模型可经 read_file 回读完整原文（落盘目录位于工作区内，read_file 边界覆盖）。
 * 修复此前「注释声明与实现不符」：grep 20K/MCP 32K/命令 100K 均为内存截断原文即弃。
 */

import { promises as fsp } from 'node:fs';
import * as path from 'node:path';

import { buildTruncateMeta, formatTruncateNotice } from './toolOutputMetaCore';
import { LOCAL_SCRATCH_REL_DIR, buildLocalRef, formatLocalRefNotice } from './localScratchCore';

/** 替换消息中 preview 的最大字符数 */
export const PERSIST_PREVIEW_CHARS = 4_000;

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
  // info 与 omp 的 read 输出预算语义一致：读结果不再二次落盘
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

/** 构建 preview 替换消息 */
export function buildPersistedPreviewMessage(
  toolName: string,
  displayPath: string,
  originalSize: number,
  content: string,
  localRef?: string | null,
): string {
  // info preview 超限时统一截断元数据提示（B2）：结构化行号区间替代自由文案
  const previewBody = content.slice(0, PERSIST_PREVIEW_CHARS);
  const preview =
    content.length > PERSIST_PREVIEW_CHARS
      ? `${previewBody}\n${formatTruncateNotice(
          buildTruncateMeta({
            original: content,
            kept: previewBody,
            direction: 'head',
          }),
        )}`
      : content;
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

/** 持久化失败降级的内存截断 preview（错误不吞也不致命） */
function truncatedFallback(resultText: string): string {
  // info 统一截断元数据提示（B2）：与 preview 主路径同格式
  const kept = resultText.slice(0, PERSIST_PREVIEW_CHARS);
  return `${kept}\n${formatTruncateNotice(
    buildTruncateMeta({
      original: resultText,
      kept,
      direction: 'head',
    }),
  )}`;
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
