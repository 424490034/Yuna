// 壁纸 AI 抽屉面板：独立对话组件薄壳，宿主差异仅剩壁纸域上下文与空态 logo
import React, { useMemo } from 'react';
import styled from 'styled-components';
import { AgentChatWidget } from '../../../../../../packages/agent-chat/src';
import type { AgentChatHostAdapter, AgentChatSlots } from '../../../../../../packages/agent-chat/src';
import { useYunaFeatureWorkspace } from '../../../../ai/yunaPanel/useYunaFeatureWorkspace';
import { Theme } from '../../../../../consts/theme';
import { useAiDrawerTheme } from '../../../../../styles/aiShellTheme';
import { EmbeddedEmptyLogo } from '../../../../ai/components/EmbeddedEmptyLogo';
import { buildWallpaperFeatureEnvelope, readWallpaperQuickActions } from '../wallpaperFeatureEnvelope';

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

// 壁纸面板属性（抽屉只传可见性与关闭回调，会话数据由组件自管理）
export interface WallpaperPanelProps {
  // 抽屉可见性（收起时对辅助技术隐藏内容）
  visible: boolean;
  // 已配置的壁纸项目目录（缺省时回落到当前工作区）
  workspacePath?: string;
  // 关闭面板回调（由对话 Tab 栏的关闭按钮触发）
  onClose?: () => void;
}

// 壁纸面板：独立对话组件 + 壁纸域适配
export const WallpaperPanel: React.FC<WallpaperPanelProps> = ({ visible, onClose }) => {
  // 主应用当前主题
  const theme = useAiDrawerTheme();
  // 抽屉固定工作区（线程/文件/知识库按此隔离）
  const featureWorkspace = useYunaFeatureWorkspace('wallpaper');

  // 壁纸域适配器：逐轮发送时实时构造壁纸 feature 信封（快捷动作上下文）
  const adapter = useMemo<AgentChatHostAdapter>(
    () => ({
      threadScope: () => {
        const envelope = buildWallpaperFeatureEnvelope({ quickActions: readWallpaperQuickActions() });
        return {
          featureType: envelope.featureType,
          featureContext: envelope.featureContext ? { ...envelope.featureContext } : undefined,
        };
      },
    }),
    [],
  );

  // 插槽：空态仅一个居中 logo
  const slots = useMemo<AgentChatSlots>(() => ({ emptyState: <EmbeddedEmptyLogo /> }), []);

  return (
    <PanelFrame aria-hidden={!visible}>
      <AgentChatWidget
        workspace={featureWorkspace ?? null}
        surface="sidebar"
        variant="compact"
        colorScheme={theme === Theme.Dark ? 'dark' : 'light'}
        adapter={adapter}
        slots={slots}
        panelLabel="壁纸面板"
        onClose={onClose}
      />
    </PanelFrame>
  );
};

