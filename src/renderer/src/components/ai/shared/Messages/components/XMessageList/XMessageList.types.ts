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
  // ========== Task 1: XBubbleFooter 增强 ==========
  // info 导出回调 — 导出消息到文件
  onExport?: (message: YuanUIMessage) => void;
  // info 有用/无用回调 — 点赞/取消点赞
  onLike?: (message: YuanUIMessage) => void;
  // info 分割回调 — 分割消息
  onSplit?: (message: YuanUIMessage) => void;
  // info 暂停回调 — 停止当前生成
  onPause?: (message: YuanUIMessage) => void;
  // info 模型选择回调 — 切换模型
  onModelSelect?: (message: YuanUIMessage) => void;
  // ========== Task 2: MultiSelectActionBar 增强 ==========
  // info 保存选中消息回调
  onSaveSelected?: () => void;
  // info 复制选中消息回调
  onCopySelected?: () => void;
  // ========== Task 4: MessageListLoading 骨架屏 ==========
  // info 是否初始加载中（显示骨架屏）
  isLoading?: boolean;
  // ========== Task 8: MessageAnchorLine 锚点线 ==========
  // info 当前活跃消息 ID（用于锚点线高亮）
  activeAnchorId?: string | null;
  // info 锚点消息点击跳转回调
  onAnchorNavigate?: (messageId: string) => void;
  // ========== Task 9: CompactionAnchorBlock 压缩锚点 ==========
  // info 上下文压缩锚点标签（非空时在消息列表顶部渲染压缩锚点分隔线）
  compactionAnchorLabel?: string;
  // ========== Task 10: MessageNavigation 浮动导航 ==========
  // info 启用消息浮动导航面板
  showMessageNavigation?: boolean;
  // info 消息导航滚动到顶回调
  onNavScrollToTop?: () => void;
  // info 消息导航滚动到底回调
  onNavScrollToBottom?: () => void;
  // info 消息导航点击跳转回调
  onNavNavigate?: (messageId: string) => void;
}
