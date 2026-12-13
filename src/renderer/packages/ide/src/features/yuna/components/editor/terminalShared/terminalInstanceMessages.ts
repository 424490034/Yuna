/**
 * terminalInstanceMessages — 终端实例级交互浮层的本地文案。
 *
 * 说明：本组仅允许新建模块文件，不修改 i18n 语言包（messages.zh-CN.ts / messages.en.ts），
 * 因此新增浮层文案（查找开关 / 运行最近命令 / 重启会话）以本模块按语言取值，
 * key 命名空间独立（terminalInstance.*），后续迁移至全局语言包只需平移条目。
 */

/** 文案键（终端实例级交互浮层） */
export type TerminalInstanceMessageKey =
  | 'terminalInstance.find.caseSensitive'
  | 'terminalInstance.find.wholeWord'
  | 'terminalInstance.find.regex'
  | 'terminalInstance.find.noResults'
  | 'terminalInstance.runRecent.commandPlaceholder'
  | 'terminalInstance.runRecent.directoryPlaceholder'
  | 'terminalInstance.runRecent.currentSession'
  | 'terminalInstance.runRecent.fuzzy'
  | 'terminalInstance.restart.button';

/** 默认语言（zh-CN）文案；占位符等行为描述对齐 VS Code 文案语义 */
const messagesZhCN: Record<TerminalInstanceMessageKey, string> = {
  // 查找栏三个开关（VS Code terminalFindWidget 的 caseSensitive / wholeWord / regex toggles）
  'terminalInstance.find.caseSensitive': '区分大小写',
  'terminalInstance.find.wholeWord': '全字匹配',
  'terminalInstance.find.regex': '使用正则表达式',
  'terminalInstance.find.noResults': '无结果',
  // 运行最近命令（VS Code showRunRecentQuickPick placeholder 的中文等义）
  'terminalInstance.runRecent.commandPlaceholder': '选择要运行的命令（按住 Alt 键仅插入不执行）',
  'terminalInstance.runRecent.directoryPlaceholder': '选择要跳转的目录（按住 Alt 键仅编辑不执行）',
  'terminalInstance.runRecent.currentSession': '当前会话',
  'terminalInstance.runRecent.fuzzy': '模糊搜索',
  // 重启会话（VS Code Terminal: Restart 语义）
  'terminalInstance.restart.button': '重启会话',
};

/** 英文文案（与 VS Code 文案对齐） */
const messagesEn: Record<TerminalInstanceMessageKey, string> = {
  'terminalInstance.find.caseSensitive': 'Match Case',
  'terminalInstance.find.wholeWord': 'Match Whole Word',
  'terminalInstance.find.regex': 'Use Regular Expression',
  'terminalInstance.find.noResults': 'No results',
  'terminalInstance.runRecent.commandPlaceholder': 'Select a command to run (hold Alt-key to edit the command)',
  'terminalInstance.runRecent.directoryPlaceholder': 'Select a directory to go to (hold Alt-key to edit the command)',
  'terminalInstance.runRecent.currentSession': 'Current Session',
  'terminalInstance.runRecent.fuzzy': 'Fuzzy search',
  'terminalInstance.restart.button': 'Restart Session',
};

/** 按语言取文案（未识别语言回退默认语言） */
export function getTerminalInstanceMessage(locale: string, key: TerminalInstanceMessageKey): string {
  const table = locale === 'en' ? messagesEn : messagesZhCN;
  return table[key];
}
