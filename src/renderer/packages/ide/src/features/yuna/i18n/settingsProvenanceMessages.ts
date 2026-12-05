/**
 * 设置来源文案（Agent 行为设置来源卡片共用）。
 *
 * 集中维护新增键，避免继续膨胀主字典；由 messages.zh-CN / messages.en 展开合并。
 */

/** 简体中文设置来源文案 */
export const settingsProvenanceMessagesZhCN: Record<string, string> = {
  'settingsProvenance.title': '设置来源',
  'settingsProvenance.desc':
    '展示当前分组设置项的生效来源层；用户层对应全局设置，项目/路径层来自工作区设置文件，环境变量优先级最高。',
  'settingsProvenance.modifiedCount': '已修改 {{count}} 项',
  'settingsProvenance.refresh': '刷新设置来源',
  'settingsProvenance.loading': '正在读取设置来源…',
  'settingsProvenance.loadFailed': '读取设置来源失败，请稍后重试。',
  'settingsProvenance.source.default': '默认',
  'settingsProvenance.source.user': '用户',
  'settingsProvenance.source.project': '项目',
  'settingsProvenance.source.path': '路径',
  'settingsProvenance.source.env': '环境变量',
};

/** 英文设置来源文案 */
export const settingsProvenanceMessagesEn: Record<string, string> = {
  'settingsProvenance.title': 'Settings provenance',
  'settingsProvenance.desc':
    'Shows the effective source layer for settings in this group: User maps to the global settings store, Project/Path come from the workspace settings file, and Env has the highest priority.',
  'settingsProvenance.modifiedCount': '{{count}} modified',
  'settingsProvenance.refresh': 'Refresh settings provenance',
  'settingsProvenance.loading': 'Loading settings provenance…',
  'settingsProvenance.loadFailed': 'Failed to load settings provenance. Try again later.',
  'settingsProvenance.source.default': 'Default',
  'settingsProvenance.source.user': 'User',
  'settingsProvenance.source.project': 'Project',
  'settingsProvenance.source.path': 'Path',
  'settingsProvenance.source.env': 'Env',
};
