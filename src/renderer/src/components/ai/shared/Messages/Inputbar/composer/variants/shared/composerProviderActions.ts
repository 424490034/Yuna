// info Composer Provider 动作接口
// info 定义 Composer 变体通过 Provider actionsRef 暴露的命令式动作面
// info 参考 composerProviderActions.ts 适配

import type { ComposerDraftToken, ComposerSerializedDraft } from '../../types';

// info Composer 表面动作接口
// info 定义 Composer 编辑器暴露的命令式操作集合
interface ComposerSurfaceActions {
  // info 聚焦编辑器
  focus: (position?: 'start' | 'end' | 'all' | number | boolean | null) => void;
  // info 文本变更回调
  onTextChange: (updater: string | ((prev: string) => string)) => void;
  // info 替换整个草稿
  replaceDraft: (draft: ComposerSerializedDraft) => void;
  // info 切换展开/折叠
  toggleExpanded: (nextState?: boolean) => void;
  // info 移除 Token
  removeToken: (tokenId: string) => void;
  // info 插入 Token
  insertToken: (token: ComposerDraftToken) => void;
  // info 在光标处插入纯文本（FileSupportTags 等智能标签使用）
  insertText: (text: string) => void;
  // info 获取当前草稿
  getDraft: () => ComposerSerializedDraft;
}

// info "新增话题" 载荷
// info 由 Composer 层定义，页面层通过 pages/home/types 重导出
export interface AddNewTopicPayload {
  // info 助手 ID
  assistantId?: string | null;
}

// info Provider 动作处理器类型
// info 两个 Composer 变体（chat / agent）通过 Provider actionsRef 暴露的统一命令式接口
// info 共享此类型确保变体之间不会漂移（此前 addNewTopic 签名在两个文件中不一致）
export type ProviderActionHandlers = ComposerSurfaceActions & {
  // info 新增话题
  addNewTopic: (payload?: AddNewTopicPayload) => void;
};

// info 空操作处理器（默认值）
export const emptyActions: ProviderActionHandlers = {
  addNewTopic: () => undefined,
  focus: () => undefined,
  onTextChange: () => undefined,
  replaceDraft: () => undefined,
  toggleExpanded: () => undefined,
  removeToken: () => undefined,
  insertToken: () => undefined,
  insertText: () => undefined,
  getDraft: () => ({ text: '', tokens: [] }),
};