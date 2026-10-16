// info ACP 能力缓存：把会话事件投影为能力快照（handshake），供渲染层连接前渲染
// info 能力快照转发：只有能力类事件（命令/配置/模式/模型）产生快照增量

import type { NormalizedAcpUpdate } from '../../../shared/types/codeCliAcp';

// info 能力快照（形状与握手 Blob 一致，键名保持协议原样）
export interface AcpHandshakeSnapshot {
  // info 可用模式
  availableModes?: unknown;
  // info 可用模型
  availableModels?: unknown;
  // info 配置项
  configOptions?: unknown;
  // info 可用命令
  availableCommands?: unknown;
}

// info 会话初始化结果（用于从 session/new 响应投影）
export interface SessionInitCatalogInput {
  // info 模式目录
  modes?: unknown;
  // info 模型目录
  models?: unknown;
  // info 配置项
  configOptions?: unknown;
}

// info 把单条归一事件投影为快照增量（非能力事件返回 null）
export function projectUpdateToHandshake(
  update: NormalizedAcpUpdate,
): Partial<AcpHandshakeSnapshot> | null {
  switch (update.kind) {
    case 'available_commands_update':
      return { availableCommands: update.commands };
    case 'config_options_sync':
      return { configOptions: update.options };
    default:
      return null;
  }
}

// info 从会话初始化结果投影初始快照（模式/模型/配置）
export function snapshotFromSessionInit(input: SessionInitCatalogInput): AcpHandshakeSnapshot {
  const snapshot: AcpHandshakeSnapshot = {};
  if (input.modes !== undefined) {
    snapshot.availableModes = input.modes;
  }
  if (input.models !== undefined) {
    snapshot.availableModels = input.models;
  }
  if (input.configOptions !== undefined) {
    snapshot.configOptions = input.configOptions;
  }
  return snapshot;
}

// info 合并 configOptions（按 id 合并：既有项按 id 覆盖，新项追加；非数组回退取 incoming）
export function mergeConfigOptions(existing: unknown, incoming: unknown): unknown {
  if (!Array.isArray(existing)) {
    return incoming;
  }
  if (!Array.isArray(incoming)) {
    return existing;
  }
  const merged = existing.slice();
  for (const option of incoming) {
    const id = (option as { id?: unknown } | null)?.id;
    const idx = merged.findIndex((item) => (item as { id?: unknown } | null)?.id === id);
    if (idx >= 0) {
      merged[idx] = option;
    } else {
      merged.push(option);
    }
  }
  return merged;
}

// info 合并快照增量（后者覆盖同名字段；configOptions 按 id 合并）
export function mergeHandshake(
  base: AcpHandshakeSnapshot,
  partial: Partial<AcpHandshakeSnapshot>,
): AcpHandshakeSnapshot {
  const next: AcpHandshakeSnapshot = { ...base, ...partial };
  if (base.configOptions !== undefined && partial.configOptions !== undefined) {
    next.configOptions = mergeConfigOptions(base.configOptions, partial.configOptions);
  }
  return next;
}
