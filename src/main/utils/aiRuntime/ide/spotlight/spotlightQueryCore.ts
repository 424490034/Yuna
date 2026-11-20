/**
 * Spotlight 查询门面：默认关闭，校验查询后按需收集工作区候选并调用本地排序。
 * 不联网、不调用模型；关闭时不触碰文件系统。
 */

import { rankSpotlight } from './spotlightRankCore';
import { resolveSpotlightPolicy } from './spotlightPolicyCore';
import {
  collectSpotlightWorkspaceCandidates,
  type SpotlightSymlinkPolicy,
} from './spotlightWorkspaceCore';
import type {
  SpotlightPolicyOverrides,
  SpotlightRankedItem,
} from './spotlightTypes';

/** 查询串最大长度 */
export const SPOTLIGHT_MAX_QUERY_LENGTH = 200;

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
 * 查询工作区 Spotlight：默认关闭、按需遍历、本地排序与显式截断。
 * @param request 查询请求
 * @returns 查询结果
 */
export async function querySpotlightWorkspace(request: SpotlightQueryRequest): Promise<SpotlightQueryResult> {
  const policy = resolveSpotlightPolicy(request.policy);
  // info 默认关闭：未显式启用时不读取文件系统
  if (!policy.enabled) {
    return emptyResult({ enabled: false, localOnly: policy.localOnly, reason: 'disabled' });
  }
  if (!isValidQuery(request.query)) {
    return emptyResult({ enabled: true, localOnly: policy.localOnly, reason: 'invalid-query' });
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
    return emptyResult({ enabled: true, localOnly: policy.localOnly, reason: 'workspace-unavailable' });
  }
  if (collected.candidates.length === 0) {
    const empty = emptyResult({ enabled: true, localOnly: policy.localOnly, reason: 'empty-workspace' });
    return { ...empty, scanned: collected.scanned, workspaceTruncated: collected.truncated };
  }
  const ranked = rankSpotlight({
    query: request.query,
    candidates: collected.candidates,
    policy: request.policy,
    nowMs: request.nowMs,
  });
  return {
    enabled: ranked.enabled,
    localOnly: ranked.localOnly,
    reason: 'ok',
    truncated: collected.truncated || ranked.truncated,
    workspaceTruncated: collected.truncated,
    topNTruncated: ranked.truncated,
    scanned: collected.scanned,
    considered: ranked.considered,
    matched: ranked.matched,
    items: ranked.items,
  };
}
