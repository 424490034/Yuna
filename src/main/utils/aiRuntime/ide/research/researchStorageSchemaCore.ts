/**
 * Research 存储模式核心：状态与运行记录校验、历史裁剪。
 */

import {
  DEFAULT_MAX_HISTORY,
  HARD_MAX_HISTORY,
} from './researchStorageTypes';
import type { ResearchRunRecord, ResearchState, ResearchStatus, ResearchStopReason } from './researchTypes';

/** 全部合法状态 */
const STATUSES: readonly ResearchStatus[] = ['idle', 'running', 'paused', 'stopped', 'completed'];

/** 全部合法停止原因 */
const STOP_REASONS: readonly ResearchStopReason[] = [
  'disabled',
  'iteration-limit',
  'duration-limit',
  'network-denied',
  'source-denied',
  'command-denied',
  'tool-denied',
  'cancelled',
  'completed',
  'error',
];

/**
 * 收敛历史记录上限。
 * @param value 原始上限
 * @returns 收敛后的上限
 */
export function clampHistory(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return DEFAULT_MAX_HISTORY;
  }
  return Math.min(HARD_MAX_HISTORY, Math.max(1, Math.floor(value)));
}

/**
 * 判断状态值是否合法。
 * @param value 原始值
 * @returns 是否为合法状态
 */
function isResearchStatus(value: unknown): value is ResearchStatus {
  return typeof value === 'string' && (STATUSES as readonly string[]).includes(value);
}

/**
 * 判断停止原因是否合法。
 * @param value 原始值
 * @returns 是否为合法停止原因
 */
function isStopReason(value: unknown): value is ResearchStopReason {
  return typeof value === 'string' && (STOP_REASONS as readonly string[]).includes(value);
}

/**
 * 校验单条运行记录。
 * @param raw 原始记录
 * @returns 合法记录（非法时为 null）
 */
function parseRunRecord(raw: unknown): ResearchRunRecord | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  /** 原始记录对象 */
  const value = raw as Record<string, unknown>;
  if (typeof value.runId !== 'string' || typeof value.command !== 'string') {
    return null;
  }
  if (typeof value.startedAt !== 'number' || !Number.isFinite(value.startedAt)) {
    return null;
  }
  if (value.finishedAt !== null && (typeof value.finishedAt !== 'number' || !Number.isFinite(value.finishedAt))) {
    return null;
  }
  if (value.exitCode !== null && (typeof value.exitCode !== 'number' || !Number.isFinite(value.exitCode))) {
    return null;
  }
  if (value.stopReason !== null && !isStopReason(value.stopReason)) {
    return null;
  }
  return {
    runId: value.runId,
    command: value.command,
    startedAt: value.startedAt,
    finishedAt: value.finishedAt as number | null,
    exitCode: value.exitCode as number | null,
    stopReason: value.stopReason as ResearchStopReason | null,
  };
}

/**
 * 校验完整状态模式。
 * @param raw 原始状态
 * @returns 合法状态（非法时为 null）
 */
export function parseResearchState(raw: unknown): ResearchState | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  /** 原始状态对象 */
  const value = raw as Record<string, unknown>;
  if (!isResearchStatus(value.status) || typeof value.iteration !== 'number' || !Number.isFinite(value.iteration)) {
    return null;
  }
  if (value.startedAt !== null && (typeof value.startedAt !== 'number' || !Number.isFinite(value.startedAt))) {
    return null;
  }
  if (value.updatedAt !== null && (typeof value.updatedAt !== 'number' || !Number.isFinite(value.updatedAt))) {
    return null;
  }
  if (value.stopReason !== null && !isStopReason(value.stopReason)) {
    return null;
  }
  if (!Array.isArray(value.runs)) {
    return null;
  }
  /** 校验后的运行记录 */
  const runs: ResearchRunRecord[] = [];
  for (const item of value.runs) {
    const record = parseRunRecord(item);
    if (!record) {
      return null;
    }
    runs.push(record);
  }
  return {
    status: value.status,
    iteration: Math.max(0, Math.floor(value.iteration)),
    startedAt: value.startedAt as number | null,
    updatedAt: value.updatedAt as number | null,
    stopReason: value.stopReason as ResearchStopReason | null,
    runs,
  };
}

/**
 * 按上限保留最新运行记录。
 * @param state 原状态
 * @param maxHistory 历史上限
 * @returns 裁剪结果
 */
export function boundRuns(state: ResearchState, maxHistory: number): { state: ResearchState; truncated: boolean } {
  if (state.runs.length <= maxHistory) {
    return { state, truncated: false };
  }
  return {
    state: { ...state, runs: state.runs.slice(state.runs.length - maxHistory) },
    truncated: true,
  };
}
