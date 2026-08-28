// info permissionMode.ts：Edge 权限模式 → 工具审批回调注入
// info 对齐 UI 三档语义：auto 全部免审批 / explore 只读放行 / ask 及未设置维持原审批判定

import type { ToolSet } from 'ai';
import type { EdgeChatParams } from '../types';

// info Edge 只读观察类工具集合（explore 模式下自动放行）
const EDGE_READ_ONLY_TOOLS = new Set([
  'page_read_page',
  'page_screenshot',
  'page_hover',
]);

// info 带 needsApproval 回调的 SDK 工具最小结构
interface SdkToolWithApproval {
  needsApproval?: (input: unknown, ctx: unknown) => Promise<boolean>;
}

// info 将 Edge 权限模式注入工具集的审批回调
// info auto：所有工具直接放行（用户已明确授权全自动执行）
// info explore：只读观察工具放行，写操作仍走原审批判定（含 forceApproval 工具）
// info ask/未设置：不修改任何审批行为
export function applyEdgePermissionMode(
  toolSet: ToolSet,
  permissionMode?: EdgeChatParams['permissionMode'],
): void {
  // info ask 与未设置时维持原判定，直接返回
  if (!permissionMode || permissionMode === 'ask') {
    return;
  }

  for (const key of Object.keys(toolSet)) {
    const sdkTool = toolSet[key] as SdkToolWithApproval;
    const original = sdkTool.needsApproval;
    if (typeof original !== 'function') {
      continue;
    }
    if (permissionMode === 'auto') {
      // info 自动模式：needsApproval 恒 false，SDK 直接执行工具
      sdkTool.needsApproval = async () => false;
    } else if (EDGE_READ_ONLY_TOOLS.has(key)) {
      // info 探索模式：只读观察工具放行
      sdkTool.needsApproval = async () => false;
    }
  }
}
