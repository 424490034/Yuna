// info OneBot 审批转发角色配置校验（启动与面板保存共用）

// info 校验入参
export interface ApprovalRelayRoleInput {
  // info 是否开启审批/提问转发
  enabled: boolean;
  // info 超管 QQ 号列表
  ownerIds?: string[];
  // info 管理员 QQ 号列表
  adminIds?: string[];
}

// info 校验结果
export interface ApprovalRelayRoleCheck {
  // info 是否通过校验
  ok: boolean;
  // info 未通过时的提示文案
  warning?: string;
}

// info 统计有效角色数量
function countRoles(ids?: string[]): number {
  return (ids ?? []).filter((id) => typeof id === 'string' && id.trim() !== '').length;
}

// info 开关开启但无超管/管理员时返回告警
export function checkApprovalRelayRoles(input: ApprovalRelayRoleInput): ApprovalRelayRoleCheck {
  if (!input.enabled) {
    return { ok: true };
  }
  if (countRoles(input.ownerIds) + countRoles(input.adminIds) > 0) {
    return { ok: true };
  }
  return {
    ok: false,
    warning: '已开启审批/提问转发，但未配置超管或管理员，转发后无人可处理审批',
  };
}
