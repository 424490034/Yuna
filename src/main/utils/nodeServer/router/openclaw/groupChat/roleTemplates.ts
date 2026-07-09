/**
 * 角色模板配置
 * 参照ChatDev的roster.py角色分配 + prompts/模板体系
 * 模板数据从外部JSON配置文件加载，支持动态扩展
 */

import builtinTemplates from './roleTemplates.json';

/* 角色模板定义 */
export interface RoleTemplateConfig {
  /* 模板ID */
  id: string;
  /* 模板名称 */
  name: string;
  /* 模板描述 */
  description: string;
  /* 分类 */
  category: string;
  /* 兼容的角色模板ID */
  compatibleRoleIds: string[];
  /* 角色定义 */
  roleDefinition: {
    name: string;
    description: string;
    role: string;
    goal: string;
    backstory: string;
    capabilities: string[];
    icon: string;
    systemPromptTemplate: string;
    inputTemplate: string | null;
    outputTemplate: string | null;
    recommendedModelTier: string;
  };
}

/* 内置角色模板列表（参照ChatDev的roster.py + CrewAI的Agent定义）
 * 从roleTemplates.json外部配置文件加载，支持动态扩展
 */
export const BUILTIN_ROLE_TEMPLATES: RoleTemplateConfig[] = builtinTemplates as RoleTemplateConfig[];
