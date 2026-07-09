/**
 * 公司创建与配置类型定义
 * 包含公司实体、策略配置、模板、状态枚举等
 * 参照CrewAI的Crew类设计（agents+tasks+process+manager_llm）
 */

/* 公司状态枚举 */
export enum CompanyStatus {
  /* 活跃 */
  Active = 'active',
  /* 停用 */
  Inactive = 'inactive',
  /* 已删除 */
  Deleted = 'deleted',
}

/* 协作模式枚举（参照CrewAI的Process枚举） */
export enum CollaborationMode {
  /* 冲刺模式（顺序执行） */
  Sprint = 'sprint',
  /* 瀑布模式（层级执行） */
  Waterfall = 'waterfall',
  /* 混合模式 */
  Hybrid = 'hybrid',
}

/* 消息审核策略 */
export type MessageReviewPolicy = 'none' | 'pre_review' | 'post_review';

/* 知识范围 */
export type KnowledgeScope = 'company' | 'global';

/* 公司策略配置（参照CrewAI的Crew配置） */
export interface CompanyPolicy {
  /* 最大并发Agent数 */
  maxConcurrentAgents: number;
  /* 任务超时时间(ms) */
  taskTimeoutMs: number;
  /* 是否允许自主决策 */
  allowAutonomousDecision: boolean;
  /* 消息审核策略 */
  messageReviewPolicy: MessageReviewPolicy;
  /* 知识范围 */
  knowledgeScope: KnowledgeScope;
  /* 协作模式 */
  collaborationMode: CollaborationMode;
  /* 最大任务分解深度 */
  maxTaskDecompositionDepth: number;
  /* 系统提示词 */
  systemPrompt: string;
}

/* 默认公司策略 */
export const DEFAULT_COMPANY_POLICY: CompanyPolicy = {
  maxConcurrentAgents: 5,
  taskTimeoutMs: 300000,
  allowAutonomousDecision: false,
  messageReviewPolicy: 'none',
  knowledgeScope: 'global',
  collaborationMode: CollaborationMode.Sprint,
  maxTaskDecompositionDepth: 3,
  systemPrompt: '',
};

/* 公司模板类型（参照ChatDev的角色分配） */
export interface CompanyTemplate {
  /* 模板ID */
  id: string;
  /* 模板名称 */
  name: string;
  /* 模板描述 */
  description: string;
  /* 模板图标 */
  icon: string;
  /* 默认策略 */
  defaultPolicy: CompanyPolicy;
  /* 默认角色ID列表 */
  defaultRoleIds: string[];
  /* 标签 */
  tags: string[];
  /* 是否内置 */
  isBuiltin: boolean;
}

/* 公司实体 */
export interface Company {
  /* 公司唯一ID */
  id: string;
  /* 公司名称 */
  name: string;
  /* 公司描述 */
  description: string;
  /* 公司状态 */
  status: CompanyStatus;
  /* 公司图标 */
  icon: string | null;
  /* 模板ID */
  templateId: string | null;
  /* 公司策略 */
  policy: CompanyPolicy;
  /* 关联房间ID列表 */
  roomIds: string[];
  /* 创建时间 */
  createdAt: number;
  /* 更新时间 */
  updatedAt: number;
  /* 创建者 */
  createdBy: string;
}

/* 创建公司参数 */
export interface CreateCompanyParams {
  /* 公司名称（必填，1-50字符） */
  name: string;
  /* 公司描述（选填，最多200字符） */
  description: string;
  /* 模板ID（选填） */
  templateId: string | null;
  /* 自定义策略（覆盖模板默认值） */
  policy: Partial<CompanyPolicy>;
  /* 公司图标 */
  icon: string | null;
}

/* 更新公司参数 */
export interface UpdateCompanyParams {
  /* 公司ID */
  companyId: string;
  /* 更新字段 */
  updates: Partial<Pick<Company, 'name' | 'description' | 'status' | 'icon' | 'policy'>>;
}

/* 删除公司参数 */
export interface DeleteCompanyParams {
  /* 公司ID */
  companyId: string;
}

/* 公司详情查询参数 */
export interface CompanyDetailParams {
  /* 公司ID */
  companyId: string;
}

/* 公司列表查询参数 */
export interface CompanyListParams {
  /* 页码 */
  page: string | number;
  /* 每页数量 */
  pageSize: string | number;
  /* 状态过滤 */
  status: CompanyStatus | null;
  /* 搜索关键词 */
  keyword: string | null;
}

/* 公司列表响应 */
export interface CompanyListResponse {
  /* 公司列表 */
  companies: Company[];
  /* 总数 */
  total: number;
}

/* 公司API响应泛型 */
export interface CompanyApiResponse<T> {
  /* 是否成功 */
  success: boolean;
  /* 响应数据 */
  data: T | null;
  /* 错误信息（统一对象格式） */
  error: { code: string; message: string } | null;
}

/* 内置公司模板（参照ChatDev角色分配） */
export const BUILTIN_COMPANY_TEMPLATES: CompanyTemplate[] = [
  {
    id: 'template_software_dev',
    name: '软件开发团队',
    description: '参照ChatDev的CEO/CPO/CTO/Programmer/Tester角色分配，适合软件开发项目',
    icon: '💻',
    defaultPolicy: {
      ...DEFAULT_COMPANY_POLICY,
      collaborationMode: CollaborationMode.Waterfall,
      maxConcurrentAgents: 5,
      messageReviewPolicy: 'post_review',
    },
    defaultRoleIds: ['template_product_manager', 'template_architect', 'template_developer', 'template_tester'],
    tags: ['软件开发', 'ChatDev'],
    isBuiltin: true,
  },
  {
    id: 'template_research',
    name: '研究分析团队',
    description: '适合市场调研、数据分析等研究型任务，采用顺序执行模式',
    icon: '🔬',
    defaultPolicy: {
      ...DEFAULT_COMPANY_POLICY,
      collaborationMode: CollaborationMode.Sprint,
      maxConcurrentAgents: 3,
      knowledgeScope: 'company',
    },
    defaultRoleIds: ['template_product_manager', 'template_developer', 'template_tester'],
    tags: ['研究', '分析'],
    isBuiltin: true,
  },
  {
    id: 'template_creative',
    name: '创意设计团队',
    description: '适合内容创作、设计等创意型任务，采用混合协作模式',
    icon: '🎨',
    defaultPolicy: {
      ...DEFAULT_COMPANY_POLICY,
      collaborationMode: CollaborationMode.Hybrid,
      allowAutonomousDecision: true,
      maxConcurrentAgents: 4,
    },
    defaultRoleIds: ['template_product_manager', 'template_designer', 'template_developer'],
    tags: ['创意', '设计'],
    isBuiltin: true,
  },
];

/* 协作模式配置 */
export const COLLABORATION_MODE_CONFIG: Record<string, { label: string; icon: string; desc: string }> = {
  [CollaborationMode.Sprint]: { label: '冲刺模式', icon: '🏃', desc: '顺序执行，一个Agent完成后下一个开始' },
  [CollaborationMode.Waterfall]: { label: '瀑布模式', icon: '🏗️', desc: '层级执行，协调者分配任务给执行者' },
  [CollaborationMode.Hybrid]: { label: '混合模式', icon: '🔄', desc: '灵活组合顺序和层级执行' },
};

/* 公司状态配置 */
export const COMPANY_STATUS_CONFIG: Record<string, { label: string; color: string }> = {
  [CompanyStatus.Active]: { label: '活跃', color: '#21c990' },
  [CompanyStatus.Inactive]: { label: '停用', color: '#f9c047' },
  [CompanyStatus.Deleted]: { label: '已删除', color: '#ff4d4f' },
};
