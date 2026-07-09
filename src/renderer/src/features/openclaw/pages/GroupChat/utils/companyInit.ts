/**
 * 公司环境初始化验证器
 * 参照CrewAI的_validate_inputs + ChatDev的set_roster
 * 创建公司时验证配置兼容性 + 为每个Agent创建SessionKey + 注入SOUL.md
 */

/* 角色绑定信息 */
interface RoleBindingInfo {
  /* 角色ID */
  roleId: string;
  /* 角色名称 */
  roleName: string;
  /* 是否协调者 */
  isCoordinator: boolean;
  /* 绑定的Agent ID */
  agentId: string | null;
}

/* 验证结果 */
interface ValidationResult {
  /* 是否通过 */
  valid: boolean;
  /* 错误列表 */
  errors: string[];
  /* 警告列表 */
  warnings: string[];
}

/**
 * 验证公司配置兼容性
 * 参照CrewAI的_validate_inputs
 * @param bindings 角色绑定列表
 * @param collaborationMode 协作模式
 * @returns 验证结果
 */
export function validateCompanyConfig(
  bindings: RoleBindingInfo[],
  collaborationMode: string,
): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  /* 验证1：至少有一个角色 */
  if (bindings.length === 0) {
    errors.push('公司必须至少有一个角色');
  }

  /* 验证2：至少有一个协调者角色且已绑定Agent */
  const coordinators = bindings.filter((b) => b.isCoordinator);
  if (coordinators.length === 0 && collaborationMode !== 'parallel') {
    errors.push('非并行模式需要至少一个协调者角色');
  }
  const unboundCoordinators = coordinators.filter((b) => !b.agentId);
  if (unboundCoordinators.length > 0) {
    errors.push(`协调者角色 "${unboundCoordinators[0].roleName}" 未绑定Agent`);
  }

  /* 验证3：协作模式与角色配置兼容 */
  if (collaborationMode === 'hierarchical' && coordinators.length === 0) {
    errors.push('层级模式需要协调者角色');
  }

  /* 警告：未绑定Agent的角色 */
  const unboundRoles = bindings.filter((b) => !b.isCoordinator && !b.agentId);
  if (unboundRoles.length > 0) {
    warnings.push(`${unboundRoles.length}个非协调者角色未绑定Agent，将无法参与任务执行`);
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * 为Agent生成群聊SessionKey
 * 参照agents-uni/chat的SessionKey格式
 * @param agentId Agent ID
 * @param companyId 公司ID
 * @returns SessionKey字符串
 */
export function buildGroupChatSessionKey(
  agentId: string,
  companyId: string,
): string {
  return `agent:${agentId}:groupchat:${companyId}`;
}

/**
 * 构建群组级系统提示词
 * 参照ChatDev的ChatEnv配置
 * @param companyName 公司名称
 * @param companyDesc 公司描述
 * @param collaborationMode 协作模式
 * @param memberNames 成员名称列表
 * @returns 群组上下文提示词
 */
export function buildCompanyInitPrompt(
  companyName: string,
  companyDesc: string,
  collaborationMode: string,
  memberNames: string[],
): string {
  return `[群聊上下文初始化]
你正在"${companyName}"公司的群聊中协作。
公司描述：${companyDesc}
协作模式：${collaborationMode}
群聊成员：${memberNames.join('、')}

请根据你的角色职责参与群聊讨论。`;
}
