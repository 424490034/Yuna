import { NodeIPCServerUrl } from '../../../consts/router';
import type { LogicFuncProps } from '../../index';
import { RoleModel } from '../../../store/groupChat/roleModel';
import type { GroupRoleSql } from '../../../store/groupChat/roleModel';
import { injectToAgent } from './gatewayRpc';
import { buildSoulMdForBinding } from './soulMdBuilder';
import { BUILTIN_ROLE_TEMPLATES } from './roleTemplates';

/* 角色数量上限 */
const MAX_ROLE_COUNT = 10;

/* 角色名称最大长度 */
const MAX_ROLE_NAME_LENGTH = 20;

/* 将SQL行转换为前端RoleDefinition格式 */
function sqlToRole(row: GroupRoleSql) {
  return {
    id: row.roleId,
    name: row.name,
    description: row.description ?? '',
    role: row.role,
    goal: row.goal,
    backstory: row.backstory,
    capabilities: row.capabilities ? JSON.parse(row.capabilities) : [],
    icon: row.icon,
    systemPromptTemplate: row.systemPromptTemplate,
    inputTemplate: row.inputTemplate,
    outputTemplate: row.outputTemplate,
    recommendedModelTier: row.recommendedModelTier,
    isBuiltin: Boolean(row.isBuiltin),
    isTemplate: Boolean(row.isTemplate),
    createdAt: row.createTime,
    updatedAt: row.updateTime,
  };
}

/* 单个角色创建参数 */
interface RoleCreateParams {
  name: string;
  description: string;
  role: string;
  goal: string;
  backstory: string;
  capabilities: string[];
  icon?: string;
  templateId?: string;
  systemPromptTemplate?: string;
  inputTemplate?: string;
  outputTemplate?: string;
  recommendedModelTier?: string;
}

/* 角色路由处理 */
export const groupChatRoleRoutes = {
  /* 创建角色 */
  [NodeIPCServerUrl.OpenClawGroupChatRoleCreate]: async ({
    requestBody,
  }: LogicFuncProps<RoleCreateParams, unknown>) => {
    const data = requestBody.body;
    /* 校验角色名称必填 */
    if (!data.name || !data.name.trim()) {
      return {
        success: false,
        data: null,
        error: { code: 'ROLE_NAME_REQUIRED', message: '角色名称不能为空' },
      };
    }
    /* 校验角色名称长度 */
    if (data.name.length > MAX_ROLE_NAME_LENGTH) {
      return {
        success: false,
        data: null,
        error: { code: 'ROLE_NAME_TOO_LONG', message: '角色名称过长' },
      };
    }
    /* 校验Role/Goal/Backstory必填 */
    if (!data.role || !data.goal || !data.backstory) {
      return {
        success: false,
        data: null,
        error: { code: 'ROLE_FIELD_REQUIRED', message: '角色必填字段缺失' },
      };
    }
    /* 校验角色数量上限 */
    const currentRoles = await RoleModel.queryRoles();
    if (currentRoles.total >= MAX_ROLE_COUNT) {
      return {
        success: false,
        data: null,
        error: { code: 'ROLE_LIMIT_EXCEEDED', message: '角色数量超限' },
      };
    }
    /* 生成角色唯一ID */
    const roleId = `role_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const now = Date.now();
    /* 创建角色 */
    await RoleModel.createRole({
      roleId,
      name: data.name.trim(),
      description: data.description,
      role: data.role,
      goal: data.goal,
      backstory: data.backstory,
      capabilities: JSON.stringify(data.capabilities),
      icon: data.icon ?? null,
      systemPromptTemplate: data.systemPromptTemplate ?? null,
      inputTemplate: data.inputTemplate ?? null,
      outputTemplate: data.outputTemplate ?? null,
      recommendedModelTier: data.recommendedModelTier ?? null,
      isBuiltin: false,
      isTemplate: false,
      createTime: now,
      updateTime: now,
    });
    /* 查询并返回新角色 */
    const newRole = await RoleModel.queryRoleById(roleId);
    return {
      success: true,
      data: newRole ? sqlToRole(newRole) : null,
      error: null,
    };
  },

  /* 批量创建角色（仓库导入专用，一次查询总数+批量写入） */
  [NodeIPCServerUrl.OpenClawGroupChatRoleBatchCreate]: async ({
    requestBody,
  }: LogicFuncProps<
    {
      /* 角色列表 */
      roles: RoleCreateParams[];
    },
    unknown
  >) => {
    const { roles } = requestBody.body;
    if (!Array.isArray(roles) || roles.length === 0) {
      return {
        success: false,
        data: null,
        error: { code: 'ROLES_REQUIRED', message: '角色列表不能为空' },
      };
    }

    /* 批量上限校验 */
    const MAX_BATCH_SIZE = 50;
    if (roles.length > MAX_BATCH_SIZE) {
      return {
        success: false,
        data: null,
        error: {
          code: 'BATCH_SIZE_EXCEEDED',
          message: `单次批量导入不超过${MAX_BATCH_SIZE}个`,
        },
      };
    }

    /* 一次性查询当前角色总数 */
    const currentRoles = await RoleModel.queryRoles();
    const remaining = MAX_ROLE_COUNT - currentRoles.total;
    if (remaining <= 0) {
      return {
        success: false,
        data: null,
        error: {
          code: 'ROLE_LIMIT_EXCEEDED',
          message: '角色数量已满，无法导入',
        },
      };
    }

    /* 截取可创建数量 */
    const toCreate = roles.slice(0, remaining);
    const skippedCount = roles.length - toCreate.length;
    const created: ReturnType<typeof sqlToRole>[] = [];
    const failed: Array<{ name: string; reason: string }> = [];

    /* 逐个创建（保留单条校验逻辑，try-catch隔离单条异常） */
    for (const data of toCreate) {
      if (!data.name || !data.name.trim()) {
        failed.push({ name: data.name || '', reason: '角色名称不能为空' });
        continue;
      }
      /* trim后再校验长度 */
      const trimmedName = data.name.trim();
      if (trimmedName.length > MAX_ROLE_NAME_LENGTH) {
        failed.push({ name: trimmedName, reason: '角色名称过长' });
        continue;
      }
      if (!data.role || !data.goal || !data.backstory) {
        failed.push({ name: trimmedName, reason: '角色必填字段缺失' });
        continue;
      }
      /* capabilities类型校验 */
      if (
        data.capabilities &&
        (!Array.isArray(data.capabilities) ||
          data.capabilities.some((c: unknown) => typeof c !== 'string'))
      ) {
        failed.push({
          name: trimmedName,
          reason: 'capabilities必须为字符串数组',
        });
        continue;
      }
      try {
        const roleId = `role_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const now = Date.now();
        await RoleModel.createRole({
          roleId,
          name: trimmedName,
          description: data.description?.trim() ?? null,
          role: data.role,
          goal: data.goal,
          backstory: data.backstory,
          capabilities: JSON.stringify(data.capabilities),
          icon: data.icon ?? null,
          systemPromptTemplate: data.systemPromptTemplate ?? null,
          inputTemplate: data.inputTemplate ?? null,
          outputTemplate: data.outputTemplate ?? null,
          recommendedModelTier: data.recommendedModelTier ?? null,
          isBuiltin: false,
          isTemplate: false,
          createTime: now,
          updateTime: now,
        });
        const newRole = await RoleModel.queryRoleById(roleId);
        if (newRole) {
          created.push(sqlToRole(newRole));
        } else {
          /* 创建成功但查询失败，记录为失败 */
          failed.push({ name: trimmedName, reason: '角色创建后查询失败' });
        }
      } catch (err) {
        /* 单条创建异常隔离，不影响后续 */
        failed.push({
          name: trimmedName,
          reason: `创建失败: ${(err as Error).message}`,
        });
      }
    }

    return {
      success: true,
      data: {
        created,
        failed,
        skippedCount,
        skipReason:
          skippedCount > 0 ? `角色数量超限，已跳过${skippedCount}个` : null,
      },
      error: null,
    };
  },

  /* 查询角色列表 */
  [NodeIPCServerUrl.OpenClawGroupChatRoleList]: async (
    _props: LogicFuncProps<unknown, unknown>,
  ) => {
    const result = await RoleModel.queryRoles();
    const roles = result.list.map(sqlToRole);
    return { success: true, data: roles, error: null };
  },

  /* 更新角色 */
  [NodeIPCServerUrl.OpenClawGroupChatRoleUpdate]: async ({
    requestBody,
  }: LogicFuncProps<
    {
      id: string;
      updates: Record<string, unknown>;
    },
    unknown
  >) => {
    const data = requestBody.body;
    /* 校验角色ID必填 */
    if (!data.id) {
      return {
        success: false,
        data: null,
        error: { code: 'VALIDATION_FAILED', message: '参数校验失败' },
      };
    }
    /* 校验角色是否存在 */
    const existing = await RoleModel.queryRoleById(data.id);
    if (!existing) {
      return {
        success: false,
        data: null,
        error: { code: 'ROLE_NOT_FOUND', message: '角色不存在' },
      };
    }
    /* 校验更新名称长度 */
    if (
      data.updates.name &&
      typeof data.updates.name === 'string' &&
      data.updates.name.length > MAX_ROLE_NAME_LENGTH
    ) {
      return {
        success: false,
        data: null,
        error: { code: 'ROLE_NAME_TOO_LONG', message: '角色名称过长' },
      };
    }
    /* 构建更新数据 */
    const updateData: Record<string, unknown> = {
      ...data.updates,
      updateTime: Date.now(),
    };
    if (updateData.capabilities && Array.isArray(updateData.capabilities)) {
      updateData.capabilities = JSON.stringify(updateData.capabilities);
    }
    /* 更新角色 */
    const result = await RoleModel.updateRole(
      data.id,
      updateData as Partial<Omit<GroupRoleSql, 'id' | 'roleId'>>,
    );
    /* 角色更新后重新注入SOUL.md到绑定的Agent（参照AC-F03-006） */
    if (result) {
      try {
        /* 查询该角色绑定的Agent列表 */
        const bindings = await RoleModel.queryBindingsByRoleId(data.id);
        /* 获取更新后的角色完整信息 */
        const updatedRole = await RoleModel.queryRoleById(data.id);
        if (updatedRole && bindings.list.length > 0) {
          for (const binding of bindings.list) {
            try {
              const soulContent = buildSoulMdForBinding(updatedRole, binding.agentId);
              await injectToAgent(binding.agentId, soulContent, 'role_update');
            } catch {
              /* 单个Agent的SOUL.md重写失败不影响其他Agent */
            }
          }
        }
      } catch {
        /* SOUL.md重写失败不影响角色更新流程 */
      }
    }
    return { success: result, data: result, error: null };
  },

  /* 删除角色 */
  [NodeIPCServerUrl.OpenClawGroupChatRoleDelete]: async ({
    requestBody,
  }: LogicFuncProps<{ id: string }, unknown>) => {
    const data = requestBody.body;
    /* 校验角色ID必填 */
    if (!data.id) {
      return {
        success: false,
        data: null,
        error: { code: 'VALIDATION_FAILED', message: '参数校验失败' },
      };
    }
    /* 校验角色是否存在 */
    const existing = await RoleModel.queryRoleById(data.id);
    if (!existing) {
      return {
        success: false,
        data: null,
        error: { code: 'ROLE_NOT_FOUND', message: '角色不存在' },
      };
    }
    /* 校验角色是否有关联绑定 */
    const bindingCount = await RoleModel.countBindingsByRoleId(data.id);
    if (bindingCount > 0) {
      return {
        success: false,
        data: null,
        error: { code: 'ROLE_HAS_BINDINGS', message: '角色存在关联绑定' },
      };
    }
    /* 删除角色 */
    const result = await RoleModel.deleteRole(data.id);
    return { success: result, data: result, error: null };
  },

  /* 查询角色模板列表（参照ChatDev的roster.py + CrewAI的Agent定义）
   * 优先从数据库加载用户自定义模板，内置模板作为兜底
   */
  [NodeIPCServerUrl.OpenClawGroupChatRoleTemplateList]: async (
    _props: LogicFuncProps<unknown, unknown>,
  ) => {
    /* 确保内置模板已写入数据库 */
    const builtinCreateData = BUILTIN_ROLE_TEMPLATES.map((tpl) => ({
      roleId: tpl.id,
      name: tpl.roleDefinition.name,
      description: tpl.roleDefinition.description,
      role: tpl.roleDefinition.role,
      goal: tpl.roleDefinition.goal,
      backstory: tpl.roleDefinition.backstory,
      capabilities: JSON.stringify(tpl.roleDefinition.capabilities),
      icon: tpl.roleDefinition.icon,
      systemPromptTemplate: tpl.roleDefinition.systemPromptTemplate,
      inputTemplate: tpl.roleDefinition.inputTemplate,
      outputTemplate: tpl.roleDefinition.outputTemplate,
      recommendedModelTier: tpl.roleDefinition.recommendedModelTier,
      isBuiltin: true,
      isTemplate: true,
    }));
    await RoleModel.ensureBuiltinTemplates(builtinCreateData);
    /* 从数据库查询所有模板（含内置+用户自定义） */
    const dbTemplates = await RoleModel.queryTemplates();
    const templates = dbTemplates.list.map((t) => ({
      id: t.roleId,
      name: t.name,
      description: t.description ?? '',
      category: '通用',
      compatibleRoleIds: [],
      roleDefinition: {
        name: t.name,
        description: t.description ?? '',
        role: t.role,
        goal: t.goal,
        backstory: t.backstory,
        capabilities: t.capabilities ? JSON.parse(t.capabilities) : [],
        icon: t.icon ?? '🤖',
        systemPromptTemplate: t.systemPromptTemplate,
        inputTemplate: t.inputTemplate,
        outputTemplate: t.outputTemplate,
        recommendedModelTier: t.recommendedModelTier ?? 'standard',
      },
    }));
    return { success: true, data: templates, error: null };
  },
};
