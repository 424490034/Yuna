// info 嵌入 AI 抽屉统一容器：与 IDE 编辑器右抽屉同一套 DOM 结构（Tab 栏 + editor-rail 面板）
import React from 'react';
import styled from 'styled-components';
import {
  AgentChatPanel,
  EditorChatRail,
} from '../panelEntry';
import type { EditorChatRailProps } from '../panelEntry';
import type { YunaPanelProps } from './types';

// info 容器：复用编辑器右栏样式类，撑满抽屉并保持纵向排列
const DockRoot = styled.aside`
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
`;

// info 组件属性
export interface EmbeddedChatDockProps {
  // info 对话 Tab 栏属性
  rail: EditorChatRailProps;
  // info 面板属性（含真实会话/模型/附件能力）
  panel: YunaPanelProps;
  // info 空态内容（欢迎区/快捷指令）
  aboveMessages?: React.ReactNode;
  // info 输入区前缀
  senderPrefix?: React.ReactNode;
  // info 面板头部右侧扩展
  headerExtra?: React.ReactNode;
  // info 输入区底部扩展（Edge 元素选择等入口）
  footer?: React.ReactNode;
}

// info 嵌入抽屉统一容器实现
export const EmbeddedChatDock: React.FC<EmbeddedChatDockProps> = ({
  rail,
  panel,
  aboveMessages,
  senderPrefix,
  headerExtra,
  footer,
}) => (
  <DockRoot
    className={`embedded-ai-dock ${panel.hasConversation ? 'is-chat' : 'is-empty'} ref-right ref-right--editor-chat ref-right--editor-shell ${
      panel.hasConversation ? 'ref-right--editor-chat--active' : ''
    }`}
  >
    <div className="ref-editor-chat-panel">
      <EditorChatRail {...rail} />
      <AgentChatPanel
        {...panel}
        layout="editor-rail"
        headerExtra={headerExtra}
        aboveMessages={aboveMessages}
        senderPrefix={senderPrefix}
        footer={footer}
      />
    </div>
  </DockRoot>
);
