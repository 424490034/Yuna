import { NodeIPCServerUrl } from '../../../consts/router';
import { RoleModel } from '../../../store/groupChat/roleModel';
import type { GroupRoleBindingSql } from '../../../store/groupChat/roleModel';
import { buildSoulMdForBinding } from './soulMdBuilder';
import { writeSoulMdToAgent } from './gatewayRpc';
import type { LogicFuncProps } from '../../index';

/* 将SQL行转换为前端AgentBinding格式 */
function sqlToBinding(row: GroupRoleBindingSql) {
  return {
    id: row.bindingId,
    roomId: row.roomId,
    agentId: row.agentId,
    agentName: row.agentName ?? '',
    roleId: row.roleId,
    boundAt: row.boundAt,
    isCoordinator: row.isCoordinator,
    customSystemPrompt: row.customSystemPrompt,
  };
}

/* Agent绑定路由处理 */
export const groupChatAgentBindingRoutes = {
  /* 绑定Agent到角色 */
  [NodeIPCServerUrl.OpenClawGroupChatAgentBind]: async ({ requestBody }: LogicFuncProps<{
    roomId: string;
    agentId: string;
    roleId: string;
    isCoordinator?: boolean;
    customSystemPrompt?: string;
    agentName?: string;
  }, unknown>) => {
    const data = requestBody.body;
    /* 校验必填参数 */
    if (!data.roomId || !data.agentId || !data.roleId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    /* 校验角色是否存在 */
    const role = await RoleModel.queryRoleById(data.roleId);
    if (!role) {
      return { success: false, data: null, error: { code: 'ROLE_NOT_FOUND', message: '角色不存在' } };
    }
    /* 校验Agent是否已在该房间绑定 */
    const existingBinding = await RoleModel.queryBindingByRoomAndAgent(data.roomId, data.agentId);
    if (existingBinding) {
      return { success: false, data: null, error: { code: 'AGENT_ALREADY_BOUND', message: 'Agent已绑定' } };
    }
    /* 校验协调者唯一性 */
    if (data.isCoordinator) {
      const coordinator = await RoleModel.queryCoordinatorBinding(data.roomId);
      if (coordinator) {
        return { success: false, data: null, error: { code: 'COORDINATOR_EXISTS', message: '协调者已存在' } };
      }
    }
    /* 生成绑定唯一ID */
    const bindingId = `bind_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const now = Date.now();
    /* 创建绑定 */
    await RoleModel.createBinding({
      bindingId,
      roomId: data.roomId,
      agentId: data.agentId,
      agentName: data.agentName ?? null,
      roleId: data.roleId,
      boundAt: now,
      isCoordinator: data.isCoordinator ?? false,
      customSystemPrompt: data.customSystemPrompt ?? null,
      createTime: now,
      updateTime: now,
    });
    /* 查询并返回新绑定 */
    const newBinding = await RoleModel.queryBindingById(bindingId);
    /* 写入SOUL.md到Agent workspace（参照agents-uni/chat的SOUL.md持久化） */
    let soulMdWarning: string | null = null;
    try {
      const soulContent = buildSoulMdForBinding(role, data.agentId);
      /* 通过Gateway RPC写入SOUL.md */
      await writeSoulMdToAgent(data.agentId, soulContent);
    } catch (err) {
      /* SOUL.md写入失败时记录警告信息，返回给前端提示用户 */
      soulMdWarning = `角色绑定成功，但SOUL.md写入失败：${(err as Error).message}`;
    }
    return {
      success: true,
      data: newBinding ? { ...sqlToBinding(newBinding), soulMdWarning } : null,
      error: soulMdWarning ? { code: 'SOUL_MD_WRITE_FAILED', message: soulMdWarning } : null,
    };
  },

  /* 解绑Agent */
  [NodeIPCServerUrl.OpenClawGroupChatAgentUnbind]: async ({ requestBody }: LogicFuncProps<{
    bindingId: string;
    roomId: string;
  }, unknown>) => {
    const data = requestBody.body;
    /* 校验必填参数 */
    if (!data.bindingId || !data.roomId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    /* 校验绑定是否存在 */
    const existing = await RoleModel.queryBindingById(data.bindingId);
    if (!existing) {
      return { success: false, data: null, error: { code: 'BINDING_NOT_FOUND', message: '绑定不存在' } };
    }
    /* 删除绑定 */
    const result = await RoleModel.deleteBinding(data.bindingId);
    return { success: result, data: result, error: null };
  },

  /* 查询房间绑定列表 */
  [NodeIPCServerUrl.OpenClawGroupChatAgentBindingList]: async ({ requestBody }: LogicFuncProps<{ roomId: string }, unknown>) => {
    const data = requestBody.body;
    /* 校验roomId必填 */
    if (!data.roomId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    /* 查询绑定列表 */
    const result = await RoleModel.queryBindingsByRoomId(data.roomId);
    const bindings = result.list.map(sqlToBinding);
    return { success: true, data: bindings, error: null };
  },

  /* 更新绑定配置 */
  [NodeIPCServerUrl.OpenClawGroupChatAgentBindingUpdate]: async ({ requestBody }: LogicFuncProps<{
    bindingId: string;
    updates: Record<string, unknown>;
  }, unknown>) => {
    const data = requestBody.body;
    /* 校验bindingId必填 */
    if (!data.bindingId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    /* 校验绑定是否存在 */
    const existing = await RoleModel.queryBindingById(data.bindingId);
    if (!existing) {
      return { success: false, data: null, error: { code: 'BINDING_NOT_FOUND', message: '绑定不存在' } };
    }
    /* 校验协调者唯一性 */
    if (data.updates.isCoordinator === true) {
      const coordinator = await RoleModel.queryCoordinatorBinding(existing.roomId);
      if (coordinator && coordinator.bindingId !== data.bindingId) {
        return { success: false, data: null, error: { code: 'COORDINATOR_EXISTS', message: '协调者已存在' } };
      }
    }
    /* 构建更新数据 */
    const updateData: Record<string, unknown> = { ...data.updates, updateTime: Date.now() };
    /* 更新绑定 */
    const result = await RoleModel.updateBinding(data.bindingId, updateData as Partial<Omit<GroupRoleBindingSql, 'id' | 'bindingId'>>);
    return { success: result, data: result, error: null };
  },
};
