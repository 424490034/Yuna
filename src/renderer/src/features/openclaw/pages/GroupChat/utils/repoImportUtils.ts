/**
 * 仓库导入工具函数
 * 提取自useRepoImport.ts，包含映射、转换和校验工具
 */
import type { ParsedAgentDefinition } from '../types/repoImport';
import type { CreateRoleParams } from '../types/role';
import { RoleCapability } from '../types/role';

/* 角色数量上限（与后端 MAX_ROLE_COUNT=10 保持一致） */
export const MAX_ROLE_COUNT = 10;

/* 角色名称最大长度（与后端 MAX_ROLE_NAME_LENGTH=20 保持一致） */
export const MAX_ROLE_NAME_LENGTH = 20;

/**
 * 将ParsedAgentDefinition转换为CreateRoleParams
 * 映射规则与前端 RoleCapability 枚举保持一致
 */
export function mapToCreateRoleParams(
  agent: ParsedAgentDefinition,
): CreateRoleParams {
  /* 名称截断并 trim（与后端 data.name.trim() 一致） */
  const name = (
    agent.name.length > MAX_ROLE_NAME_LENGTH
      ? agent.name.slice(0, MAX_ROLE_NAME_LENGTH)
      : agent.name
  ).trim();

  /* role空值兜底 */
  const role = isBlank(agent.role) ? `你是一位${name}` : agent.role.trim();

  /* goal空值兜底 */
  const goal = isBlank(agent.goal) ? '完成分配的任务' : agent.goal.trim();

  /* backstory多级兜底链路 */
  const backstory = isBlank(agent.backstory)
    ? isBlank(agent.promptContent)
      ? `一位专业的${name}`
      : agent.promptContent.trim()
    : agent.backstory.trim();

  /* capabilities枚举转换 */
  const capabilities = convertCapabilities(agent.capabilities);

  return {
    name,
    description: isBlank(agent.description) ? '' : agent.description.trim(),
    role,
    goal,
    backstory,
    capabilities,
    icon: agent.icon || '🤖',
    templateId: null,
    systemPromptTemplate: isBlank(agent.promptContent)
      ? null
      : agent.promptContent.trim(),
    inputTemplate: null,
    outputTemplate: null,
    recommendedModelTier: null,
  };
}

/**
 * 将字符串数组转换为RoleCapability枚举数组
 * 支持PascalCase键名、snake_case枚举值、kebab-case、中文标签、常见别名匹配
 * 未匹配的丢弃，全部无法匹配时默认[TaskDecomposition]
 */
export function convertCapabilities(
  rawCapabilities: string[],
): RoleCapability[] {
  /* PascalCase键名到枚举值的映射表 */
  const CAPABILITY_MAP: Record<string, RoleCapability> = {
    TaskDecomposition: RoleCapability.TaskDecomposition,
    CodeGeneration: RoleCapability.CodeGeneration,
    ContentCreation: RoleCapability.ContentCreation,
    DataAnalysis: RoleCapability.DataAnalysis,
    QualityReview: RoleCapability.QualityReview,
    Coordination: RoleCapability.Coordination,
    KnowledgeRetrieval: RoleCapability.KnowledgeRetrieval,
  };

  /* snake_case枚举值反向索引（用于直接匹配枚举值字符串） */
  const ENUM_VALUE_MAP: Record<string, RoleCapability> = Object.values(
    RoleCapability,
  ).reduce(
    (acc, val) => {
      if (typeof val === 'string') {
        acc[val] = val as RoleCapability;
      }
      return acc;
    },
    {} as Record<string, RoleCapability>,
  );

  /* 别名映射：kebab-case、中文标签、常见缩写等 */
  const ALIAS_MAP: Record<string, RoleCapability> = {
    /* kebab-case别名 */
    'task-decomposition': RoleCapability.TaskDecomposition,
    'code-generation': RoleCapability.CodeGeneration,
    'content-creation': RoleCapability.ContentCreation,
    'data-analysis': RoleCapability.DataAnalysis,
    'quality-review': RoleCapability.QualityReview,
    coordination: RoleCapability.Coordination,
    'knowledge-retrieval': RoleCapability.KnowledgeRetrieval,
    /* 中文别名 */
    任务拆解: RoleCapability.TaskDecomposition,
    代码生成: RoleCapability.CodeGeneration,
    内容创作: RoleCapability.ContentCreation,
    数据分析: RoleCapability.DataAnalysis,
    质量审查: RoleCapability.QualityReview,
    协调管理: RoleCapability.Coordination,
    知识检索: RoleCapability.KnowledgeRetrieval,
    /* 常见缩写/变体 */
    coding: RoleCapability.CodeGeneration,
    writing: RoleCapability.ContentCreation,
    analysis: RoleCapability.DataAnalysis,
    review: RoleCapability.QualityReview,
    testing: RoleCapability.QualityReview,
    planning: RoleCapability.Coordination,
    management: RoleCapability.Coordination,
    search: RoleCapability.KnowledgeRetrieval,
    retrieval: RoleCapability.KnowledgeRetrieval,
  };

  if (!rawCapabilities || rawCapabilities.length === 0) {
    return [RoleCapability.TaskDecomposition];
  }
  const matched = rawCapabilities
    .map((cap) => {
      const trimmedCap = cap.trim();
      /* 精确匹配PascalCase键名 */
      if (CAPABILITY_MAP[trimmedCap]) {
        return CAPABILITY_MAP[trimmedCap];
      }
      /* 精确匹配snake_case枚举值 */
      if (ENUM_VALUE_MAP[trimmedCap]) {
        return ENUM_VALUE_MAP[trimmedCap];
      }
      /* 精确匹配别名 */
      if (ALIAS_MAP[trimmedCap]) {
        return ALIAS_MAP[trimmedCap];
      }
      /* 忽略大小写匹配 */
      const lowerCap = trimmedCap.toLowerCase();
      for (const [key, value] of Object.entries(CAPABILITY_MAP)) {
        if (key.toLowerCase() === lowerCap) {
          return value;
        }
      }
      for (const [key, value] of Object.entries(ENUM_VALUE_MAP)) {
        if (key.toLowerCase() === lowerCap) {
          return value;
        }
      }
      for (const [key, value] of Object.entries(ALIAS_MAP)) {
        if (key.toLowerCase() === lowerCap) {
          return value;
        }
      }
      return null;
    })
    .filter((v): v is RoleCapability => v !== null);

  /* 全部无法匹配时默认 */
  return matched.length > 0 ? matched : [RoleCapability.TaskDecomposition];
}

/**
 * 判断字符串是否为空白
 */
export function isBlank(value: string | null | undefined): boolean {
  return !value || !value.trim();
}
