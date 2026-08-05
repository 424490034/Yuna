import React, { useCallback, useRef, useState } from 'react';
import { useDesktopMenuConfigContext } from '../providers/useMenuConfig';
import { Content } from './Content';
import styled from 'styled-components';
import { DesktopToolBar } from './DesktopToolBar';
import { DesktopHiddenToolBar } from '../consts/desktopMenu';
import { DesktopMediaConfigProvider } from '../providers/useMediaConfig';
import { DesktopGlobalQueryConfigProvider } from '../providers/useGlobalQueryConfig';
import { useAiChat } from '../../../components/ai/shared/hooks/useAiChat';
import { useEnsureActiveSessionSend } from '../../../components/ai/shared/hooks/useEnsureActiveSessionSend';
import { fetchWallpaperAiStream } from '../../../apis/aiRuntime/wallpaper';
import type { WallpaperChatRequest } from '../../../apis/aiRuntime/wallpaperStream';
import type { FileUIPart } from '../../../components/ai/shared/Messages/Inputbar/types';
import {
  WallpaperAiDrawer,
} from '../components/WallpaperAiDrawer';
import { useWallpaperConversationSessions } from '../components/WallpaperAiDrawer/hooks/useWallpaperConversationSessions';

export const Body = () => {
  const { desktopApp, desktopMenuKey } = useDesktopMenuConfigContext();

  // info AI 面板可见状态
  const [aiPanelVisible, setAiPanelVisible] = useState(false);

  // info 会话内存槽位 Key（由会话管理器驱动切换，确保新建/切换会话时 useAiChat 使用独立 storeKey）
  const [sessionKey, setSessionKey] = useState('default');

  // info 切换 AI 面板展开/收起
  const handleAiPanelToggle = useCallback(() => {
    setAiPanelVisible((prev) => !prev);
  }, []);

  // info 关闭 AI 面板
  const handleAiPanelClose = useCallback(() => {
    setAiPanelVisible(false);
  }, []);

  // info AI 面板状态管理 — 使用共享 useAiChat
  // info sessionKey 从状态动态读取，当会话切换或新建时由 onSessionChange 驱动 setSessionKey 切换 storeKey
  const activeSessionIdRef = useRef<string>('default');
  // info buildParams 用 useCallback 稳定身份，避免 sendMessage 每渲染重建
  const buildParams = useCallback(
    (message: string, modelId?: string, files?: FileUIPart[], capabilities?: Record<string, unknown>): WallpaperChatRequest => ({
      message,
      conversationId: activeSessionIdRef.current,
      modelId,
      stream: true,
      ...(files?.length ? { files } : {}),
      ...(capabilities?.permissionMode ? { permissionMode: capabilities.permissionMode as 'default' | 'plan' } : {}),
      // info 分支消息父锚点 ID（regenerate/resend 时使用）
      ...(capabilities?.parentAnchorId ? { parentAnchorId: capabilities.parentAnchorId as string } : {}),
      // info 透传知识库 ID 列表和实体引用
      ...(capabilities?.knowledgeBaseIds ? { knowledgeBaseIds: capabilities.knowledgeBaseIds as number[] } : {}),
      ...(capabilities?.references ? { references: capabilities.references as { id: string; promptText: string }[] } : {}),
      // info 透传网络搜索开关
      ...(capabilities?.webSearch ? { webSearch: capabilities.webSearch as boolean } : {}),
    }),
    [],
  );
  const wallpaperChat = useAiChat({
    // info featureType='wallpaper'：按 Agent 隔离共享 hook 的模块级会话内存态
    featureType: 'wallpaper',
    sessionKey,
    apiCall: fetchWallpaperAiStream,
    buildParams,
  });

  // info 壁纸 AI 会话状态管理器（featureType='wallpaper'，协调 activeSessionId + 历史切换）
  const conversationSessions = useWallpaperConversationSessions(wallpaperChat, (id) => {
    setSessionKey(id);
  });
  activeSessionIdRef.current = conversationSessions.activeSessionId ?? '';

  // info 统一首问自动建会 + 发送包装（公共 hook，避免重复实现）
  const { handleSendMessage } = useEnsureActiveSessionSend({
    chat: wallpaperChat,
    conversationSessions,
    activeSessionIdRef,
  });

  return (
    <Wrapper>
      {!desktopApp.hide && (
        <DesktopGlobalQueryConfigProvider>
          {DesktopHiddenToolBar.indexOf(desktopMenuKey) === -1 && (
            <DesktopToolBar
              appid={desktopApp.icon + 'App'}
              aiPanelVisible={aiPanelVisible}
              onAiPanelToggle={handleAiPanelToggle}
            />
          )}

          <ContentRow>
            {desktopApp.action && (
              <DesktopMediaConfigProvider>
                <Content action={desktopApp.action} />
              </DesktopMediaConfigProvider>
            )}

            {/* info 壁纸 AI 抽屉 — 与 Content 并排，展开时占据右侧宽度 */}
            <WallpaperAiDrawer
              visible={aiPanelVisible}
              chat={wallpaperChat}
              conversationSessions={conversationSessions}
              customSendMessage={handleSendMessage}
              onClose={handleAiPanelClose}
            />
          </ContentRow>
        </DesktopGlobalQueryConfigProvider>
      )}
    </Wrapper>
  );
};

// info 内容行容器 — Content 与 AI 抽屉水平并排
const ContentRow = styled.div`
  display: flex;
  width: 100%;
  flex: 1;
  min-height: 0;
  overflow: hidden;
`;

const Wrapper = styled.div`
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
`;
