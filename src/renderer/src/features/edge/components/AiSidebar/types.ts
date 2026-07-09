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
// info 先导入用于本地引用
import type {
  ChatPageMeta,
  ChatPageOutline,
  ChatPageResources,
} from '../../../../components/ai/shared/types';

// info 再导出别名，保持外部消费者兼容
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
  ChatPageMeta as CapturedPageMeta,
  ChatPageHeading as CapturedPageHeading,
  ChatPageForm as CapturedPageForm,
  ChatPageRegion as CapturedPageRegion,
  ChatPageOutline as CapturedPageOutline,
  ChatPageResources as CapturedPageResources,
  ChatPageContext as CapturedPageContext,
  ChatPageOgMeta as CapturedPageOgMeta,
  ChatPageViewport as CapturedPageViewport,
  ChatPageInteractionState as CapturedPageInteractionState,
  ChatPageTableCell as CapturedPageTableCell,
  ChatPageTableRow as CapturedPageTableRow,
  ChatPageTable as CapturedPageTable,
  ChatPageIframeContent as CapturedPageIframeContent,
} from '../../../../components/ai/shared/types';

// info 整页分析状态枚举
export type PageCaptureStatus =
  | 'idle' // info 未触发
  | 'capturing' // info 正在提取（含 DOM 提取 + 截图）
  | 'done' // info 提取完成
  | 'error'; // info 提取失败

// info 整页数据提取脚本返回值（不含截图）
// info 截图由 webview.capturePage() 单独获取
export interface PageCaptureData {
  // info 页面元信息
  meta: ChatPageMeta;
  // info 页面正文
  mainText: string;
  // info 页面结构大纲
  outline: ChatPageOutline;
  // info 资源清单
  resources: ChatPageResources;
  // info 完整 HTML
  fullHtml: string;
}
