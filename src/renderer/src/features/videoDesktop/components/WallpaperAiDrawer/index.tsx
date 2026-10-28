// info 壁纸 AI 抽屉 — 共享 ResizableAiDrawer 壳 + yuna AgentChatPanel 壁纸适配
// info 会话数据由 WallpaperPanel 内的 yuna threads/chat:send 自行管理，抽屉仅保留壳与关闭回调
import type { JSX } from 'react';
import { ResizableAiDrawer } from '../../../../components/ai/shared/ResizableAiDrawer';
import { useUserThemeContext } from '../../../../providers/userThemeConfig';
import { WallpaperPanel } from './adapters/WallpaperPanel';

// info 抽屉宽度本地持久化 key（同一用户的所有壁纸抽屉共享）
const DRAWER_WIDTH_STORAGE_KEY = 'wallpaper-ai-drawer-width';

// info 抽屉 Props（与既有调用方保持兼容）
interface WallpaperAiDrawerProps {
  // info 抽屉可见性
  visible: boolean;
  // info 已配置的壁纸项目目录
  workspacePath?: string;
  // info 关闭面板回调
  onClose?: () => void;
}

// info 壁纸 AI 抽屉：仅保留壳，发送/流式/历史全部交给 WallpaperPanel 内的 yuna 链路
export function WallpaperAiDrawer(props: WallpaperAiDrawerProps): JSX.Element {
  const { visible, workspacePath, onClose } = props;
  // info 主应用主题：抽屉壳底色跟随面板主题
  const { theme } = useUserThemeContext();

  return (
    <ResizableAiDrawer
      storageKey={DRAWER_WIDTH_STORAGE_KEY}
      visible={visible}
      featureLabel="WallpaperAiDrawer"
      theme={theme}
    >
      <WallpaperPanel visible={visible} workspacePath={workspacePath} onClose={onClose} />
    </ResizableAiDrawer>
  );
}
