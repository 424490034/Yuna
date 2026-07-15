// info XMessageList 类型定义 — 消息虚拟列表组件 Props
import type { YuanUIMessage } from '../../../types/message';
import type { MessagesPlaceholderConfig } from '../../types';
import type { XBubbleExtraAction } from '../XBubble/XBubble.types';

// info XMessageList 组件 Props
export interface XMessageListProps {
  // info 消息列表
  messages: YuanUIMessage[];
  // info 是否流式中
  isStreaming: boolean;
  // info 话题 ID（用于滚动位置记忆）
  topicId: string;
  // info 加载更多旧消息回调
  loadOlder: () => void;
  // info 是否有更多旧消息
  hasOlder: boolean;
  // info 空状态欢迎页配置（可选）
  placeholder?: MessagesPlaceholderConfig;
  // info 点击 prompt 回调
  onPromptClick?: (text: string) => void;
  // info 外部自定义操作项
  extraActions?: XBubbleExtraAction[];
  // info 复制回调
  onCopy?: (message: YuanUIMessage) => void;
  // info 重新生成回调
  onRegenerate?: (message: YuanUIMessage) => void;
  // info 翻译回调
  onTranslate?: (message: YuanUIMessage) => void;
  // info 编辑回调（进入编辑模式）
  onEdit?: (message: YuanUIMessage) => void;
  // info 删除回调
  onDelete?: (message: YuanUIMessage) => void;
  // info 自定义操作项点击回调 — 透传到 XBubble
  onCustomAction?: (actionKey: string, message: YuanUIMessage) => void;
  // info 编辑保存回调
  onSaveEdit?: (messageId: string, content: string) => Promise<void>;
  // info 编辑保存并重发回调
  onResendEdit?: (messageId: string, content: string) => Promise<void>;
}

