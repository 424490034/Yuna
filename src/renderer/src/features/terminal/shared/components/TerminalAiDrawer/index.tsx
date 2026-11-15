// info 终端 AI 抽屉 — 共享 ResizableAiDrawer 壳 + yuna 统一对话抽屉
// info 线程/会话数据由 TerminalPanel 内的 yuna threads 自管理，抽屉仅透传终端上下文
import type { JSX } from 'react';
import { ResizableAiDrawer } from '../../../../../components/ai/base/ResizableAiDrawer';
import { useAiDrawerTheme } from '../../../../../styles/aiShellTheme';
import { TerminalPanel } from './adapters/TerminalPanel';
import type { YunaFeatureWorkspaceKind } from '../../../../ai/yunaPanel/useYunaFeatureWorkspace';

// info 抽屉宽度本地持久化 key（同一用户的所有终端共享）
const DRAWER_WIDTH_STORAGE_KEY = 'terminal-ai-drawer-width';

// info 抽屉 Props（与既有调用方保持兼容）
interface TerminalAiDrawerProps {
  // info 抽屉可见性
  visible: boolean;
  // info 抽屉固定工作区类型（命令提示符 / 终端集成）
  workspaceKind: YunaFeatureWorkspaceKind;
  // info 当前终端工作目录
  workspacePath?: string;
  // info 当前终端会话标识（featureContext.sessionKey）
  terminalSessionKey?: string;
  // info 当前终端标签标题（featureContext.terminalTitle）
  terminalTitle?: string;
  // info 读取当前终端输出快照（featureContext.terminalSnapshot）
  getTerminalSnapshot?: () => string | undefined;
  // info 关闭面板回调
  onClose?: () => void;
}

// info 终端 AI 抽屉：仅保留壳，线程与流式全部交给 TerminalPanel 内的 yuna 链路
export function TerminalAiDrawer(props: TerminalAiDrawerProps): JSX.Element {
  const {
    visible,
    workspaceKind,
    workspacePath,
    terminalSessionKey,
    terminalTitle,
    getTerminalSnapshot,
    onClose,
  } = props;
  // 对话抽屉跟随应用明暗主题
  const theme = useAiDrawerTheme();

  return (
    <ResizableAiDrawer
      storageKey={DRAWER_WIDTH_STORAGE_KEY}
      visible={visible}
      featureLabel="TerminalAiDrawer"
      theme={theme}
    >
      <TerminalPanel
        visible={visible}
        onClose={onClose}
        workspaceKind={workspaceKind}
        workspacePath={workspacePath}
        terminalSessionKey={terminalSessionKey}
        terminalTitle={terminalTitle}
        getTerminalSnapshot={getTerminalSnapshot}
      />
    </ResizableAiDrawer>
  );
}
