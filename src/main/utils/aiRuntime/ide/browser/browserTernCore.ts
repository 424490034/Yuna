// info Tern 面板探测：从环境识别面板与套接字，校验可达性并解析目标选择
// info 只做本地环境与文件系统检查，不联网、不伪造成功

import { type Stats } from 'node:fs';
import { stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';

/** Tern 停用开关环境变量名 */
export const TERN_ENABLED_ENV = 'YUNA_BROWSER_TERN';

/** 判定为停用的取值集合 */
const DISABLED_VALUES = new Set(['0', 'false', 'off', 'no', 'disabled']);

/** Windows 命名管道前缀 */
const WINDOWS_PIPE_PREFIX = '\\\\.\\pipe\\';

/** Tern 不可用原因 */
export type TernUnavailableReason =
  | 'disabled'
  | 'not-in-tern-pane'
  | 'invalid-pane'
  | 'socket-not-configured'
  | 'socket-not-absolute'
  | 'socket-missing'
  | 'socket-not-a-socket';

/** Tern 可选能力快照 */
export interface TernCapability {
  /** 固定为 Tern 可选能力 */
  kind: 'tern';
  /** 是否可用 */
  available: boolean;
  /** 面板编号 */
  pane?: number;
  /** 面板套接字路径 */
  socketPath?: string;
  /** 不可用原因 */
  reason?: TernUnavailableReason;
  /** 可诊断细节 */
  detail?: string;
  /** 套接字曾配置但当前不可达 */
  stale: boolean;
}

/** Tern 探测输入 */
export interface TernProbeInput {
  /** 环境变量快照 */
  env?: Record<string, string | undefined>;
  /** 目标平台 */
  platform?: NodeJS.Platform;
}

/** Tern 块/目标形状 */
export interface TernTarget {
  target: string;
  title: string;
  url: string;
  shown?: boolean;
  driven?: boolean;
  docked?: boolean;
}

/** 解析后的目标查询 */
export type TernTargetQuery =
  | { kind: 'id'; id: number }
  | { kind: 'text'; needle: string }
  | { kind: 'empty' };

/** 目标选择输入 */
export interface TernTargetSelectionInput {
  targets: readonly TernTarget[];
  target: string;
  takenTargets?: readonly string[];
}

/** 目标选择结果 */
export interface TernTargetSelection {
  query: TernTargetQuery;
  matched?: TernTarget;
  candidates: TernTarget[];
}

/** 读取文件状态，缺失或不可访问时返回 null */
async function statOrNull(filePath: string): Promise<Stats | null> {
  try {
    return await stat(filePath);
  } catch {
    return null;
  }
}

/** 判断 Tern 是否被显式停用 */
function isTernDisabled(env: Record<string, string | undefined>): boolean {
  const raw = (env[TERN_ENABLED_ENV] ?? '').trim().toLowerCase();
  return raw !== '' && DISABLED_VALUES.has(raw);
}

/** 解析面板编号（仅接受正安全整数） */
function parsePane(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return undefined;
  }
  const pane = Number(trimmed);
  return Number.isSafeInteger(pane) && pane > 0 ? pane : undefined;
}

/** 校验套接字路径是否真实可达 */
async function validateSocket(
  socketPath: string,
  platform: NodeJS.Platform,
): Promise<{ available: boolean; reason?: TernUnavailableReason; detail?: string }> {
  if (platform === 'win32' && socketPath.startsWith(WINDOWS_PIPE_PREFIX)) {
    return { available: true };
  }
  if (!isAbsolute(socketPath)) {
    return {
      available: false,
      reason: 'socket-not-absolute',
      detail: `tern socket path is not absolute: ${socketPath}`,
    };
  }
  const info = await statOrNull(socketPath);
  if (!info) {
    return {
      available: false,
      reason: 'socket-missing',
      detail: `tern socket not found: ${socketPath}`,
    };
  }
  if (platform !== 'win32' && !info.isSocket()) {
    return {
      available: false,
      reason: 'socket-not-a-socket',
      detail: `tern socket path is not a socket: ${socketPath}`,
    };
  }
  return { available: true };
}

/** 探测当前进程是否可接入 Tern 面板 */
export async function probeTernCapability(
  input: TernProbeInput = {},
): Promise<TernCapability> {
  const env = input.env ?? process.env;
  const platform = input.platform ?? process.platform;
  if (isTernDisabled(env)) {
    return { kind: 'tern', available: false, reason: 'disabled', stale: false };
  }
  const rawPane = (env.TERN_PANE ?? '').trim();
  const socketPath = (env.TERN_PANE_SOCKET ?? '').trim();
  if (!rawPane && !socketPath) {
    return {
      kind: 'tern',
      available: false,
      reason: 'not-in-tern-pane',
      stale: false,
    };
  }
  const pane = parsePane(rawPane);
  if (pane === undefined) {
    return {
      kind: 'tern',
      available: false,
      reason: 'invalid-pane',
      detail: `TERN_PANE is not a positive integer: ${rawPane || '<empty>'}`,
      stale: false,
    };
  }
  if (!socketPath) {
    return {
      kind: 'tern',
      available: false,
      pane,
      reason: 'socket-not-configured',
      stale: false,
    };
  }
  const socket = await validateSocket(socketPath, platform);
  if (!socket.available) {
    return {
      kind: 'tern',
      available: false,
      pane,
      socketPath,
      reason: socket.reason,
      detail: socket.detail,
      stale: true,
    };
  }
  return { kind: 'tern', available: true, pane, socketPath, stale: false };
}

/** 安全解析目标文本：数字按 id，其余按大小写不敏感文本 */
export function parseTernTargetQuery(raw: string): TernTargetQuery {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { kind: 'empty' };
  }
  if (/^\d+$/.test(trimmed)) {
    const id = Number(trimmed);
    if (Number.isSafeInteger(id) && id > 0) {
      return { kind: 'id', id };
    }
  }
  return { kind: 'text', needle: trimmed.toLowerCase() };
}

/** 计算目标优先级：可见优先，其次未被脚本驱动 */
function rankTarget(target: TernTarget): number {
  return (target.shown === true ? 2 : 0) + (target.driven === false ? 1 : 0);
}

/** 按编号或文本选择目标，并排除已被占用的块 */
export function selectTernTarget(
  input: TernTargetSelectionInput,
): TernTargetSelection {
  const query = parseTernTargetQuery(input.target);
  const taken = new Set(input.takenTargets ?? []);
  const free = input.targets.filter((target) => !taken.has(target.target));
  if (query.kind === 'empty') {
    return { query, candidates: free };
  }
  if (query.kind === 'id') {
    const matched = free.find((target) => target.target === String(query.id));
    return matched
      ? { query, matched, candidates: [matched] }
      : { query, candidates: [] };
  }
  const candidates = free.filter(
    (target) =>
      target.url.toLowerCase().includes(query.needle) ||
      target.title.toLowerCase().includes(query.needle),
  );
  /** 当前优先级最高的候选 */
  let matched: TernTarget | undefined;
  for (const candidate of candidates) {
    if (!matched || rankTarget(candidate) > rankTarget(matched)) {
      matched = candidate;
    }
  }
  return {
    query,
    ...(matched ? { matched } : {}),
    candidates,
  };
}
