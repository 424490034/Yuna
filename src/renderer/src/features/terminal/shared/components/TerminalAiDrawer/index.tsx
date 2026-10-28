// info 终端 AI 抽屉 — 共享 ResizableAiDrawer 壳 + yuna AgentChatPanel 终端适配
// info 会话数据由 TerminalPanel 内的 yuna threads/chat:send 自行管理，抽屉仅透传终端上下文
import type { JSX } from 'react';
import { ResizableAiDrawer } from '../../../../../components/ai/shared/ResizableAiDrawer';
import { useUserThemeContext } from '../../../../../providers/userThemeConfig';
import { TerminalPanel } from './adapters/TerminalPanel';
import type { TerminalAiMode } from './adapters/TerminalModeSelect';

// info 抽屉宽度本地持久化 key（同一用户的所有终端共享）
const DRAWER_WIDTH_STORAGE_KEY = 'terminal-ai-drawer-width';

// info 抽屉 Props（与既有调用方保持兼容）
interface TerminalAiDrawerProps {
  // info 抽屉可见性
  visible: boolean;
  // info 当前终端工作目录
  workspacePath?: string;
  // info 当前终端标题
  terminalTitle?: string;
  // info 当前终端会话标识（featureContext.sessionKey）
  terminalSessionKey?: string;
  // info 读取当前终端输出快照（featureContext.terminalSnapshot）
  getTerminalSnapshot?: () => string | undefined;
  // info 工作模式（resident 常驻 / claude Claude Code / opencode OpenCode）
  mode?: TerminalAiMode;
  // info 模式切换回调
  onModeChange?: (mode: TerminalAiMode) => void;
  // info 关闭面板回调
  onClose?: () => void;
}

// info 终端 AI 抽屉：仅保留壳，会话与流式全部交给 TerminalPanel 内的 yuna 链路
export function TerminalAiDrawer(props: TerminalAiDrawerProps): JSX.Element {
  const {
    visible,
    workspacePath,
    terminalTitle,
    terminalSessionKey,
    getTerminalSnapshot,
    mode,
    onModeChange,
    onClose,
  } = props;
  // info 主应用主题：抽屉壳底色跟随面板主题
  const { theme } = useUserThemeContext();

  return (
    <ResizableAiDrawer
      storageKey={DRAWER_WIDTH_STORAGE_KEY}
      visible={visible}
      featureLabel="TerminalAiDrawer"
      theme={theme}
    >
      <TerminalPanel
        visible={visible}
        mode={mode}
        onModeChange={onModeChange}
        onClose={onClose}
        terminalTitle={terminalTitle}
        workspacePath={workspacePath}
        terminalSessionKey={terminalSessionKey}
        getTerminalSnapshot={getTerminalSnapshot}
      />
    </ResizableAiDrawer>
  );
}
