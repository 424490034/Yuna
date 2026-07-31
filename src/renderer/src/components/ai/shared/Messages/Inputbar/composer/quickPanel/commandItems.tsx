// info 命令面板建议项 — 通过 / 触发
import type { QuickPanelItem } from './QuickPanel';

// info 默认命令列表
const DEFAULT_COMMANDS: QuickPanelItem[] = [
  {
    id: 'cmd-upload-file',
    kind: 'command',
    label: '上传文件',
    description: '选择文件并上传',
    promptText: '上传文件',
  },
  {
    id: 'cmd-search-knowledge',
    kind: 'command',
    label: '搜索知识库',
    description: '在知识库中搜索',
    promptText: '搜索知识库',
  },
  {
    id: 'cmd-switch-model',
    kind: 'command',
    label: '切换模型',
    description: '更换当前使用的 AI 模型',
    promptText: '切换模型',
  },
  {
    id: 'cmd-enable-search',
    kind: 'command',
    label: '联网搜索',
    description: '启用联网搜索获取最新信息',
    promptText: '联网搜索',
  },
  {
    id: 'cmd-enable-thinking',
    kind: 'command',
    label: '深度思考',
    description: '启用推理链思考模式',
    promptText: '深度思考',
  },
  {
    id: 'cmd-summarize',
    kind: 'command',
    label: '总结内容',
    description: '请帮我总结以下内容',
    promptText: '请帮我总结以下内容',
  },
  {
    id: 'cmd-translate',
    kind: 'command',
    label: '翻译内容',
    description: '请帮我翻译以下内容',
    promptText: '请帮我翻译以下内容',
  },
  {
    id: 'cmd-code',
    kind: 'command',
    label: '生成代码',
    description: '请用代码实现以下需求',
    promptText: '请用代码实现以下需求',
  },
];

// info 根据查询过滤命令列表
export function getCommandItems(query: string): QuickPanelItem[] {
  const lowerQuery = query.toLowerCase().trim();
  if (!lowerQuery) return DEFAULT_COMMANDS;
  return DEFAULT_COMMANDS.filter(
    (item) =>
      item.label.toLowerCase().includes(lowerQuery) ||
      (item.description && item.description.toLowerCase().includes(lowerQuery)),
  );
}