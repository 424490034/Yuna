// info useWallpaperConversationSessions — 壁纸 AI 会话状态管理器
// info 统一 useConversationSessions 的 Wallpaper 特化薄封装
// info 开启 refreshAfterStream 选项，流结束后自动刷新会话列表以同步 title/messageCount

import { useConversationSessions } from '../../../../../components/ai/shared/hooks/useConversationSessions';
import type { UseAiChatResult } from '../../../../../components/ai/shared/hooks/useAiChat';

// info 壁纸会话管理者暴露接口（与 UseConversationSessions 结构一致）
export type WallpaperConversationSessions = ReturnType<typeof useConversationSessions>;

export function useWallpaperConversationSessions(
  chat: UseAiChatResult,
  onSessionChange?: (id: string) => void,
): WallpaperConversationSessions {
  return useConversationSessions('wallpaper', chat, {
    defaultTitle: '壁纸新会话',
    refreshAfterStream: true,
    onSessionChange,
  });
}
