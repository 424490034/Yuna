/**
 * Spotlight 查询门面：默认关闭，校验查询后按需收集工作区候选并调用本地排序。
 * 不联网、不调用模型；关闭时不触碰文件系统。
 */

import { open } from 'node:fs/promises';
import path from 'node:path';

import { classifySpotlightIntent } from './spotlightIntentCore';
import { buildSpotlightPassage } from './spotlightPassageCore';
import { rankSpotlight } from './spotlightRankCore';
import { resolveSpotlightPolicy } from './spotlightPolicyCore';
import {
  collectSpotlightWorkspaceCandidates,
  type SpotlightSymlinkPolicy,
} from './spotlightWorkspaceCore';
import type {
  SpotlightIntent,
  SpotlightPolicyOverrides,
  SpotlightRankedItem,
} from './spotlightTypes';

/** 查询串最大长度 */
export const SPOTLIGHT_MAX_QUERY_LENGTH = 200;

/** 默认单文件片段读取字节上限 */
export const DEFAULT_MAX_PASSAGE_BYTES = 64 * 1024;

/** 单文件片段读取字节硬上限 */
export const MAX_PASSAGE_BYTES = 4 * 1024 * 1024;

/** 片段读取字节下限 */
const MIN_PASSAGE_BYTES = 1_024;

/** 工作区提供选项覆盖 */
export interface SpotlightWorkspaceOverrides {
  /** 忽略名称集合 */
  ignoreNames?: readonly string[];
  /** 是否纳入隐藏项 */
  includeHidden?: boolean;
  /** 最大遍历深度 */
  maxDepth?: number;
  /** 最大候选条数 */
  maxEntries?: number;
  /** 候选累计字节上限 */
  maxTotalBytes?: number;
  /** 符号链接策略 */
  symlinks?: SpotlightSymlinkPolicy;
  /** 是否附带源码片段（默认 true） */
  passages?: boolean;
  /** 片段上下文行数 */
  contextLines?: number;
  /** 片段单行最大字符数 */
  maxLineLength?: number;
  /** 片段最大行数 */
  maxLines?: number;
  /** 单文件片段读取字节上限 */
  maxPassageBytes?: number;
}

/** 查询结果原因 */
export type SpotlightQueryReason =
  | 'ok'
  | 'disabled'
  | 'invalid-query'
  | 'workspace-unavailable'
  | 'empty-workspace';

/** 查询请求 */
export interface SpotlightQueryRequest {
  /** 工作区根目录 */
  root: string;
  /** 查询串 */
  query: string;
  /** 可选相对作用域 */
  scope?: string;
  /** 策略覆盖（缺省关闭） */
  policy?: SpotlightPolicyOverrides;
  /** 工作区选项覆盖 */
  workspace?: SpotlightWorkspaceOverrides;
  /** 当前时间（毫秒，用于新近信号） */
  nowMs?: number;
}

/** 查询结果 */
export interface SpotlightQueryResult {
  /** 本次是否启用 */
  enabled: boolean;
  /** 是否仅本地执行 */
  localOnly: boolean;
  /** 结果原因 */
  reason: SpotlightQueryReason;
  /** 查询意图 */
  intent: SpotlightIntent;
  /** 是否发生任一截断 */
  truncated: boolean;
  /** 工作区候选是否被上限截断 */
  workspaceTruncated: boolean;
  /** top-N 是否被截断 */
  topNTruncated: boolean;
  /** 工作区读取到的文件条目数 */
  scanned: number;
  /** 参与排序的候选数 */
  considered: number;
  /** 命中数（截断前） */
  matched: number;
  /** top-N 排序条目 */
  items: SpotlightRankedItem[];
}

/** 空结果入参 */
interface EmptyResultInput {
  /** 是否启用 */
  enabled: boolean;
  /** 是否仅本地 */
  localOnly: boolean;
  /** 结果原因 */
  reason: SpotlightQueryReason;
  /** 查询意图 */
  intent: SpotlightIntent;
}

/**
 * 构造零结果。
 * @param input 空结果入参
 * @returns 查询结果
 */
function emptyResult(input: EmptyResultInput): SpotlightQueryResult {
  return {
    enabled: input.enabled,
    localOnly: input.localOnly,
    reason: input.reason,
    intent: input.intent,
    truncated: false,
    workspaceTruncated: false,
    topNTruncated: false,
    scanned: 0,
    considered: 0,
    matched: 0,
    items: [],
  };
}

/**
 * 校验查询串：非空且不超过长度上限。
 * @param query 原始查询值
 * @returns 是否为合法查询串
 */
function isValidQuery(query: unknown): query is string {
  if (typeof query !== 'string') {
    return false;
  }
  const trimmed = query.trim();
  return trimmed.length > 0 && trimmed.length <= SPOTLIGHT_MAX_QUERY_LENGTH;
}

/**
 * 读取文件头部的有界内容。
 * @param abs 文件绝对路径
 * @param maxBytes 读取字节上限
 * @returns 文本内容（读取失败时为 null）
 */
async function readBoundedContent(abs: string, maxBytes: number): Promise<string | null> {
  let handle: Awaited<ReturnType<typeof open>> | null = null;
  try {
    handle = await open(abs, 'r');
    const buffer = Buffer.alloc(maxBytes + 1);
    const { bytesRead } = await handle.read(buffer, 0, maxBytes + 1, 0);
    const length = Math.min(bytesRead, maxBytes);
    // info 截断可能落在多字节字符中间，去掉末尾替换符
    return buffer.subarray(0, length).toString('utf8').replace(/\uFFFD$/, '');
  } catch {
    return null;
  } finally {
    if (handle) {
      await handle.close().catch(() => undefined);
    }
  }
}

/** 片段整形选项 */
interface PassageShapeOptions {
  /** 工作区根目录 */
  root: string;
  /** 查询串 */
  query: string;
  /** 工作区覆盖项 */
  workspace: SpotlightWorkspaceOverrides;
}

/**
 * 为排序条目附带源码片段；读取失败或无命中时保留原条目。
 * @param items 排序条目
 * @param options 片段整形选项
 * @returns 附带片段的条目
 */
async function attachPassages(
  items: readonly SpotlightRankedItem[],
  options: PassageShapeOptions,
): Promise<SpotlightRankedItem[]> {
  const requestedBytes = options.workspace.maxPassageBytes;
  const safeBytes = requestedBytes !== undefined && Number.isFinite(requestedBytes)
    ? Math.floor(requestedBytes)
    : DEFAULT_MAX_PASSAGE_BYTES;
  const maxBytes = Math.min(MAX_PASSAGE_BYTES, Math.max(MIN_PASSAGE_BYTES, safeBytes));
  const shaped: SpotlightRankedItem[] = [];
  for (const item of items) {
    const content = await readBoundedContent(path.resolve(options.root, item.candidate.path), maxBytes);
    if (content === null) {
      shaped.push(item);
      continue;
    }
    const passage = buildSpotlightPassage({
      content,
      query: options.query,
      contextLines: options.workspace.contextLines,
      maxLineLength: options.workspace.maxLineLength,
      maxLines: options.workspace.maxLines,
    });
    shaped.push(passage ? { ...item, passage } : item);
  }
  return shaped;
}

/**
 * 查询工作区 Spotlight：默认关闭、按需遍历、本地排序与显式截断。
 * @param request 查询请求
 * @returns 查询结果
 */
export async function querySpotlightWorkspace(request: SpotlightQueryRequest): Promise<SpotlightQueryResult> {
  const policy = resolveSpotlightPolicy(request.policy);
  const intent = classifySpotlightIntent(request.query);
  // info 默认关闭：未显式启用时不读取文件系统
  if (!policy.enabled) {
    return emptyResult({ enabled: false, localOnly: policy.localOnly, reason: 'disabled', intent });
  }
  if (!isValidQuery(request.query)) {
    return emptyResult({ enabled: true, localOnly: policy.localOnly, reason: 'invalid-query', intent });
  }
  const workspace = request.workspace ?? {};
  const maxEntries = Math.min(policy.maxCandidates, workspace.maxEntries ?? policy.maxCandidates);
  const collected = await collectSpotlightWorkspaceCandidates({
    root: request.root,
    scope: request.scope,
    ignoreNames: workspace.ignoreNames,
    includeHidden: workspace.includeHidden,
    maxDepth: workspace.maxDepth,
    maxEntries,
    maxTotalBytes: workspace.maxTotalBytes,
    symlinks: workspace.symlinks,
  });
  if (!collected.available) {
    return emptyResult({ enabled: true, localOnly: policy.localOnly, reason: 'workspace-unavailable', intent });
  }
  if (collected.candidates.length === 0) {
    const empty = emptyResult({ enabled: true, localOnly: policy.localOnly, reason: 'empty-workspace', intent });
    return { ...empty, scanned: collected.scanned, workspaceTruncated: collected.truncated };
  }
  const ranked = rankSpotlight({
    query: request.query,
    candidates: collected.candidates,
    policy: request.policy,
    nowMs: request.nowMs,
  });
  // info 默认附带片段；显式关闭时保持纯排序结果
  const items = workspace.passages === false
    ? ranked.items
    : await attachPassages(ranked.items, { root: request.root, query: request.query, workspace });
  return {
    enabled: ranked.enabled,
    localOnly: ranked.localOnly,
    reason: 'ok',
    intent: ranked.intent,
    truncated: collected.truncated || ranked.truncated,
    workspaceTruncated: collected.truncated,
    topNTruncated: ranked.truncated,
    scanned: collected.scanned,
    considered: ranked.considered,
    matched: ranked.matched,
    items,
  };
}
