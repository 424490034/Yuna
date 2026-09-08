// info 壁纸 AI 抽屉 — UnifiedAiChatPanel 的壁纸适配层
// info refactor-edge-agent-shared-base：抽屉壳（拖宽/宽度记忆/错误边界）迁移至共享 ResizableAiDrawer
import { useCallback, type JSX } from 'react';
import {
  UnifiedAiChatPanel,
  type FeatureSlots,
} from '../../../../components/ai/shared/UnifiedAiChatPanel';
import type { PromptGroupConfig } from '../../../../components/ai/shared/AiChatPanel/types';
import { ResizableAiDrawer } from '../../../../components/ai/shared/ResizableAiDrawer';
import { AiSharedThemeProvider } from '../../../../components/ai/shared/providers/AiSharedThemeProvider';
import { useModelSelection } from '../../../openclaw/hooks/useModelSelection';
import { WALLPAPER_QUICK_ACTIONS } from './consts';
import type { UseAiChatResult } from '../../../../components/ai/shared/hooks/useAiChat';
import type { FileUIPart } from '../../../../components/ai/shared/Messages/Inputbar/types';
import type { WallpaperConversationSessions } from './hooks/useWallpaperConversationSessions';

// info 壁纸快捷操作分组（包成数组以匹配 promptGroups.items 结构）
const WALLPAPER_PROMPT_ITEMS = [WALLPAPER_QUICK_ACTIONS];

// info 抽屉宽度本地持久化 key（同一用户的所有壁纸抽屉共享）
const DRAWER_WIDTH_STORAGE_KEY = 'wallpaper-ai-drawer-width';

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

  // info 将 antd MenuClickEventHandler 适配为 (modelId: string) => void
  const handleModelChange = useCallback(
    (modelId: string) => {
      onMenuModelChange({ key: modelId, keyPath: [modelId] } as never);
    },
    [onMenuModelChange],
  );

  // info 壁纸场景无需 headerExtra / senderPrefix，featureSlots 传空对象
  const featureSlots: FeatureSlots = {};

  return (
    <ResizableAiDrawer
      storageKey={DRAWER_WIDTH_STORAGE_KEY}
      visible={visible}
      featureLabel="WallpaperAiDrawer"
    >
      {/* info 局部主题 Provider：注入 CSS 变量集并提供可用的 updateTheme（缺失时主题按钮为 no-op） */}
      <AiSharedThemeProvider>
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
      </AiSharedThemeProvider>
    </ResizableAiDrawer>
  );
}
