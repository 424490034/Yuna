/**
 * toolResultPersistenceTargetCore — 工具结果落盘目标纯核心（洋葱圈 Core 层）
 * 职责：按工具名解析持久化阈值，清洗路径段并计算工作区内落盘路径；
 * 不含写盘 IO，供持久化编排层与附属结果本地化复用。
 */

import * as path from 'node:path';

import { LOCAL_SCRATCH_REL_DIR, buildLocalRef } from './localScratchCore';

/** MCP/LSP 类默认阈值 */
const DEFAULT_THRESHOLD_CHARS = 100_000;

/** 命令/浏览器类阈值 */
const COMMAND_THRESHOLD_CHARS = 30_000;

/** 搜索类阈值（与 grep 内存输出预算一致） */
const SEARCH_THRESHOLD_CHARS = 20_000;

/** 未列名工具通用阈值（50KB，全工具统一截断口径） */
const GENERIC_THRESHOLD_CHARS = 50_000;

/**
 * 单工具结果持久化阈值：
 * null = 永不持久化（结果必须完整，如 view_image 已压缩的多模态）
 */
export function thresholdCharsForTool(toolName: string): number | null {
  // info read 结果由 IDE 原生 read 自行做摘要/分页/硬上限，落盘预览只会诱导模型再 read 一次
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
  // info 兜底：未列名工具一律 50K 闸
  return GENERIC_THRESHOLD_CHARS;
}

/** 路径段清洗（非法字符折叠为 _，截 80，空回退字面量） */
export function sanitizePathPart(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80);
  return cleaned || 'item';
}

/** 落盘路径输入 */
export interface PersistPathInput {
  workspaceRoot: string | undefined;
  threadId: string;
  toolName: string;
  toolCallId: string;
}

/** 计算落盘路径（工作区内相对路径供模型 read_file 回读；无工作区回退系统临时目录） */
export function persistPathFor(input: PersistPathInput): {
  fullPath: string;
  displayPath: string;
  localRef: string | null;
} {
  const { workspaceRoot, threadId, toolName, toolCallId } = input;
  const fileName = `${sanitizePathPart(toolName)}-${sanitizePathPart(toolCallId)}.txt`;
  if (workspaceRoot) {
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
