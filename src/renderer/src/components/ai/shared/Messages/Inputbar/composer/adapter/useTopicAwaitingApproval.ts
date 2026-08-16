// info useTopicAwaitingApproval — 判断当前会话是否处于等待工具审批状态
// info 基于 Composer 覆盖层（tool-approval 类型）派生，approval 覆盖层存在即视为等待审批
// info 覆盖层由 useToolApprovalComposerOverrides 从 pendingApprovals 生成，与后端审批流强绑定

import { useMemo } from 'react';

import { useComposerContext } from '../ComposerContext';

// info 审批覆盖层 ID 前缀（与 useToolApprovalComposerOverrides 保持一致）
const TOOL_APPROVAL_OVERRIDE_PREFIX = 'tool-approval:';

/**
 * 判断当前会话是否处于等待工具审批状态。
 *
 * 审批状态由当前 Composer 实例自己的覆盖层派生——每个 Composer 实例持有
 * 独立的 ComposerContext，因此该状态天然按会话隔离，不存在跨会话串状态，
 * 无需额外传入会话标识。
 */
export function useTopicAwaitingApproval(): boolean {
  // info 读取当前 Composer 覆盖层（含审批覆盖层，按实例隔离）
  const composerContext = useComposerContext();

  return useMemo(() => {
    // info 存在 tool-approval 类型覆盖层即表示当前正在等待审批
    return (composerContext?.overrides ?? []).some((override) =>
      override.id.startsWith(TOOL_APPROVAL_OVERRIDE_PREFIX),
    );
  }, [composerContext?.overrides]);
}
