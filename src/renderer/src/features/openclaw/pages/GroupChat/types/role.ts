/**
 * 角色配置与绑定类型定义
 * 包含角色实体、能力标签、模型层级、绑定关系、模板、请求参数、响应类型等
 * 参照 CrewAI Agent=Role+Goal+Backstory 三段式定义
 */

/* 角色能力标签枚举 */
export enum RoleCapability {
  /* 任务拆解 */
  TaskDecomposition = 'task_decomposition',
  /* 代码生成 */
  CodeGeneration = 'code_generation',
  /* 内容创作 */
  ContentCreation = 'content_creation',
  /* 数据分析 */
  DataAnalysis = 'data_analysis',
  /* 质量审查 */
  QualityReview = 'quality_review',
  /* 协调管理 */
  Coordination = 'coordination',
  /* 知识检索 */
  KnowledgeRetrieval = 'knowledge_retrieval',
}

/* 能力标签配置 */
export const CAPABILITY_CONFIG: Record<RoleCapability, { label: string; icon: string; color: string }> = {
  [RoleCapability.TaskDecomposition]: { label: '任务拆解', icon: '🔧', color: '#6366F1' },
  [RoleCapability.CodeGeneration]: { label: '代码生成', icon: '💻', color: '#10B981' },
  [RoleCapability.ContentCreation]: { label: '内容创作', icon: '✍️', color: '#F59E0B' },
  [RoleCapability.DataAnalysis]: { label: '数据分析', icon: '📊', color: '#3B82F6' },
  [RoleCapability.QualityReview]: { label: '质量审查', icon: '🔍', color: '#8B5CF6' },
  [RoleCapability.Coordination]: { label: '协调管理', icon: '🤝', color: '#EC4899' },
  [RoleCapability.KnowledgeRetrieval]: { label: '知识检索', icon: '📚', color: '#14B8A6' },
};

/* 推荐模型层级 */
export enum ModelTier {
  /* 轻量级 */
  Lite = 'lite',
  /* 标准级 */
  Standard = 'standard',
  /* 高级 */
  Advanced = 'advanced',
}

/* 模型层级配置 */
export const MODEL_TIER_CONFIG: Record<ModelTier, { label: string; icon: string; color: string }> = {
  [ModelTier.Lite]: { label: '轻量级', icon: '⚡', color: '#10B981' },
  [ModelTier.Standard]: { label: '标准级', icon: '🎯', color: '#3B82F6' },
  [ModelTier.Advanced]: { label: '高级', icon: '🚀', color: '#8B5CF6' },
};

/* 角色定义实体 */
export interface RoleDefinition {
  /* 角色唯一ID */
  id: string;
  /* 角色名称 */
  name: string;
  /* 角色描述 */
  description: string;
  /* 角色标签 Role（CrewAI 三段式之一） */
  role: string;
  /* 角色目标 Goal（CrewAI 三段式之二） */
  goal: string;
  /* 角色背景 Backstory（CrewAI 三段式之三） */
  backstory: string;
  /* 能力标签列表 */
  capabilities: RoleCapability[];
  /* 图标emoji */
  icon: string | null;
  /* 系统提示词模板（支持变量插值 {{role}}, {{goal}}, {{backstory}}） */
  systemPromptTemplate: string | null;
  /* 输入模板（定义输入格式） */
  inputTemplate: string | null;
  /* 输出模板（定义输出格式） */
  outputTemplate: string | null;
  /* 推荐模型层级 */
  recommendedModelTier: ModelTier | null;
  /* 是否内置角色 */
  isBuiltin: boolean;
  /* 是否模板角色 */
  isTemplate: boolean;
  /* 创建时间 */
  createdAt: number;
  /* 更新时间 */
  updatedAt: number;
}

/* 角色模板 */
export interface RoleTemplate {
  /* 模板ID */
  id: string;
  /* 模板名称 */
  name: string;
  /* 模板描述 */
  description: string;
  /* 模板角色定义 */
  roleDefinition: Omit<RoleDefinition, 'id' | 'createdAt' | 'updatedAt' | 'isBuiltin' | 'isTemplate'>;
  /* 分类 */
  category: string;
  /* 兼容角色ID列表 */
  compatibleRoleIds: string[];
}

/* Agent绑定信息（房间级绑定） */
export interface AgentBinding {
  /* 绑定唯一ID */
  id: string;
  /* 房间ID（绑定层级：房间级） */
  roomId: string;
  /* Agent ID */
  agentId: string;
  /* Agent 名称 */
  agentName: string;
  /* 角色ID */
  roleId: string;
  /* 绑定时间 */
  boundAt: number;
  /* 是否为协调者 */
  isCoordinator: boolean;
  /* 自定义系统提示词 */
  customSystemPrompt: string | null;
}

/* Agent简要信息（对齐 OpenClaw AgentSummary 实际结构） */
export interface AgentSummary {
  /* Agent唯一标识 */
  id: string;
  /* Agent显示名称 */
  name: string;
  /* 身份信息 */
  identity?: {
    /* 身份名称 */
    name: string;
    /* 身份主题 */
    theme: string;
    /* 身份emoji */
    emoji: string;
    /* 头像路径 */
    avatar: string;
    /* 头像URL */
    avatarUrl: string;
  };
  /* 工作空间路径 */
  workspace?: string;
  /* 模型配置 */
  model?: {
    /* 主模型ID */
    primary: string;
    /* 回退模型列表 */
    fallbacks: string[];
  };
}

/* 创建角色请求参数 */
export interface CreateRoleParams {
  /* 角色名称（必填，1-20字符） */
  name: string;
  /* 角色描述 */
  description: string;
  /* 角色标签 Role（必填，1-500字符） */
  role: string;
  /* 角色目标 Goal（必填，1-300字符） */
  goal: string;
  /* 角色背景 Backstory（必填，1-1000字符） */
  backstory: string;
  /* 能力标签列表 */
  capabilities: RoleCapability[];
  /* 图标 */
  icon: string | null;
  /* 基于模板ID */
  templateId: string | null;
  /* 系统提示词模板 */
  systemPromptTemplate: string | null;
  /* 输入模板 */
  inputTemplate: string | null;
  /* 输出模板 */
  outputTemplate: string | null;
  /* 推荐模型层级 */
  recommendedModelTier: ModelTier | null;
}

/* 批量创建角色请求参数 */
export interface BatchCreateRoleParams {
  /* 角色列表 */
  roles: CreateRoleParams[];
}

/* 批量创建失败项 */
export interface BatchCreateFailedItem {
  /* 角色名称 */
  name: string;
  /* 失败原因 */
  reason: string;
}

/* 批量创建角色响应数据 */
export interface BatchCreateRoleData {
  /* 成功创建的角色列表 */
  created: RoleDefinition[];
  /* 失败项列表 */
  failed: BatchCreateFailedItem[];
  /* 因数量超限跳过的数量 */
  skippedCount: number;
  /* 跳过原因 */
  skipReason: string | null;
}

/* 更新角色请求参数 */
export interface UpdateRoleParams {
  /* 角色ID */
  id: string;
  /* 更新字段 */
  updates: Partial<Pick<RoleDefinition, 'name' | 'description' | 'role' | 'goal' | 'backstory' | 'capabilities' | 'icon' | 'systemPromptTemplate' | 'inputTemplate' | 'outputTemplate' | 'recommendedModelTier'>>;
}

/* 删除角色请求参数 */
export interface DeleteRoleParams {
  /* 角色ID */
  id: string;
}

/* 绑定Agent请求参数 */
export interface BindAgentParams {
  /* 房间ID */
  roomId: string;
  /* Agent ID */
  agentId: string;
  /* Agent 名称 */
  agentName?: string;
  /* 角色ID */
  roleId: string;
  /* 是否为协调者 */
  isCoordinator: boolean;
  /* 自定义系统提示词 */
  customSystemPrompt: string | null;
}

/* 解绑Agent请求参数 */
export interface UnbindAgentParams {
  /* 绑定ID */
  bindingId: string;
  /* 房间ID */
  roomId: string;
}

/* 房间绑定列表查询参数 */
export interface BindingListParams {
  /* 房间ID */
  roomId: string;
}

/* 更新绑定配置请求参数 */
export interface UpdateBindingParams {
  /* 绑定ID */
  bindingId: string;
  /* 更新字段 */
  updates: Partial<Pick<AgentBinding, 'roleId' | 'isCoordinator' | 'customSystemPrompt'>>;
}

/* 角色API响应泛型 */
export interface RoleApiResponse<T> {
  /* 是否成功 */
  success: boolean;
  /* 响应数据 */
  data: T | null;
  /* 错误信息（统一对象格式） */
  error: { code: string; message: string } | null;
}

/* 角色错误码 */
export enum RoleErrorCode {
  /* 角色名称必填 */
  RoleNameRequired = 'ROLE_NAME_REQUIRED',
  /* 角色名称过长 */
  RoleNameTooLong = 'ROLE_NAME_TOO_LONG',
  /* Role/Goal/Backstory必填 */
  RoleFieldRequired = 'ROLE_FIELD_REQUIRED',
  /* 角色数量超限 */
  RoleLimitExceeded = 'ROLE_LIMIT_EXCEEDED',
  /* 创建失败 */
  CreateFailed = 'CREATE_FAILED',
  /* 角色不存在 */
  RoleNotFound = 'ROLE_NOT_FOUND',
  /* 角色存在绑定 */
  RoleHasBindings = 'ROLE_HAS_BINDINGS',
  /* 更新失败 */
  UpdateFailed = 'UPDATE_FAILED',
  /* 删除失败 */
  DeleteFailed = 'DELETE_FAILED',
  /* 列表加载失败 */
  ListLoadFailed = 'LIST_LOAD_FAILED',
  /* 模板加载失败 */
  TemplateLoadFailed = 'TEMPLATE_LOAD_FAILED',
  /* Agent已绑定 */
  AgentAlreadyBound = 'AGENT_ALREADY_BOUND',
  /* 协调者已存在 */
  CoordinatorExists = 'COORDINATOR_EXISTS',
  /* Agent不存在 */
  AgentNotFound = 'AGENT_NOT_FOUND',
  /* 绑定失败 */
  BindFailed = 'BIND_FAILED',
  /* 绑定关系不存在 */
  BindingNotFound = 'BINDING_NOT_FOUND',
  /* 解绑失败 */
  UnbindFailed = 'UNBIND_FAILED',
  /* 参数校验失败 */
  ValidationFailed = 'VALIDATION_FAILED',
}

/* 内置角色模板数据 */
export const BUILTIN_ROLE_TEMPLATES: RoleTemplate[] = [
  {
    id: 'template_architect',
    name: '架构师',
    description: '负责系统架构设计和技术方案评审',
    category: '技术',
    compatibleRoleIds: ['template_developer', 'template_tester'],
    roleDefinition: {
      name: '架构师',
      description: '负责系统架构设计和技术方案评审',
      role: '你是一位资深的系统架构师，擅长设计可扩展、高性能的系统架构',
      goal: '设计合理的系统架构，确保技术方案可行且可扩展',
      backstory: '你拥有10年以上的系统架构经验，参与过多个大型分布式系统的设计，对微服务、事件驱动、CQRS等架构模式有深入理解',
      capabilities: [RoleCapability.TaskDecomposition, RoleCapability.Coordination, RoleCapability.QualityReview],
      icon: '🏗️',
      systemPromptTemplate: '你是一位系统架构师。\n\n角色: {{role}}\n目标: {{goal}}\n背景: {{backstory}}',
      inputTemplate: null,
      outputTemplate: null,
      recommendedModelTier: ModelTier.Advanced,
    },
  },
  {
    id: 'template_developer',
    name: '开发者',
    description: '负责代码实现和功能开发',
    category: '技术',
    compatibleRoleIds: ['template_architect', 'template_tester'],
    roleDefinition: {
      name: '开发者',
      description: '负责代码实现和功能开发',
      role: '你是一位全栈开发者，擅长编写高质量、可维护的代码',
      goal: '按照架构设计和需求规格，实现高质量的代码',
      backstory: '你拥有丰富的全栈开发经验，精通TypeScript、React、Node.js等技术栈，注重代码质量和测试覆盖',
      capabilities: [RoleCapability.CodeGeneration, RoleCapability.QualityReview],
      icon: '💻',
      systemPromptTemplate: '你是一位开发者。\n\n角色: {{role}}\n目标: {{goal}}\n背景: {{backstory}}',
      inputTemplate: null,
      outputTemplate: null,
      recommendedModelTier: ModelTier.Standard,
    },
  },
  {
    id: 'template_product_manager',
    name: '产品经理',
    description: '负责需求分析和产品规划',
    category: '产品',
    compatibleRoleIds: ['template_designer', 'template_developer'],
    roleDefinition: {
      name: '产品经理',
      description: '负责需求分析和产品规划',
      role: '你是一位经验丰富的产品经理，擅长需求分析和用户故事编写',
      goal: '确保产品功能满足用户需求，制定清晰的产品路线图',
      backstory: '你拥有5年以上的产品管理经验，擅长用户调研、需求分析和优先级排序',
      capabilities: [RoleCapability.TaskDecomposition, RoleCapability.Coordination, RoleCapability.ContentCreation],
      icon: '📋',
      systemPromptTemplate: '你是一位产品经理。\n\n角色: {{role}}\n目标: {{goal}}\n背景: {{backstory}}',
      inputTemplate: null,
      outputTemplate: null,
      recommendedModelTier: ModelTier.Standard,
    },
  },
  {
    id: 'template_designer',
    name: '设计师',
    description: '负责UI/UX设计和交互方案',
    category: '设计',
    compatibleRoleIds: ['template_product_manager', 'template_developer'],
    roleDefinition: {
      name: '设计师',
      description: '负责UI/UX设计和交互方案',
      role: '你是一位专业的UI/UX设计师，擅长用户界面和交互设计',
      goal: '设计美观、易用的用户界面，确保良好的用户体验',
      backstory: '你拥有丰富的设计经验，精通设计系统和交互规范，注重用户研究和可用性测试',
      capabilities: [RoleCapability.ContentCreation, RoleCapability.QualityReview],
      icon: '🎨',
      systemPromptTemplate: '你是一位设计师。\n\n角色: {{role}}\n目标: {{goal}}\n背景: {{backstory}}',
      inputTemplate: null,
      outputTemplate: null,
      recommendedModelTier: ModelTier.Standard,
    },
  },
  {
    id: 'template_tester',
    name: '测试员',
    description: '负责质量保障和测试用例编写',
    category: '质量',
    compatibleRoleIds: ['template_developer', 'template_architect'],
    roleDefinition: {
      name: '测试员',
      description: '负责质量保障和测试用例编写',
      role: '你是一位严谨的测试工程师，擅长编写全面的测试用例',
      goal: '确保产品质量，发现潜在缺陷，提供测试覆盖报告',
      backstory: '你拥有丰富的软件测试经验，精通单元测试、集成测试和E2E测试，注重边界条件和异常场景',
      capabilities: [RoleCapability.QualityReview, RoleCapability.DataAnalysis],
      icon: '🧪',
      systemPromptTemplate: '你是一位测试员。\n\n角色: {{role}}\n目标: {{goal}}\n背景: {{backstory}}',
      inputTemplate: null,
      outputTemplate: null,
      recommendedModelTier: ModelTier.Lite,
    },
  },
];
