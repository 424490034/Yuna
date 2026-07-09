/**
 * SOUL.md内容构建器
 * 参照agents-uni/chat的SOUL.md写入方式
 * 通过agents.files.set RPC持久化到Agent workspace
 */
import type { GroupRoleSql } from '../../../store/groupChat/roleModel';

/**
 * 为Agent绑定构建SOUL.md内容
 * 参照CrewAI的三段式定义 + agents-uni/chat的SOUL.md模板
 * @param role 角色SQL行
 * @param agentId Agent ID
 * @returns SOUL.md文件内容
 */
export function buildSoulMdForBinding(
  role: GroupRoleSql,
  agentId: string,
): string {
  const capabilities = role.capabilities
    ? JSON.parse(role.capabilities as string)
    : [];
  const isCoordinator = capabilities.includes('coordination');

  return `# ${role.name}

## 身份
${role.backstory}

## 目标
${role.goal}

## 职责
${role.role}

## 协作规则
- 当被@提及时必须响应
- 仅处理与${role.name}职责相关的任务
- ${isCoordinator ? '作为协调者，你需要拆解任务和汇总结果' : '专注于你负责的子任务'}
- 完成后用"## 完成总结"标记输出

## Agent ID
${agentId}
`;
}
