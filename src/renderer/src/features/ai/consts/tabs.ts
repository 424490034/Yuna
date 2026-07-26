export enum AiKeys {
  OperatingFloor = 'OPERATING_FLOOR',
  Media = 'MEDIA',
  KnowledgeBase = 'KNOWLEDGE_BASE',
  Console = 'CONSOLE',
  ToolsManager = 'TOOLS_MANAGER',
  PromptManager = 'PROMPT_MANAGER',
  AgentManager = 'AGENT_MANAGER',
  SkillManager = 'SKILL_MANAGER',
  McpManager = 'MCP_MANAGER',
  FeatureSettings = 'FEATURE_SETTINGS',
  Channels = 'CHANNELS',
  Gateway = 'GATEWAY',
  TraceSettings = 'TRACE_SETTINGS',
  LocalModel = 'LOCAL_MODEL',
  FileProcessor = 'FILE_PROCESSOR',
  Translate = 'TRANSLATE',
}

export const AiTabDict = {
  [AiKeys.OperatingFloor]: '操作台',
  [AiKeys.Media]: '媒体生成',
  [AiKeys.KnowledgeBase]: '知识库',
  [AiKeys.ToolsManager]: '工具管理',
  [AiKeys.PromptManager]: 'Prompts',
  [AiKeys.AgentManager]: '智能体',
  [AiKeys.SkillManager]: 'Skills',
  [AiKeys.McpManager]: 'MCP',
  [AiKeys.FeatureSettings]: 'Features',
  [AiKeys.Channels]: '渠道',
  [AiKeys.Gateway]: '网关',
  [AiKeys.TraceSettings]: '链路追踪',
  [AiKeys.LocalModel]: '本地模型',
  [AiKeys.FileProcessor]: '文件处理器',
  [AiKeys.Translate]: '翻译',
};

// info 主侧边栏菜单项（业务功能）
export const AiTabOptions = [
  {
    label: AiTabDict[AiKeys.OperatingFloor],
    value: AiKeys.OperatingFloor,
  },
  {
    label: AiTabDict[AiKeys.Media],
    value: AiKeys.Media,
  },
  {
    label: AiTabDict[AiKeys.KnowledgeBase],
    value: AiKeys.KnowledgeBase,
  },
];

// info 设置 Popover 内的菜单项（配置/管理类功能，点击后切换主内容区）
export const AiSettingTabOptions = [
  {
    label: AiTabDict[AiKeys.PromptManager],
    value: AiKeys.PromptManager,
  },
  {
    label: AiTabDict[AiKeys.AgentManager],
    value: AiKeys.AgentManager,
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
    label: AiTabDict[AiKeys.FeatureSettings],
    value: AiKeys.FeatureSettings,
  },
  {
    label: AiTabDict[AiKeys.Channels],
    value: AiKeys.Channels,
  },
  {
    label: AiTabDict[AiKeys.Gateway],
    value: AiKeys.Gateway,
  },
  {
    label: AiTabDict[AiKeys.TraceSettings],
    value: AiKeys.TraceSettings,
  },
  {
    label: AiTabDict[AiKeys.LocalModel],
    value: AiKeys.LocalModel,
  },
  {
    label: AiTabDict[AiKeys.FileProcessor],
    value: AiKeys.FileProcessor,
  },
  {
    label: AiTabDict[AiKeys.Translate],
    value: AiKeys.Translate,
  },
];

// info 设置类 key 集合，用于判断设置 icon 是否高亮（当前激活 tab 属于配置类时高亮）
export const AiSettingKeys: ReadonlySet<AiKeys> = new Set(
  AiSettingTabOptions.map((item) => item.value),
);
