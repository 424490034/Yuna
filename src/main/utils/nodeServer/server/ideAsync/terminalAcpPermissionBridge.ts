// info 终端域 ACP 权限桥：permission_pending → 审批卡 + 用户决定回写 ACP
// info 权限列表消失（超时/会话关闭）时释放审批等待器，防挂起泄漏

import type { PendingPermission } from '../../../../../shared/types/codeCliAcp';
import { pickTerminalAcpPermissionOption } from './terminalAcpEventMap';
import type { TerminalAcpBridgeDeps, TerminalAcpBridgeTurnState } from './terminalAcpBridge';

/** 同步挂起权限：新请求转审批卡，已消失项释放等待器 */
export function syncTerminalAcpPermissions(
  state: TerminalAcpBridgeTurnState,
  list: PendingPermission[],
  deps: TerminalAcpBridgeDeps,
): void {
  const present = new Set(list.map((item) => item.toolCallId));
  for (const [toolCallId, entry] of state.approvals) {
    if (present.has(toolCallId)) {
      continue;
    }
    if (entry.approvalId) {
      deps.releaseApproval(entry.approvalId);
    }
    state.approvals.delete(toolCallId);
  }
  for (const item of list) {
    if (state.approvals.has(item.toolCallId)) {
      continue;
    }
    const entry: { approvalId: string | null } = { approvalId: null };
    state.approvals.set(item.toolCallId, entry);
    void deps
      .waitApproval({
        threadId: state.threadId,
        signal: state.controller.signal,
        toolName: `terminal-acp:${item.kind}`,
        detail: item.subject ?? `终端编码 CLI 权限请求（${item.kind}）`,
        emit: (request) => {
          entry.approvalId = request.approvalId;
          deps.emit(state.yunaWinId, { type: 'tool_approval_request', threadId: state.threadId, ...request });
        },
      })
      .then((approved) => {
        state.approvals.delete(item.toolCallId);
        const option = pickTerminalAcpPermissionOption(item.options, approved);
        if (option) {
          deps.answerPermission({
            threadId: state.threadId,
            toolCallId: item.toolCallId,
            optionId: option.optionId,
            epoch: item.epoch,
          });
        }
      });
  }
}
