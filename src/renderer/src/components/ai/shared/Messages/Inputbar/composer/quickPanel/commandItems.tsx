// info 命令面板建议项 — 通过 / 触发
import type { QuickPanelItem, SuggestionActionContext } from './QuickPanel';

// info 命令面板 action 回调集合
export interface CommandActionCallbacks {
  // info 上传文件
  onUploadFile?: (context: SuggestionActionContext) => void;
  // info 搜索知识库
  onSearchKnowledge?: (context: SuggestionActionContext) => void;
  // info 切换模型
  onSwitchModel?: (context: SuggestionActionContext) => void;
  // info 联网搜索开关
  onToggleWebSearch?: (context: SuggestionActionContext) => void;
  // info 深度思考开关
  onToggleThinking?: (context: SuggestionActionContext) => void;
}

// info 构建命令列表（action 命令和文本命令）
function buildCommands(callbacks: CommandActionCallbacks): QuickPanelItem[] {
  return [
    // info action 命令：直接执行操作，不插入 token
    {
      id: 'cmd-upload-file',
      kind: 'action',
      label: '上传文件',
      description: '选择文件并上传',
      promptText: '上传文件',
      action: callbacks.onUploadFile,
    },
    {
      id: 'cmd-search-knowledge',
      kind: 'action',
      label: '搜索知识库',
      description: '在知识库中搜索',
      promptText: '搜索知识库',
      action: callbacks.onSearchKnowledge,
    },
    {
      id: 'cmd-switch-model',
      kind: 'action',
      label: '切换模型',
      description: '更换当前使用的 AI 模型',
      promptText: '切换模型',
      action: callbacks.onSwitchModel,
    },
    {
      id: 'cmd-enable-search',
      kind: 'action',
      label: '联网搜索',
      description: '启用联网搜索获取最新信息',
      promptText: '联网搜索',
      action: callbacks.onToggleWebSearch,
    },
    {
      id: 'cmd-enable-thinking',
      kind: 'action',
      label: '深度思考',
      description: '启用推理链思考模式',
      promptText: '深度思考',
      action: callbacks.onToggleThinking,
    },
    // info 文本命令：插入模板文本到编辑器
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
}

// info 命令列表缓存
let cachedCommands: QuickPanelItem[] | null = null;
let cachedCallbacks: CommandActionCallbacks | null = null;

// info 获取命令列表（带缓存，仅当 callbacks 变化时重建）
export function getCommandItems(
  query: string,
  callbacks: CommandActionCallbacks = {},
): QuickPanelItem[] {
  // info callbacks 变化时重建命令列表
  if (cachedCommands === null || cachedCallbacks !== callbacks) {
    cachedCallbacks = callbacks;
    cachedCommands = buildCommands(callbacks);
  }

  const lowerQuery = query.toLowerCase().trim();
  if (!lowerQuery) return cachedCommands;

  return cachedCommands.filter(
    (item) =>
      item.label.toLowerCase().includes(lowerQuery) ||
      (item.description && item.description.toLowerCase().includes(lowerQuery)),
  );
}