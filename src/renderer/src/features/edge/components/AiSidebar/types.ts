// info Edge 标签页信息
export interface EdgeTabInfo {
  // info 标签页 ID
  id: string;
  // info 页面标题
  title: string;
  // info 页面 URL
  url: string;
  // info 页面 Favicon
  favicon?: string;
}

// info Edge AI 面板状态
export interface EdgeAiPanelState {
  // info 面板展开/收起
  isPanelOpen: boolean;
  // info 当前选中的 Skill slugs
  selectedSkills: string[];
  // info 当前对话 ID（= activeTabId）
  conversationId: string;
  // info 元素选择模式（P2）
  selectionMode: 'idle' | 'selecting' | 'selected';
}

// info F18: CapturedElement* 类型从 shared 层复用，消除重复定义
export type {
  ChatElementSemanticAttributes as CapturedElementSemanticAttributes,
  ChatElementSemanticStates as CapturedElementSemanticStates,
  ChatElementRelationSummary as CapturedElementRelationSummary,
  ChatElementRelations as CapturedElementRelations,
  ChatElementSemanticContext as CapturedElementSemanticContext,
  ChatElementPageHeading as CapturedElementPageHeading,
  ChatElementPageContext as CapturedElementPageContext,
  ChatElementIntentCategory as CapturedElementIntentCategory,
  ChatElementIntent as CapturedElementIntent,
  ChatElementActionKind as CapturedElementActionKind,
  ChatElementPossibleAction as CapturedElementPossibleAction,
  ChatElementContext as CapturedElement,
} from '../../../../components/ai/shared/types';
