// 发送 capabilities 归一化：permissionMode 映射审批策略，其余字段显式上报不静默丢弃
export type AgentChatPermissionMode = 'auto' | 'ask' | 'explore';

// 归一化结果
export interface NormalizedAgentChatCapabilities {
  // 合法权限模式；缺省或非法时为 null
  permissionMode: AgentChatPermissionMode | null;
  // 当前链路无法承载的字段名（用于诊断与显式提示）
  unsupportedKeys: readonly string[];
}

// 合法权限模式集合
const PERMISSION_MODES: ReadonlySet<string> = new Set<AgentChatPermissionMode>([
  'auto',
  'ask',
  'explore',
]);

// 归一化发送 capabilities（undefined 值视为未提供）
export function normalizeAgentChatCapabilities(
  raw?: Record<string, unknown> | null,
): NormalizedAgentChatCapabilities {
  if (!raw) {
    return { permissionMode: null, unsupportedKeys: [] };
  }
  // 解析出的权限模式
  let permissionMode: AgentChatPermissionMode | null = null;
  // 未支持字段
  const unsupportedKeys: string[] = [];
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined) {
      continue;
    }
    if (key === 'permissionMode') {
      if (typeof value === 'string' && PERMISSION_MODES.has(value)) {
        permissionMode = value as AgentChatPermissionMode;
      } else {
        unsupportedKeys.push('permissionMode');
      }
      continue;
    }
    unsupportedKeys.push(key);
  }
  return { permissionMode, unsupportedKeys };
}

// 是否要求自动放行工具审批（permissionMode=auto）
export function isAgentChatAutoApproveMode(mode: AgentChatPermissionMode | null): boolean {
  return mode === 'auto';
}
