/** 团队专家配置类型（渲染层 TeamExpertConfig 同构；从旧编排器拆出的纯类型）。 */
export interface IdeTeamExpert {
  /** 专家 id */
  id: string;
  /** 专家名 */
  name: string;
  /** 角色类型 */
  roleType: 'team_lead' | 'frontend' | 'backend' | 'qa' | 'reviewer' | 'custom';
  /** 分派键 */
  assignmentKey?: string;
  /** 专家 system prompt */
  systemPrompt: string;
  /** 专家简介 */
  summary?: string;
  /** 首选模型（缺省回退全局模型 → 会话模型） */
  preferredModelId?: string;
  /** 是否启用 */
  enabled?: boolean;
  /** 工具白名单（缺省/空 = 全量工具） */
  allowedTools?: string[];
}
