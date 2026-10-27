// info Edge 发送 capabilities 归一化：仅 permissionMode 可映射到审批策略，其余字段显式上报
// info 旧 Edge 桥的 edgeParams 在 yuna chat:send 中无对应契约，不能静默丢弃调用方字段

// info 可识别的权限模式（与旧 Edge 对话参数同名）
export type EdgePermissionMode = 'auto' | 'ask' | 'explore';

// info 归一化结果
export interface NormalizedEdgeCapabilities {
  // info 合法权限模式；缺省或非法时为 null
  permissionMode: EdgePermissionMode | null;
  // info 当前 yuna 链路无法承载的字段名（用于诊断与显式提示）
  unsupportedKeys: readonly string[];
}

// info 合法权限模式集合
const PERMISSION_MODES: ReadonlySet<string> = new Set<EdgePermissionMode>([
  'auto',
  'ask',
  'explore',
]);

// info 归一化发送 capabilities（undefined 值视为未提供）
export function normalizeEdgeCapabilities(
  raw?: Record<string, unknown> | null,
): NormalizedEdgeCapabilities {
  if (!raw) {
    return { permissionMode: null, unsupportedKeys: [] };
  }
  // info 解析出的权限模式
  let permissionMode: EdgePermissionMode | null = null;
  // info 未支持字段
  const unsupportedKeys: string[] = [];
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined) {
      continue;
    }
    if (key === 'permissionMode') {
      if (typeof value === 'string' && PERMISSION_MODES.has(value)) {
        permissionMode = value as EdgePermissionMode;
      } else {
        unsupportedKeys.push('permissionMode');
      }
      continue;
    }
    unsupportedKeys.push(key);
  }
  return { permissionMode, unsupportedKeys };
}

// info 是否要求自动放行工具审批（permissionMode=auto）
export function isEdgeAutoApproveCapability(
  raw?: Record<string, unknown> | null,
): boolean {
  return normalizeEdgeCapabilities(raw).permissionMode === 'auto';
}
