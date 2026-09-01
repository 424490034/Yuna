// info 终端 AI 抽屉 — UnifiedAiChatPanel 的终端适配层
// info refactor-edge-agent-shared-base：抽屉壳（拖宽/宽度记忆/错误边界）迁移至共享 ResizableAiDrawer
import { useMemo, type JSX } from 'react';
import { Select } from 'antd';
import {
  UnifiedAiChatPanel,
  type FeatureSlots,
} from '../../../../../components/ai/shared/UnifiedAiChatPanel';
import { AiSharedThemeProvider } from '../../../../../components/ai/shared/providers/AiSharedThemeProvider';
import { XProviderWrapper } from '../../../../../components/ai/shared/providers/XProviderWrapper';
import { ResizableAiDrawer } from '../../../../../components/ai/shared/ResizableAiDrawer';
import { useModelSelection } from '../../../../openclaw/hooks/useModelSelection';
import { TERMINAL_QUICK_ACTIONS } from '../../consts/terminalPrompts';
import type { UseAiChatResult } from '../../../../../components/ai/shared/hooks/useAiChat';
import type { FileUIPart } from '../../../../../components/ai/shared/Messages/Inputbar/types';

// info 工作模式类型
type TerminalAiMode = 'resident' | 'claude' | 'opencode';

// info 模式选项配置
const MODE_OPTIONS: Array<{ label: string; value: TerminalAiMode }> = [
  { label: '常规', value: 'resident' },
  { label: 'Claude', value: 'claude' },
  { label: 'OpenCode', value: 'opencode' },
];

const TERMINAL_PROMPT_ITEMS = [TERMINAL_QUICK_ACTIONS];

// info 抽屉宽度本地持久化 key（同一用户的所有终端共享）
const DRAWER_WIDTH_STORAGE_KEY = 'terminal-ai-drawer-width';

interface TerminalAiDrawerProps {
  visible: boolean;
  chat: UseAiChatResult;
  conversationSessions: import('./hooks/useTerminalConversationSessions').TerminalConversationSessions;
  // info 自定义发送（首问自动建会），透传给 UnifiedAiChatPanel
  customSendMessage?: (
    message: string,
    modelId?: string,
    files?: FileUIPart[],
  ) => void;
  workspacePath?: string;
  terminalTitle?: string;
  // info 工作模式（resident 常驻 / claude Claude Code / opencode OpenCode）
  mode?: TerminalAiMode;
  // info 模式切换回调
  onModeChange?: (mode: TerminalAiMode) => void;
  // info 关闭面板回调
  onClose?: () => void;
}

export function TerminalAiDrawer(props: TerminalAiDrawerProps): JSX.Element {
  const {
    visible,
    chat,
    conversationSessions,
    customSendMessage,
    terminalTitle,
    mode,
    onModeChange,
    onClose,
  } = props;

  const {
    modelMenuItems,
    selectedModelId,
    isVisionModel,
    handleModelChange: onMenuModelChange,
  } = useModelSelection();

  // info 将 antd MenuClickEventHandler 适配为 (modelId: string) => void
  const handleModelChange = useMemo(
    () => (modelId: string) => {
      onMenuModelChange({ key: modelId, keyPath: [modelId] } as never);
    },
    [onMenuModelChange],
  );

  // info 构建 senderPrefix：模式选择器（渲染在输入框模型选择器旁边）
  const featureSlots: FeatureSlots = {
    headerExtra: <></>,
    senderPrefix: onModeChange ? (
      <Select
        size="small"
        popupMatchSelectWidth={false}
        options={MODE_OPTIONS}
        value={mode ?? 'resident'}
        onChange={(val) => onModeChange(val as TerminalAiMode)}
        style={{ minWidth: 80 }}
      />
    ) : undefined,
  };

  return (
    <ResizableAiDrawer
      storageKey={DRAWER_WIDTH_STORAGE_KEY}
      visible={visible}
      featureLabel="TerminalAiDrawer"
    >
      <AiSharedThemeProvider>
        <XProviderWrapper>
          <UnifiedAiChatPanel
            featureType="terminal"
            featureSlots={featureSlots}
            chat={chat}
            conversationSessions={conversationSessions}
            customSendMessage={customSendMessage}
            title={
              terminalTitle ? `${terminalTitle} AI 助手` : '终端 AI 助手'
            }
            welcomeTitle={
              terminalTitle ? `${terminalTitle} AI 助手` : '终端 AI 助手'
            }
            welcomeDescription="点击下方快捷操作，或直接输入问题开始对话"
            promptGroups={[
              {
                items: TERMINAL_PROMPT_ITEMS as unknown as never,
                className: 'terminal-ai-prompt',
              },
            ]}
            modelMenuItems={modelMenuItems}
            selectedModelId={selectedModelId}
            isVisionModel={isVisionModel}
            onModelChange={handleModelChange}
            onClose={onClose}
          />
        </XProviderWrapper>
      </AiSharedThemeProvider>
    </ResizableAiDrawer>
  );
}
