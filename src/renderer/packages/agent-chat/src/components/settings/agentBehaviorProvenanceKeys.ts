// info Agent 行为设置来源分组：展示该分组已注册设置项的生效来源层
export interface AgentBehaviorProvenanceKey {
  // info 点分设置键
  readonly id: string;
  // info 展示文案 i18n 键
  readonly labelKey: string;
}

// info Agent 行为设置来源清单（均为核心注册设置项，可反映 env / 项目 / 路径覆盖）
export const AGENT_BEHAVIOR_PROVENANCE_KEYS: readonly AgentBehaviorProvenanceKey[] = [
  { id: 'agent.shellPermissionMode', labelKey: 'agentBehavior.shellPermissionMode' },
  { id: 'agent.confirmShellCommands', labelKey: 'agent.settings.confirmShell' },
  { id: 'agent.skipSafeShellCommandsConfirm', labelKey: 'agent.settings.skipSafeShell' },
  { id: 'agent.shouldAvoidPermissionPrompts', labelKey: 'agentBehavior.avoidPromptsTitle' },
  { id: 'agent.hideSecrets', labelKey: 'agentSettings.hideSecretsTitle' },
  { id: 'agent.backgroundForkAgent', labelKey: 'agentSettings.backgroundForkTitle' },
  { id: 'agent.ptyChannelEnabled', labelKey: 'agentSettings.ptyChannelTitle' },
  { id: 'agent.backgroundCommandEnabled', labelKey: 'agentSettings.backgroundCommandTitle' },
  { id: 'agent.serviceChannelEnabled', labelKey: 'agentSettings.serviceChannelTitle' },
  { id: 'agent.xdevTools', labelKey: 'agentSettings.xdevToolsTitle' },
  { id: 'agent.subagentExcludeAgentsMd', labelKey: 'agentSettings.subagentExcludeAgentsMdTitle' },
  { id: 'agent.workpoolMaxConcurrency', labelKey: 'agentSettings.workpoolConcurrencyLabel' },
];
