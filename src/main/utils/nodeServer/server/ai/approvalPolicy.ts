// info 工具审批策略管理 — 始终允许工具列表的持久化读写
// info 用户在审批弹窗选择"始终允许"后，由前端调用本接口持久化，跨进程生命周期生效
// info 对齐参考实现 MCP disabledAutoApproveTools 的持久化语义
import type { LogicFuncProps } from '../../router';
// info B-P2: 使用带运行时快照同步的版本（store + 运行时策略快照双写）
// info 修复此前仅写持久化 store 导致"当前进程内同工具仍弹审批"的问题
import {
  persistAutoApproveTool,
  removePersistedAutoApproveTool,
} from '../../../aiRuntime/core/tools';
import { listAutoApproveTools } from '../../../aiRuntime/core/tools/approvalPolicyStore';

// info 请求体
interface ApprovalPolicyBody {
  // info 操作类型：add（新增始终允许）/ remove（移除）/ list（查询）
  action?: 'add' | 'remove' | 'list';
  // info 工具名（add/remove 必填）
  toolName?: string;
}

type RequestType = LogicFuncProps<void, ApprovalPolicyBody>;

export default async function (requestData: RequestType) {
  const { action, toolName } = requestData.requestBody.body ?? {};

  if (action === 'add') {
    if (typeof toolName !== 'string' || !toolName.trim()) {
      return { success: false, error: 'toolName 参数缺失' };
    }
    // info B-P2: 同时更新持久化 store 与运行时策略快照（当前进程立即生效）
    persistAutoApproveTool(toolName.trim());
    return { success: true, tools: listAutoApproveTools() };
  }

  if (action === 'remove') {
    if (typeof toolName !== 'string' || !toolName.trim()) {
      return { success: false, error: 'toolName 参数缺失' };
    }
    // info B-P2: 同时移除持久化 store 与运行时策略快照
    removePersistedAutoApproveTool(toolName.trim());
    return { success: true, tools: listAutoApproveTools() };
  }

  // info 默认走查询（含 action 为 list 或未传 action 的情况）
  return { success: true, tools: listAutoApproveTools() };
}
