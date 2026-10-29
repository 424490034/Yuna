// info 终端 AI 抽屉 — 共享 ResizableAiDrawer 壳 + yuna 统一对话抽屉
// info 线程/会话数据由 TerminalPanel 内的 yuna threads 自管理，抽屉仅透传终端上下文
import type { JSX } from 'react';
import { ResizableAiDrawer } from '../../../../../components/ai/base/ResizableAiDrawer';
import { AI_DRAWER_THEME } from '../../../../../styles/aiShellTheme';
import { TerminalPanel } from './adapters/TerminalPanel';

// info 抽屉宽度本地持久化 key（同一用户的所有终端共享）
const DRAWER_WIDTH_STORAGE_KEY = 'terminal-ai-drawer-width';

// info 抽屉 Props（与既有调用方保持兼容）
interface TerminalAiDrawerProps {
  // info 抽屉可见性
  visible: boolean;
  // info 当前终端工作目录
  workspacePath?: string;
  // info 当前终端会话标识（featureContext.sessionKey）
  terminalSessionKey?: string;
  // info 读取当前终端输出快照（featureContext.terminalSnapshot）
  getTerminalSnapshot?: () => string | undefined;
  // info 关闭面板回调
  onClose?: () => void;
}

// info 终端 AI 抽屉：仅保留壳，线程与流式全部交给 TerminalPanel 内的 yuna 链路
export function TerminalAiDrawer(props: TerminalAiDrawerProps): JSX.Element {
  const { visible, workspacePath, terminalSessionKey, getTerminalSnapshot, onClose } = props;
  // info 抽屉固定深色主题：与 IDE 编辑器右抽屉一致

  return (
    <ResizableAiDrawer
      storageKey={DRAWER_WIDTH_STORAGE_KEY}
      visible={visible}
      featureLabel="TerminalAiDrawer"
      theme={AI_DRAWER_THEME}
    >
      <TerminalPanel
        visible={visible}
        onClose={onClose}
        workspacePath={workspacePath}
        terminalSessionKey={terminalSessionKey}
        getTerminalSnapshot={getTerminalSnapshot}
      />
    </ResizableAiDrawer>
  );
}
