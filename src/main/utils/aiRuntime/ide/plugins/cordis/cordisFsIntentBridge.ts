/**
 * cordisFsIntentBridge — 把 IDE 写盘管线接入 cordis fs 意图瀑布。
 *
 * 职责：
 *   1. 写前派发 `fs/write-intent` / `fs/edit-intent` / `fs/delete-intent`：
 *      插件返回护栏即拥有本次决策（如「必须先读过才能覆盖」）
 *   2. 写后派发 `fs/observed`：把最新版本登记为权威观测，供后续护栏比对
 *   3. 维护进程内「已观测版本」表（targetKey → version），版本由文件签名派生
 *
 * 约束：
 *   - 无 cordis 运行时或无监听器时零开销直通，不影响既有写盘行为
 *   - 监听器返回的护栏在写盘前校验，校验失败按失败返回（不写盘）
 *   - `fs/observed` 的监听器异常只记录，不影响已完成的写盘
 */
import fs from 'node:fs';
import path from 'node:path';

import { aiLogger } from '../../../../logger';
import { getRootCtx } from './cordisRuntime';

/** 写意图护栏（存在即拥有决策） */
export type CordisFsWriteIntent =
  | { kind: 'createIfAbsent' }
  | { kind: 'replaceIfVersion'; version: string };

/** 版本护栏（编辑/删除共用） */
export interface CordisFsVersionGuard {
  /** 期望版本 */
  version: string;
}

/** 观测结论 */
export type CordisFsObservation = { kind: 'present'; version: string } | { kind: 'absent' };

/** fs 意图派发结果 */
export interface CordisFsIntentResult {
  /** 是否被插件认领（返回了护栏） */
  claimed: boolean;
  /** 护栏（含版本） */
  guard?: CordisFsWriteIntent | CordisFsVersionGuard;
  /** 目标已观测版本（供宿主校验） */
  observedVersion?: string;
}

/** cordis 事件派发的最小结构契约 */
interface CordisFsContext {
  /** 瀑布式派发（最后一位为最内层 next） */
  waterfall: (name: string, ...args: unknown[]) => unknown;
  /** 同步派发（观测事件） */
  emit: (name: string, ...args: unknown[]) => void;
  /** 事件钩子表（判断是否有人监听） */
  events?: { _hooks?: Record<string, unknown[]> };
}

/** 已观测版本表（绝对路径 → 版本） */
const observedVersions = new Map<string, string>();

/**
 * 读取 cordis 上下文（未启动返回 undefined）
 *
 * @returns fs 派发所需的最小上下文
 */
function readCtx(): CordisFsContext | undefined {
  return getRootCtx() as unknown as CordisFsContext | undefined;
}

/**
 * 判断某事件是否注册了监听器（无监听零开销直通）
 *
 * @param name 事件名
 * @returns 是否有监听器
 */
function hasListeners(name: string): boolean {
  const hooks = readCtx()?.events?._hooks?.[name];
  return Array.isArray(hooks) && hooks.length > 0;
}

/**
 * 由文件签名派生可比较版本（不存在返回 undefined）
 *
 * 说明：宿主没有后端版本令牌，改用「大小 + 修改时间 + inode」派生，
 * 足以支撑「文件已被他人改动则拒绝覆盖」的护栏语义。
 *
 * @param absPath 绝对路径
 * @returns 版本串；文件不存在或不可读时 undefined
 */
export function deriveFsVersion(absPath: string): string | undefined {
  try {
    const stat = fs.statSync(absPath);
    if (!stat.isFile()) {
      return undefined;
    }
    return `${stat.size}:${Math.trunc(stat.mtimeMs)}:${stat.ino ?? 0}`;
  } catch {
    return undefined;
  }
}

/**
 * 登记目标的最新观测版本
 *
 * @param absPath 绝对路径
 * @param version 版本串；undefined 表示文件不存在
 */
export function recordFsObservation(absPath: string, version: string | undefined): void {
  const key = path.resolve(absPath);
  if (version === undefined) {
    observedVersions.delete(key);
    return;
  }
  observedVersions.set(key, version);
}

/**
 * 读取目标已登记观测版本
 *
 * @param absPath 绝对路径
 * @returns 版本串；未观测或无登记时 undefined
 */
export function readFsObservedVersion(absPath: string): string | undefined {
  return observedVersions.get(path.resolve(absPath));
}

/**
 * 清空观测表（运行时关闭时调用）
 */
export function resetFsObservations(): void {
  observedVersions.clear();
}

/**
 * 派发写/编辑/删除意图瀑布
 *
 * @param params 事件名、目标路径与 actor
 * @returns 认领结论；无人认领时 claimed=false
 */
export async function dispatchFsIntent(params: {
  event: 'fs/write-intent' | 'fs/edit-intent' | 'fs/delete-intent';
  absPath: string;
  actor?: unknown;
}): Promise<CordisFsIntentResult> {
  const ctx = readCtx();
  if (!ctx || !hasListeners(params.event)) {
    return { claimed: false, observedVersion: readFsObservedVersion(params.absPath) };
  }
  const displayPath = path.resolve(params.absPath);
  // info 目标对象含 targetKey（真实路径，护栏比对用）与 displayPath（UI/模型展示用）
  const target = { targetKey: displayPath, displayPath };
  try {
    const outcome = await ctx.waterfall(
      params.event,
      target,
      params.actor,
      () => Promise.resolve(undefined),
    );
    const guard = normalizeGuard(outcome);
    return {
      claimed: guard !== undefined,
      ...(guard ? { guard } : {}),
      observedVersion: readFsObservedVersion(params.absPath),
    };
  } catch (error) {
    // info 插件监听器抛错按拒绝处理：护栏类插件抛错意味着不允许本次写盘
    throw error instanceof Error ? error : new Error(String(error));
  }
}

/**
 * 归一插件返回的护栏（仅接受已知形状）
 *
 * @param value 插件返回值
 * @returns 护栏；非法形状返回 undefined
 */
function normalizeGuard(value: unknown): CordisFsWriteIntent | CordisFsVersionGuard | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  const record = value as { kind?: unknown; version?: unknown };
  if (record.kind === 'createIfAbsent') {
    return { kind: 'createIfAbsent' };
  }
  if (record.kind === 'replaceIfVersion' && typeof record.version === 'string') {
    return { kind: 'replaceIfVersion', version: record.version };
  }
  if (typeof record.version === 'string') {
    return { version: record.version };
  }
  return undefined;
}

/**
 * 校验写盘前护栏
 *
 * @param params 绝对路径、护栏与当前版本
 * @returns 校验失败原因；通过返回 undefined
 */
export function verifyFsGuard(params: {
  absPath: string;
  guard: CordisFsWriteIntent | CordisFsVersionGuard;
  currentVersion: string | undefined;
}): string | undefined {
  const { guard, currentVersion } = params;
  if ('kind' in guard && guard.kind === 'createIfAbsent') {
    return currentVersion === undefined
      ? undefined
      : `插件要求仅在目标不存在时创建，但文件已存在：${params.absPath}`;
  }
  const expected = guard.version;
  if (currentVersion === undefined) {
    return `插件要求目标存在且版本匹配，但文件不存在：${params.absPath}`;
  }
  if (currentVersion !== expected) {
    return `文件已在插件观测后被改动，请重新读取后再写入：${params.absPath}`;
  }
  return undefined;
}

/**
 * 派发写后观测事件（监听器异常只记录）
 *
 * @param params 绝对路径、观测结论与 actor
 */
export function emitFsObserved(params: {
  absPath: string;
  observation: CordisFsObservation;
  actor?: unknown;
}): void {
  recordFsObservation(
    params.absPath,
    params.observation.kind === 'present' ? params.observation.version : undefined,
  );
  const ctx = readCtx();
  if (!ctx || !hasListeners('fs/observed')) {
    return;
  }
  const displayPath = path.resolve(params.absPath);
  try {
    ctx.emit('fs/observed', { targetKey: displayPath, displayPath }, params.observation, params.actor);
  } catch (error) {
    aiLogger.warn(
      `[cordis] fs/observed listener failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
