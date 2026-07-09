import { NodeIPCServerUrl } from '../../../consts/router';
import type { LogicFuncProps } from '../../index';
import { CompanyModel, DEFAULT_POLICY } from '../../../store/groupChat/companyModel';
import type { CompanySql, CompanyPolicySql } from '../../../store/groupChat/companyModel';
import { RoomModel } from '../../../store/groupChat/roomModel';
import { RoleModel } from '../../../store/groupChat/roleModel';
import { BUILTIN_ROLE_TEMPLATES } from './roleTemplates';
import { writeSoulMdToAgent } from './gatewayRpc';

/* 公司名称最大长度 */
const MAX_COMPANY_NAME_LENGTH = 50;

/* 公司数量上限 */
const MAX_COMPANY_COUNT = 10;

/* 将SQL行转换为前端Company格式 */
function sqlToCompany(row: CompanySql, policy?: CompanyPolicySql | null) {
  return {
    id: row.companyId,
    name: row.name,
    description: row.description ?? '',
    status: row.status,
    icon: row.icon,
    templateId: row.templateId,
    policy: {
      maxConcurrentAgents: policy?.maxConcurrentAgents ?? DEFAULT_POLICY.maxConcurrentAgents,
      taskTimeoutMs: policy?.taskTimeoutMs ?? DEFAULT_POLICY.taskTimeoutMs,
      allowAutonomousDecision: policy?.allowAutonomousDecision === 1,
      messageReviewPolicy: policy?.messageReviewPolicy ?? DEFAULT_POLICY.messageReviewPolicy,
      knowledgeScope: policy?.knowledgeScope ?? DEFAULT_POLICY.knowledgeScope,
      collaborationMode: policy?.collaborationMode ?? DEFAULT_POLICY.collaborationMode,
      maxTaskDecompositionDepth: policy?.maxTaskDecompositionDepth ?? DEFAULT_POLICY.maxTaskDecompositionDepth,
      systemPrompt: policy?.systemPrompt ?? DEFAULT_POLICY.systemPrompt,
    },
    roomIds: row.roomIds ? JSON.parse(row.roomIds) : [],
    createdAt: row.createTime,
    updatedAt: row.updateTime,
    createdBy: row.createdBy ?? 'user',
  };
}

/* 公司路由处理 */
export const groupChatCompanyRoutes = {
  /* 创建公司 */
  [NodeIPCServerUrl.OpenClawGroupChatCompanyCreate]: async ({ requestBody }: LogicFuncProps<{
    name: string;
    /* 公司描述（对齐前端CreateCompanyParams.description必填） */
    description: string;
    templateId?: string | null;
    /* 自定义策略（对齐前端CreateCompanyParams.policy: Partial<CompanyPolicy>必填） */
    policy: {
      /* 最大并发Agent数 */
      maxConcurrentAgents?: number;
      /* 任务超时时间(ms) */
      taskTimeoutMs?: number;
      /* 是否允许自主决策 */
      allowAutonomousDecision?: boolean;
      /* 消息审核策略 */
      messageReviewPolicy?: string;
      /* 知识范围 */
      knowledgeScope?: string;
      /* 协作模式 */
      collaborationMode?: string;
      /* 最大任务分解深度 */
      maxTaskDecompositionDepth?: number;
      /* 系统提示词 */
      systemPrompt?: string;
    };
    icon?: string | null;
  }, unknown>) => {
    const data = requestBody.body;
    /* 校验公司名称必填 */
    if (!data.name || !data.name.trim()) {
      return { success: false, data: null, error: { code: 'COMPANY_NAME_REQUIRED', message: '公司名称不能为空' } };
    }
    /* 校验公司名称长度 */
    if (data.name.length > MAX_COMPANY_NAME_LENGTH) {
      return { success: false, data: null, error: { code: 'COMPANY_NAME_TOO_LONG', message: '公司名称过长' } };
    }
    /* 校验公司数量上限 */
    const currentCompanies = await CompanyModel.queryCompanies(null, null, 1, 1000);
    const activeCount = currentCompanies.list.filter((c) => c.status !== 'deleted').length;
    if (activeCount >= MAX_COMPANY_COUNT) {
      return { success: false, data: null, error: { code: 'COMPANY_LIMIT_EXCEEDED', message: '公司数量超限' } };
    }
    /* 生成公司唯一ID */
    const companyId = `company_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const now = Date.now();
    /* 创建公司主记录 */
    await CompanyModel.createCompany({
      companyId,
      name: data.name.trim(),
      description: data.description,
      status: 'active',
      icon: data.icon ?? null,
      templateId: data.templateId ?? null,
      roomIds: null,
      createdBy: 'user',
      createTime: now,
      updateTime: now,
    });
    /* 查询新创建的公司获取主表ID */
    const newCompany = await CompanyModel.queryCompanyById(companyId);
    if (!newCompany) {
      return { success: false, data: null, error: { code: 'CREATE_FAILED', message: '创建失败' } };
    }
    /* 创建策略子记录 */
    /* policy已为必填参数，直接使用 */
    const policy = data.policy;
    await CompanyModel.createPolicy({
      main_id: newCompany.id,
      maxConcurrentAgents: policy.maxConcurrentAgents ?? DEFAULT_POLICY.maxConcurrentAgents,
      taskTimeoutMs: policy.taskTimeoutMs ?? DEFAULT_POLICY.taskTimeoutMs,
      allowAutonomousDecision: policy.allowAutonomousDecision !== undefined
        ? (policy.allowAutonomousDecision ? 1 : 0) : DEFAULT_POLICY.allowAutonomousDecision,
      messageReviewPolicy: policy.messageReviewPolicy ?? DEFAULT_POLICY.messageReviewPolicy,
      knowledgeScope: policy.knowledgeScope ?? DEFAULT_POLICY.knowledgeScope,
      collaborationMode: policy.collaborationMode ?? DEFAULT_POLICY.collaborationMode,
      maxTaskDecompositionDepth: policy.maxTaskDecompositionDepth ?? DEFAULT_POLICY.maxTaskDecompositionDepth,
      systemPrompt: policy.systemPrompt ?? DEFAULT_POLICY.systemPrompt,
      createTime: now,
      updateTime: now,
    });
    /* 自动创建关联房间（公司与房间1:1关系） */
    const roomId = `room_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await RoomModel.createRoom({
      roomId,
      name: data.name.trim(),
      description: data.description ?? '',
      status: 'active',
      companyId,
      config: null,
      createdBy: 'user',
      createdAt: now,
      updatedAt: now,
      lastActiveAt: now,
    });
    /* 回写roomIds到公司主记录 */
    await CompanyModel.updateCompany(companyId, {
      roomIds: JSON.stringify([roomId]),
      updateTime: now,
    });
    /* 如果选择了模板，根据模板的defaultRoleIds自动创建角色 */
    const templateId = data.templateId ?? null;
    if (templateId) {
      const allTemplates = [
        { id: 'template_software_dev', defaultRoleIds: ['template_product_manager', 'template_architect', 'template_developer', 'template_tester'] },
        { id: 'template_research', defaultRoleIds: ['template_product_manager', 'template_developer', 'template_tester'] },
        { id: 'template_creative', defaultRoleIds: ['template_product_manager', 'template_designer', 'template_developer'] },
      ];
      const selectedTemplate = allTemplates.find((t) => t.id === templateId);
      if (selectedTemplate && selectedTemplate.defaultRoleIds.length > 0) {
        for (const roleTemplateId of selectedTemplate.defaultRoleIds) {
          const roleTemplate = BUILTIN_ROLE_TEMPLATES.find((t) => t.id === roleTemplateId);
          if (roleTemplate) {
            const roleDef = roleTemplate.roleDefinition;
            const newRoleId = `role_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
            await RoleModel.createRole({
              roleId: newRoleId,
              name: roleDef.name,
              description: roleDef.description,
              role: roleDef.role,
              goal: roleDef.goal,
              backstory: roleDef.backstory,
              capabilities: JSON.stringify(roleDef.capabilities),
              icon: roleDef.icon,
              systemPromptTemplate: roleDef.systemPromptTemplate,
              inputTemplate: roleDef.inputTemplate,
              outputTemplate: roleDef.outputTemplate,
              recommendedModelTier: roleDef.recommendedModelTier,
              isBuiltin: false,
              isTemplate: true,
              createTime: now,
              updateTime: now,
            });
          }
        }
      }
    }
    /* 查询并返回新公司 */
    const savedCompany = await CompanyModel.queryCompanyById(companyId);
    const savedPolicy = savedCompany ? await CompanyModel.queryPolicyByMainId(savedCompany.id) : null;
    const companyResult = sqlToCompany(savedCompany!, savedPolicy);
    return { success: true, data: { ...companyResult, _autoCreatedRoomId: roomId }, error: null };
  },

  /* 查询公司列表 */
  [NodeIPCServerUrl.OpenClawGroupChatCompanyList]: async ({ requestBody }: LogicFuncProps<{
    page?: string | number;
    pageSize?: string | number;
    status?: string | null;
    keyword?: string | null;
  }, unknown>) => {
    const data = requestBody.body;
    const page = Number(data.page ?? 1);
    const pageSize = Number(data.pageSize ?? 20);
    const result = await CompanyModel.queryCompanies(
      data.keyword ?? null,
      data.status ?? null,
      page,
      pageSize,
    );
    /* 查询每家公司的策略 */
    const companies = [];
    for (const row of result.list) {
      if (row.status === 'deleted') continue;
      const policy = await CompanyModel.queryPolicyByMainId(row.id);
      companies.push(sqlToCompany(row, policy));
    }
    return { success: true, data: { companies, total: result.total }, error: null };
  },

  /* 查询公司详情 */
  [NodeIPCServerUrl.OpenClawGroupChatCompanyDetail]: async ({ requestBody }: LogicFuncProps<{
    companyId: string;
  }, unknown>) => {
    const data = requestBody.body;
    /* 校验companyId必填 */
    if (!data.companyId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const company = await CompanyModel.queryCompanyById(data.companyId);
    if (!company) {
      return { success: false, data: null, error: { code: 'COMPANY_NOT_FOUND', message: '公司不存在' } };
    }
    const policy = await CompanyModel.queryPolicyByMainId(company.id);
    return { success: true, data: sqlToCompany(company, policy), error: null };
  },

  /* 更新公司配置 */
  [NodeIPCServerUrl.OpenClawGroupChatCompanyUpdate]: async ({ requestBody }: LogicFuncProps<{
    companyId: string;
    updates: Record<string, unknown>;
  }, unknown>) => {
    const data = requestBody.body;
    /* 校验companyId必填 */
    if (!data.companyId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    /* 校验公司是否存在 */
    const company = await CompanyModel.queryCompanyById(data.companyId);
    if (!company) {
      return { success: false, data: null, error: { code: 'COMPANY_NOT_FOUND', message: '公司不存在' } };
    }
    /* 校验名称长度 */
    if (data.updates.name && String(data.updates.name).length > MAX_COMPANY_NAME_LENGTH) {
      return { success: false, data: null, error: { code: 'COMPANY_NAME_TOO_LONG', message: '公司名称过长' } };
    }
    const now = Date.now();
    /* 更新公司主表 */
    const mainUpdates: Record<string, unknown> = { updateTime: now };
    if (data.updates.name !== undefined) mainUpdates.name = data.updates.name;
    if (data.updates.description !== undefined) mainUpdates.description = data.updates.description;
    if (data.updates.status !== undefined) mainUpdates.status = data.updates.status;
    if (data.updates.icon !== undefined) mainUpdates.icon = data.updates.icon;
    await CompanyModel.updateCompany(data.companyId, mainUpdates);
    /* 更新策略子表 */
    if (data.updates.policy && typeof data.updates.policy === 'object') {
      const policyUpdates: Record<string, unknown> = { updateTime: now };
      const policy = data.updates.policy as Record<string, unknown>;
      if (policy.maxConcurrentAgents !== undefined) policyUpdates.maxConcurrentAgents = policy.maxConcurrentAgents;
      if (policy.taskTimeoutMs !== undefined) policyUpdates.taskTimeoutMs = policy.taskTimeoutMs;
      if (policy.allowAutonomousDecision !== undefined) policyUpdates.allowAutonomousDecision = policy.allowAutonomousDecision ? 1 : 0;
      if (policy.messageReviewPolicy !== undefined) policyUpdates.messageReviewPolicy = policy.messageReviewPolicy;
      if (policy.knowledgeScope !== undefined) policyUpdates.knowledgeScope = policy.knowledgeScope;
      if (policy.collaborationMode !== undefined) policyUpdates.collaborationMode = policy.collaborationMode;
      if (policy.maxTaskDecompositionDepth !== undefined) policyUpdates.maxTaskDecompositionDepth = policy.maxTaskDecompositionDepth;
      if (policy.systemPrompt !== undefined) policyUpdates.systemPrompt = policy.systemPrompt;
      await CompanyModel.updatePolicy(company.id, policyUpdates);
    }
    return { success: true, data: true, error: null };
  },

  /* 删除公司 */
  [NodeIPCServerUrl.OpenClawGroupChatCompanyDelete]: async ({ requestBody }: LogicFuncProps<{
    companyId: string;
  }, unknown>) => {
    const data = requestBody.body;
    /* 校验companyId必填 */
    if (!data.companyId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    /* 校验公司是否存在 */
    const company = await CompanyModel.queryCompanyById(data.companyId);
    if (!company) {
      return { success: false, data: null, error: { code: 'COMPANY_NOT_FOUND', message: '公司不存在' } };
    }
    /* 级联删除关联房间 */
    const roomIds = company.roomIds ? JSON.parse(company.roomIds) as string[] : [];
    for (const roomId of roomIds) {
      await RoomModel.deleteRoom(roomId);
    }
    /* 软删除公司 */
    await CompanyModel.deleteCompany(data.companyId);
    return { success: true, data: true, error: null };
  },

  /* 查询公司模板列表 */
  [NodeIPCServerUrl.OpenClawGroupChatCompanyTemplateList]: async (_props: LogicFuncProps<unknown, unknown>) => {
    /* 返回内置模板 */
    const templates = [
      {
        id: 'template_software_dev',
        name: '软件开发团队',
        description: '参照ChatDev的CEO/CPO/CTO/Programmer/Tester角色分配',
        icon: '💻',
        defaultPolicy: { ...DEFAULT_POLICY, collaborationMode: 'waterfall', maxConcurrentAgents: 5, messageReviewPolicy: 'post_review' },
        defaultRoleIds: ['template_product_manager', 'template_architect', 'template_developer', 'template_tester'],
        tags: ['软件开发', 'ChatDev'],
        isBuiltin: true,
      },
      {
        id: 'template_research',
        name: '研究分析团队',
        description: '适合市场调研、数据分析等研究型任务',
        icon: '🔬',
        defaultPolicy: { ...DEFAULT_POLICY, collaborationMode: 'sprint', maxConcurrentAgents: 3, knowledgeScope: 'company' },
        defaultRoleIds: ['template_product_manager', 'template_developer', 'template_tester'],
        tags: ['研究', '分析'],
        isBuiltin: true,
      },
      {
        id: 'template_creative',
        name: '创意设计团队',
        description: '适合内容创作、设计等创意型任务',
        icon: '🎨',
        defaultPolicy: { ...DEFAULT_POLICY, collaborationMode: 'hybrid', allowAutonomousDecision: true, maxConcurrentAgents: 4 },
        defaultRoleIds: ['template_product_manager', 'template_designer', 'template_developer'],
        tags: ['创意', '设计'],
        isBuiltin: true,
      },
    ];
    return { success: true, data: templates, error: null };
  },

  /* 公司环境初始化（参照CrewAI _validate_inputs + ChatDev set_roster） */
  [NodeIPCServerUrl.OpenClawGroupChatCompanyInitEnvironment]: async ({ requestBody }: LogicFuncProps<{
    companyId: string;
    roomId: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.companyId || !data.roomId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    /* 校验公司是否存在 */
    const company = await CompanyModel.queryCompanyById(data.companyId);
    if (!company) {
      return { success: false, data: null, error: { code: 'COMPANY_NOT_FOUND', message: '公司不存在' } };
    }
    const policy = await CompanyModel.queryPolicyByMainId(company.id);
    /* 配置兼容性验证（参照CrewAI _validate_inputs） */
    const validationErrors: string[] = [];
    const maxAgents = policy?.maxConcurrentAgents ?? DEFAULT_POLICY.maxConcurrentAgents;
    /* 查询房间已绑定的Agent数量 */
    const bindings = await RoleModel.queryBindingsByRoomId(data.roomId);
    if (bindings.list.length > maxAgents) {
      validationErrors.push(`绑定Agent数量(${bindings.list.length})超过公司策略上限(${maxAgents})`);
    }
    /* 验证协作模式与角色配置兼容性 */
    const collabMode = policy?.collaborationMode ?? DEFAULT_POLICY.collaborationMode;
    if (collabMode === 'waterfall' && bindings.list.length < 2) {
      validationErrors.push('瀑布流模式至少需要2个Agent');
    }
    /* 为每个绑定的Agent创建SessionKey并写入SOUL.md（参照agents-uni/chat） */
    const initializedAgents: Array<{ agentId: string; sessionKey: string; soulMdWritten: boolean }> = [];
    for (const binding of bindings.list) {
      const sessionKey = `agent:${binding.agentId}:groupchat:${data.roomId}`;
      /* 构建SOUL.md内容 */
      const role = await RoleModel.queryRoleById(binding.roleId);
      const soulMdContent = [
        `# ${role?.name ?? 'Agent'}`,
        ``,
        `## 身份`,
        `${role?.role ?? '你是一个AI助手'}`,
        ``,
        `## 目标`,
        `${role?.goal ?? '协助用户完成任务'}`,
        ``,
        `## 背景`,
        `${role?.backstory ?? ''}`,
        ``,
        `## 公司信息`,
        `- 公司: ${company.name}`,
        `- 协作模式: ${collabMode}`,
        `- 知识范围: ${policy?.knowledgeScope ?? DEFAULT_POLICY.knowledgeScope}`,
        ``,
        `## 协作规则`,
        `- 最大并发Agent数: ${maxAgents}`,
        `- 消息审查策略: ${policy?.messageReviewPolicy ?? DEFAULT_POLICY.messageReviewPolicy}`,
        `- 允许自主决策: ${policy?.allowAutonomousDecision === 1 ? '是' : '否'}`,
      ].join('\n');
      /* 写入SOUL.md到Agent workspace */
      let soulMdWritten = false;
      try {
        await writeSoulMdToAgent(binding.agentId, soulMdContent);
        soulMdWritten = true;
      } catch {
        /* 写入SOUL.md失败，不阻塞流程 */
      }
      initializedAgents.push({ agentId: binding.agentId, sessionKey, soulMdWritten });
    }
    return {
      success: true,
      data: {
        companyId: data.companyId,
        roomId: data.roomId,
        validationErrors,
        isValid: validationErrors.length === 0,
        initializedAgents,
      },
      error: null,
    };
  },
};
