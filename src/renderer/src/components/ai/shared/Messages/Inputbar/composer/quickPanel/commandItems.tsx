// info 命令面板建议项 — 通过 / 触发
// info 对齐 设计：/ 面板只放文本模板命令，UI 操作（上传文件、知识库等）通过工具栏按钮触发
import type { QuickPanelItem } from './suggestionItem';

// info 构建命令列表（纯文本模板，选中后插入到编辑器）
function buildCommands(): QuickPanelItem[] {
  return [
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

// info 获取命令列表（带缓存）
export function getCommandItems(query: string): QuickPanelItem[] {
  if (cachedCommands === null) {
    cachedCommands = buildCommands();
  }

  const lowerQuery = query.toLowerCase().trim();
  if (!lowerQuery) return cachedCommands;

  return cachedCommands.filter(
    (item) =>
      item.label.toLowerCase().includes(lowerQuery) ||
      (item.description && item.description.toLowerCase().includes(lowerQuery)),
  );
}
