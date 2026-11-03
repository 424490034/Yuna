export enum AiKeys {
  CodeCli = 'CODE_CLI',
  KnowledgeBase = 'KNOWLEDGE_BASE',
  SkillManager = 'SKILL_MANAGER',
  McpManager = 'MCP_MANAGER',
  LocalModel = 'LOCAL_MODEL',
}

export const AiTabDict = {
  [AiKeys.CodeCli]: '编码 CLI',
  [AiKeys.KnowledgeBase]: '知识库',
  [AiKeys.SkillManager]: 'Skills',
  [AiKeys.McpManager]: 'MCP',
  [AiKeys.LocalModel]: '本地模型',
};

// info 主侧边栏菜单项（业务功能平铺：CodeCli / 知识库 / Skills / MCP / 本地模型）
export const AiTabOptions = [
  {
    label: AiTabDict[AiKeys.CodeCli],
    value: AiKeys.CodeCli,
  },
  {
    label: AiTabDict[AiKeys.KnowledgeBase],
    value: AiKeys.KnowledgeBase,
  },
  {
    label: AiTabDict[AiKeys.SkillManager],
    value: AiKeys.SkillManager,
  },
  {
    label: AiTabDict[AiKeys.McpManager],
    value: AiKeys.McpManager,
  },
  {
    label: AiTabDict[AiKeys.LocalModel],
    value: AiKeys.LocalModel,
  },
];
