// 终端 AI 抽屉面板：独立对话组件薄壳，宿主差异仅剩终端域上下文与空态 logo
import React, { useMemo } from 'react';
import styled from 'styled-components';
import { AgentChatWidget } from '../../../../../../../packages/agent-chat/src';
import type { AgentChatHostAdapter, AgentChatSlots } from '../../../../../../../packages/agent-chat/src';
import { buildTerminalFeatureEnvelope } from '../../../../../../../packages/agent-chat/src/runtime/terminalFeatureEnvelope';
import { useYunaFeatureWorkspace } from '../../../../../ai/yunaPanel/useYunaFeatureWorkspace';
import type { YunaFeatureWorkspaceKind } from '../../../../../ai/yunaPanel/useYunaFeatureWorkspace';
import { useContextProject } from '../../../../../ai/yunaPanel/useContextProject';
import { Theme } from '../../../../../../consts/theme';
import { useAiDrawerTheme } from '../../../../../../styles/aiShellTheme';
import { EmbeddedEmptyLogo } from '../../../../../ai/components/EmbeddedEmptyLogo';

// 面板根容器：撑满抽屉并纵向排列（作用域根由组件自持）
const PanelFrame = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;

  > .yuna-scope {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }
`;

// 终端面板属性（抽屉只传终端上下文，会话数据由组件自管理）
export interface TerminalPanelProps {
  // 抽屉可见性（收起时对辅助技术隐藏内容）
  visible: boolean;
  // 关闭面板回调
  onClose?: () => void;
  // 抽屉固定工作区类型（命令提示符 / 终端集成）
  workspaceKind: YunaFeatureWorkspaceKind;
  // 当前终端工作目录
  workspacePath?: string;
  // 当前终端会话标识（featureContext.sessionKey）
  terminalSessionKey?: string;
  // 当前终端标签标题（featureContext.terminalTitle）
  terminalTitle?: string;
  // 读取当前终端输出快照（取不到时返回空串/undefined）
  getTerminalSnapshot?: () => string | undefined;
}

// 终端面板：独立对话组件 + 终端域适配
export const TerminalPanel: React.FC<TerminalPanelProps> = ({
  visible,
  onClose,
  workspaceKind,
  workspacePath,
  terminalSessionKey,
  terminalTitle,
  getTerminalSnapshot,
}) => {
  // 主应用当前主题
  const theme = useAiDrawerTheme();
  // 抽屉固定工作区（线程/文件/知识库按此隔离）
  const featureWorkspace = useYunaFeatureWorkspace(workspaceKind);
  // 上下文项目：终端 cwd 仅用于 featureContext，不改变线程固定工作区
  const project = useContextProject({ kind: 'terminal', cwd: workspacePath, workspacePath });
  // 当前生效项目根
  const projectPath = project.projectPath ?? undefined;

  // 终端域适配器：逐轮发送时实时构造终端 feature 信封（cwd / 会话标识 / 标题 / 终端快照）
  const adapter = useMemo<AgentChatHostAdapter>(
    () => ({
      threadScope: () => {
        const envelope = buildTerminalFeatureEnvelope({
          mode: 'resident',
          cwd: projectPath,
          sessionKey: terminalSessionKey,
          terminalTitle,
          terminalSnapshot: getTerminalSnapshot?.(),
        });
        return { featureType: envelope.featureType, featureContext: { ...envelope.featureContext } };
      },
    }),
    [getTerminalSnapshot, projectPath, terminalSessionKey, terminalTitle],
  );

  // 插槽：空态仅一个居中 logo
  const slots = useMemo<AgentChatSlots>(() => ({ emptyState: <EmbeddedEmptyLogo /> }), []);

  return (
    <PanelFrame aria-hidden={!visible}>
      <AgentChatWidget
        workspace={featureWorkspace ?? null}
        surface="terminal"
        variant="compact"
        colorScheme={theme === Theme.Dark ? 'dark' : 'light'}
        adapter={adapter}
        slots={slots}
        onClose={onClose}
      />
    </PanelFrame>
  );
};
