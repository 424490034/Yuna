export enum AiKeys {
  SkillManager = 'SKILL_MANAGER',
  McpManager = 'MCP_MANAGER',
}

export const AiTabDict = {
  [AiKeys.SkillManager]: 'Skills',
  [AiKeys.McpManager]: 'MCP',
};

// info 主侧边栏菜单项（业务功能平铺：Skills / MCP）
export const AiTabOptions = [
  {
    label: AiTabDict[AiKeys.SkillManager],
    value: AiKeys.SkillManager,
  },
  {
    label: AiTabDict[AiKeys.McpManager],
    value: AiKeys.McpManager,
  },
];
