/**
 * 设置字段辅助信息文案：已改/默认值徽标、风险提示、环境变量说明与分组导语。
 *
 * 由 messages.zh-CN / messages.en 展开合并，避免继续膨胀主字典。
 */

/** 简体中文设置字段辅助信息文案 */
export const settingsFieldAuxMessagesZhCN: Record<string, string> = {
  'settingsFieldAux.modified': '已改',
  'settingsFieldAux.defaultValue': '默认 {{value}}',
  'settingsFieldAux.envLabel': '环境变量',
  'settingsFieldAux.envHint': '设置项 {{name}} 环境变量优先于界面配置',
  'settingsFieldAux.valueOn': '开启',
  'settingsFieldAux.valueOff': '关闭',
  'settingsFieldAux.warn.envOverride': '环境变量 {{name}} 正在覆盖该设置，界面修改不会生效。',
  'settingsFieldAux.warn.shellAlways': '当前为始终允许模式，Shell 命令将不再逐条确认。',
  'settingsFieldAux.warn.avoidPrompts': '已开启避免权限提示，敏感操作可能不再询问。',
  'settings.lead.general': '管理界面外观、编辑器、更新与通用偏好。',
  'settings.lead.knowledge': '配置知识索引、检索与知识库来源。',
  'settings.lead.models': '管理模型提供商、默认模型与用量计费。',
  'settings.lead.agents': '配置智能体执行行为、权限、子代理与后台任务。',
  'settings.lead.scheduler': '安排定时任务与自动化执行计划。',
  'settings.lead.search': '调整全局搜索、浏览器与索引行为。',
  'settings.lead.ecosystem': '管理扩展、插件与能力来源。',
  'settings.lead.externalCalls': '查看和配置外部服务调用。',
  'settings.lead.tools': '启用内置工具、代码 CLI 与语言服务。',
  'settings.lead.localModels': '下载与管理本地模型及其运行参数。',
  'settings.lead.pet': '设置桌宠外观与互动行为。',
  'settings.lead.persona': '维护角色人格与提示词设定。',
  'settings.lead.diagnostics': '查看运行时诊断与性能信息。',
  'settings.lead.sessionTransfer': '导入导出会话，或迁移到其他工作区。',
  'settings.lead.phase7': '配置七期能力开关与专业工具。',
};

/** 英文设置字段辅助信息文案 */
export const settingsFieldAuxMessagesEn: Record<string, string> = {
  'settingsFieldAux.modified': 'Modified',
  'settingsFieldAux.defaultValue': 'Default {{value}}',
  'settingsFieldAux.envLabel': 'Env var',
  'settingsFieldAux.envHint': 'Setting {{name}} env var takes priority over the UI value',
  'settingsFieldAux.valueOn': 'On',
  'settingsFieldAux.valueOff': 'Off',
  'settingsFieldAux.warn.envOverride':
    'Env var {{name}} overrides this setting; UI changes will not take effect.',
  'settingsFieldAux.warn.shellAlways':
    'Always-allow mode is active; shell commands will not be confirmed individually.',
  'settingsFieldAux.warn.avoidPrompts':
    'Avoid permission prompts is enabled; sensitive actions may skip confirmation.',
  'settings.lead.general': 'Manage appearance, editor, updates, and general preferences.',
  'settings.lead.knowledge': 'Configure knowledge indexing, retrieval, and sources.',
  'settings.lead.models': 'Manage model providers, default models, and usage billing.',
  'settings.lead.agents': 'Configure agent execution behavior, permissions, subagents, and background tasks.',
  'settings.lead.scheduler': 'Schedule timed jobs and automated runs.',
  'settings.lead.search': 'Adjust global search, browser, and indexing behavior.',
  'settings.lead.ecosystem': 'Manage extensions, plugins, and capability sources.',
  'settings.lead.externalCalls': 'Inspect and configure external service calls.',
  'settings.lead.tools': 'Enable built-in tools, code CLI, and language services.',
  'settings.lead.localModels': 'Download and manage local models and runtime parameters.',
  'settings.lead.pet': 'Set the desktop pet appearance and interactions.',
  'settings.lead.persona': 'Maintain character personas and prompt settings.',
  'settings.lead.diagnostics': 'Inspect runtime diagnostics and performance info.',
  'settings.lead.sessionTransfer': 'Import or export sessions, or move them to another workspace.',
  'settings.lead.phase7': 'Configure phase-7 capability switches and specialized tools.',
};
