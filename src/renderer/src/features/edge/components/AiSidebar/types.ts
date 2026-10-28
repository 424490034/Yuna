import type { YunaEmbeddedSessionApi } from '../../../ai/yunaPanel/useYunaEmbeddedSession';
import type { YunaEmbeddedChatResult } from '../../../ai/yunaPanel/useYunaEmbeddedChat';
import type { YunaPanelSendSegments } from '../../../ai/yunaPanel/types';

// info Edge 截图状态与动作（一次性附加，发送后清空）
export interface EdgeScreenshotApi {
  // info 已附加截图虚拟路径（无截图时为 null）
  screenshotId: string | null;
  // info 截图进行中
  capturing: boolean;
  // info 最近一次失败原因
  error: string | null;
  // info 截取当前页面并落盘
  capture: () => Promise<void>;
  // info 清空已附加截图
  clear: () => void;
}

// info Edge 嵌入会话结果（附带 capabilities 发送与诊断字段）
export interface EdgeYunaChatResult extends YunaEmbeddedChatResult {
  // info 发送并透传 capabilities（E2E 引导使用）
  sendWithCapabilities: (
    text: string,
    modelId?: string,
    capabilities?: Record<string, unknown>,
  ) => Promise<void>;
  // info 自动审批是否生效（诊断用）
  autoApproveActive: boolean;
  // info 当前发送未支持的 capabilities 字段
  unsupportedCapabilities: readonly string[];
  // info 截图状态与动作（发送后一次性清空）
  screenshot: EdgeScreenshotApi;
}

// info Edge 嵌入会话运行态（发送额外承载 capabilities）
export interface EdgeYunaSessionApi
  extends Omit<YunaEmbeddedSessionApi, 'handleSend'> {
  // info 发送（结构化片段 + capabilities）
  handleSend: (
    text: string,
    modelId?: string,
    segments?: YunaPanelSendSegments,
    capabilities?: Record<string, unknown>,
  ) => Promise<void>;
  // info 自动审批是否生效（诊断用）
  autoApproveActive: boolean;
  // info 当前发送未支持的 capabilities 字段
  unsupportedCapabilities: readonly string[];
}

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
