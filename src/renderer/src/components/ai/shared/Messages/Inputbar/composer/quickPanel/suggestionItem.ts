// info 建议源数据类型 — suggestion 扩展与各数据源（commandItems、knowledgeBaseSource 等）共用的项结构
// info 与完整版 QuickPanelListItem 区分：QuickPanelItem 描述「数据源 → suggestion 扩展」的原始数据；
// info QuickPanelListItem 描述「面板渲染 → 用户选择」的展示项（含 isSelected/suffix/filterText 等）
import type { Editor, Range } from '@tiptap/core';

// info SuggestionActionContext — action 命令执行上下文
export interface SuggestionActionContext {
  editor: Editor;
  range: Range;
}

// info 建议源项类型（/ @ # $ 触发器返回的数据项）
export interface QuickPanelItem {
  // info 唯一标识
  id: string;
  // info 项类别（决定插入 token 的 kind）
  kind: 'command' | 'model' | 'knowledge' | 'file' | 'reference' | 'action' | 'workspace' | 'skill';
  // info 显示文本
  label: string;
  // info 描述文本
  description?: string;
  // info 图标标识
  icon?: string;
  // info 插入到编辑器的提示文本
  promptText: string;
  // info 是否禁用该项
  disabled?: boolean;
  // info 附加数据（如 conversationId、projectLocalPath 等）
  payload?: Record<string, unknown>;
  // info action 命令回调（kind='action' 时使用，直接执行操作而非插入 token）
  action?: (context: SuggestionActionContext) => void;
}
