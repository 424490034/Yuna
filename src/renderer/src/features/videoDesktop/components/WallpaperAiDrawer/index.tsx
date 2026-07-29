// info 壁纸 AI 抽屉 — UnifiedAiChatPanel 的壁纸适配层
import { Component, useCallback, useEffect, useRef, useState, type JSX } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import {
  UnifiedAiChatPanel,
  type FeatureSlots,
} from '../../../../components/ai/shared/UnifiedAiChatPanel';
import type { PromptGroupConfig } from '../../../../components/ai/shared/AiChatPanel/types';
import { useModelSelection } from '../../../openclaw/hooks/useModelSelection';
import {
  DrawerWrapper,
  DrawerContent,
  DrawerResizeHandle,
  DragOverlay,
  DEFAULT_DRAWER_WIDTH,
  MIN_DRAWER_WIDTH,
  MAX_DRAWER_WIDTH,
} from './styles';
import { WALLPAPER_QUICK_ACTIONS } from './consts';
import type { UseAiChatResult } from '../../../../components/ai/shared/hooks/useAiChat';
import type { FileUIPart } from '../../../../components/ai/shared/Messages/Inputbar/types';
import type { WallpaperConversationSessions } from './hooks/useWallpaperConversationSessions';
import { Storage } from '../../../../utils/storage';

// info 壁纸快捷操作分组（包成数组以匹配 promptGroups.items 结构）
const WALLPAPER_PROMPT_ITEMS = [WALLPAPER_QUICK_ACTIONS];

// info React 错误边界 — 捕获子组件渲染错误，防止整个抽屉白屏
// info 打包环境下 React 生产模式可能不显示错误到 DevTools
class DrawerErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; errorMessage: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, errorMessage: error.message };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    // info 打印到 console 便于排查
    console.error('[WallpaperAiDrawer] 渲染错误:', error.message, errorInfo.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            padding: 16,
            color: '#ff4d4f',
            fontSize: 13,
            fontFamily: 'monospace',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-all',
          }}
        >
          <strong>抽屉渲染错误:</strong>
          {'\n'}
          {this.state.errorMessage}
        </div>
      );
    }
    return this.props.children;
  }
}

// info 抽屉宽度本地持久化 key（同一用户的所有壁纸抽屉共享）
const DRAWER_WIDTH_STORAGE_KEY = 'wallpaper-ai-drawer-width';

// info 从 Storage 读取已保存的抽屉宽度（带回退兜底）
// info try-catch 保护：打包环境 localStorage 可能不可用
function loadSavedWidth(): number {
  try {
    const saved = Storage.get<number | undefined>(DRAWER_WIDTH_STORAGE_KEY);
    if (typeof saved !== 'number' || Number.isNaN(saved)) {
      return DEFAULT_DRAWER_WIDTH;
    }
    return Math.max(MIN_DRAWER_WIDTH, Math.min(MAX_DRAWER_WIDTH, saved));
  } catch {
    return DEFAULT_DRAWER_WIDTH;
  }
}

interface WallpaperAiDrawerProps {
  visible: boolean;
  chat: UseAiChatResult;
  conversationSessions: WallpaperConversationSessions;
  // info 自定义发送（首问自动建会），透传给 UnifiedAiChatPanel
  customSendMessage?: (message: string, modelId?: string, files?: FileUIPart[]) => void;
  // info 关闭面板回调
  onClose?: () => void;
}

export function WallpaperAiDrawer(props: WallpaperAiDrawerProps): JSX.Element {
  const { visible, chat, conversationSessions, customSendMessage, onClose } = props;

  const {
    modelMenuItems,
    selectedModelId,
    isVisionModel,
    handleModelChange: onMenuModelChange,
  } = useModelSelection();

  // info 抽屉宽度状态 — 初始值从 localStorage 读取
  const [panelWidth, setPanelWidth] = useState<number>(loadSavedWidth);
  // info 拖动状态 — 拖动中关闭过渡动画，让宽度实时跟随鼠标
  const [isDragging, setIsDragging] = useState(false);
  // info 拖动起始坐标 & 起始宽度（ref 避免闭包陈旧值）
  const dragStartXRef = useRef(0);
  const dragStartWidthRef = useRef(0);

  // info 将 antd MenuClickEventHandler 适配为 (modelId: string) => void
  const handleModelChange = useCallback(
    (modelId: string) => {
      onMenuModelChange({ key: modelId, keyPath: [modelId] } as never);
    },
    [onMenuModelChange],
  );

  // info 拖动开始 — 记录起始坐标和宽度，标记拖动状态
  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      setIsDragging(true);
      dragStartXRef.current = e.clientX;
      dragStartWidthRef.current = panelWidth;
    },
    [panelWidth],
  );

  // info 拖动过程 — 监听全局 mousemove/mouseup（一旦 isDragging 为 true 就挂载）
  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e: MouseEvent) => {
      // info 抽屉在右侧，鼠标向左拖动 → clientX 减小 → delta 为正 → 宽度增加
      const delta = dragStartXRef.current - e.clientX;
      const newWidth = dragStartWidthRef.current + delta;
      const clampedWidth = Math.max(
        MIN_DRAWER_WIDTH,
        Math.min(MAX_DRAWER_WIDTH, newWidth),
      );
      setPanelWidth(clampedWidth);
    };

    const handleMouseUp = () => {
      setIsDragging(false);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging]);

  // info 持久化抽屉宽度 — 仅在拖动结束（isDragging 由 true 转 false）时写入，避免首次渲染多余 IO
  const prevIsDraggingRef = useRef(false);
  useEffect(() => {
    if (prevIsDraggingRef.current && !isDragging) {
      Storage.set(DRAWER_WIDTH_STORAGE_KEY, panelWidth);
    }
    prevIsDraggingRef.current = isDragging;
  }, [panelWidth, isDragging]);

  // info 壁纸场景无需 headerExtra / senderPrefix，featureSlots 传空对象
  const featureSlots: FeatureSlots = {};

  return (
    <DrawerWrapper $visible={visible} $panelWidth={panelWidth} $isDragging={isDragging}>
      <DrawerErrorBoundary>
        {/* info 拖拽期间渲染全屏遮罩 — 阻止壁纸/webview 捕获鼠标事件 */}
        <DragOverlay $visible={isDragging} />
        <DrawerResizeHandle
          $visible={visible}
          $isDragging={isDragging}
          onMouseDown={handleMouseDown}
          title="拖动调整 AI 面板宽度"
        >
          <span className="resize-grip" />
        </DrawerResizeHandle>
        <DrawerContent>
          <UnifiedAiChatPanel
            featureType="wallpaper"
            featureSlots={featureSlots}
            chat={chat}
            conversationSessions={conversationSessions}
            customSendMessage={customSendMessage}
            title="壁纸 AI 助手"
            welcomeTitle="壁纸 AI 助手"
            welcomeDescription="我可以帮你批量添加壁纸、切换壁纸、调整壁纸设置，直接输入需求开始对话"
            promptGroups={[
              {
                items: WALLPAPER_PROMPT_ITEMS as unknown as PromptGroupConfig['items'],
                className: 'wallpaper-ai-prompt',
              },
            ]}
            modelMenuItems={modelMenuItems}
            selectedModelId={selectedModelId}
            isVisionModel={isVisionModel}
            onModelChange={handleModelChange}
            onClose={onClose}
          />
        </DrawerContent>
      </DrawerErrorBoundary>
    </DrawerWrapper>
  );
}
