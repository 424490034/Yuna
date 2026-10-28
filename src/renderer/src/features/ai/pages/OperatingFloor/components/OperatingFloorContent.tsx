// info OperatingFloor 主体：作用域内装配两列布局、聊天数据与侧栏状态
import React, { useCallback, useMemo } from 'react';
import styled from 'styled-components';
import {
  AppShellProviders,
  installPlatformYunaShell,
  useI18n,
  useWorkspaceManager,
} from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import { useYunaShellProviders } from '../../../yunaPanel/useYunaShellProviders';
import { Color } from '../../../../../styles/Color';
import type { Theme } from '../../../../../consts/theme';
import type { OperatingFloorYunaShell } from '../types';
import { useOperatingFloorChat } from '../hooks/useOperatingFloorChat';
import { useOperatingFloorKnowledgeBases } from '../hooks/useOperatingFloorKnowledgeBases';
import { useOperatingFloorSidebar } from '../hooks/useOperatingFloorSidebar';
import { useOperatingFloorThreadActions } from '../hooks/useOperatingFloorThreadActions';
import { useOperatingFloorWebSearch } from '../hooks/useOperatingFloorWebSearch';
import { normalizeWorkspaceKey } from '../utils/workspaceGroups';
import { OperatingFloorCenter } from './OperatingFloorCenter';
import { OperatingFloorSidebar } from './OperatingFloorSidebar';

// info 两列布局：左侧项目/线程，右侧对话
const Layout = styled.div`
  display: flex;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background: ${Color.LayoutBackground};
`;

// info 侧栏分栏线
const SidebarColumn = styled.div`
  display: flex;
  height: 100%;
  min-height: 0;
  border-right: 1px solid ${Color.BorderColor};
`;

// info 中心列容器
const CenterColumn = styled.div`
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
`;

// info 主体属性
export interface OperatingFloorContentProps {
  // info 当前主应用主题
  theme: Theme;
}

// info 解析平台壳（安装幂等）
function resolveShell(): OperatingFloorYunaShell | undefined {
  if (typeof window === 'undefined') {
    return undefined;
  }
  installPlatformYunaShell();
  return window.yunaShell;
}

// info 主体实现
export const OperatingFloorContent: React.FC<OperatingFloorContentProps> = ({ theme }) => {
  // info yuna 真实翻译函数
  const { t } = useI18n();
  // info 平台壳
  const shell = useMemo(resolveShell, []);
  // info 工作区状态：当前项目与最近项目
  const workspaceManager = useWorkspaceManager(shell);
  const workspaceRoot = workspaceManager.workspace ?? null;
  // info 知识库受控选择（跨轮保留）
  const knowledgeBases = useOperatingFloorKnowledgeBases(false);
  // info 按轮联网开关
  const { webSearch, setWebSearch } = useOperatingFloorWebSearch();
  // info 嵌入会话：线程 + 流式 + 审批，发送透传知识库与联网
  const chatState = useOperatingFloorChat({
    t,
    shell,
    workspaceRoot: workspaceRoot ?? undefined,
    selectedKnowledgeBaseIds: knowledgeBases.selectedIds,
    webSearch,
  });
  // info 线程动作：新建/切换/重命名/删除
  const threadActions = useOperatingFloorThreadActions({
    shell,
    threadsApi: chatState.threadsApi,
    workspaceRoot,
  });

  // info 项目挂载成功：重载线程域并刷新列表
  const handleWorkspaceOpened = useCallback(
    async (path: string) => {
      const threads = chatState.threadsApi.threads;
      threads.resetThreadState({ keepSidebarThreads: true });
      workspaceManager.setWorkspace(path);
      await threads.refreshThreads();
    },
    [chatState.threadsApi.threads, workspaceManager],
  );

  // info 跨项目线程操作：先挂载目标工作区再执行
  const handleSwitchWorkspace = useCallback(
    async (path: string): Promise<boolean> => {
      if (
        workspaceRoot &&
        normalizeWorkspaceKey(path) === normalizeWorkspaceKey(workspaceRoot)
      ) {
        return true;
      }
      if (!shell) {
        return false;
      }
      try {
        const opened = (await shell.invoke('workspace:openPath', path)) as {
          ok?: boolean;
          path?: string;
        };
        if (!opened?.ok) {
          return false;
        }
        await handleWorkspaceOpened(opened.path ?? path);
        return true;
      } catch {
        return false;
      }
    },
    [handleWorkspaceOpened, shell, workspaceRoot],
  );

  // info 左侧栏：项目分组 + 线程行 + 工作区菜单
  const { sidebarProps, workspaceActions } = useOperatingFloorSidebar({
    shell,
    t,
    threadsApi: chatState.threadsApi,
    threadActions,
    workspaceManager,
    workspaceRoot,
    native: chatState.native,
    onWorkspaceOpened: handleWorkspaceOpened,
    onSwitchWorkspace: handleSwitchWorkspace,
  });

  // info 当前线程标题（空标题回落未命名）
  const currentThreadTitle = useMemo(() => {
    const currentId = chatState.threadsApi.threads.currentId;
    const current = chatState.threadsApi.threads.threads.find(
      (thread) => thread.id === currentId,
    );
    return current?.title.trim() || t('app.threadUntitled');
  }, [chatState.threadsApi.threads.currentId, chatState.threadsApi.threads.threads, t]);

  // info 在文件管理器中打开当前项目
  const handleOpenWorkspaceFolder = useCallback(
    (path: string) => {
      void shell?.invoke('shell:revealAbsolutePath', path);
    },
    [shell],
  );

  // info 面板所需真实壳上下文
  const shellProviders = useYunaShellProviders({
    theme,
    workspacePath: workspaceRoot ?? undefined,
  });

  return (
    <AppShellProviders {...shellProviders}>
      <Layout data-testid="operating-floor-layout">
        <SidebarColumn>
          <OperatingFloorSidebar sidebarProps={sidebarProps} workspaceActions={workspaceActions} />
        </SidebarColumn>
        <CenterColumn>
          <OperatingFloorCenter
            t={t}
            chat={chatState.source}
            native={chatState.native}
            workspacePath={workspaceRoot}
            currentThreadTitle={currentThreadTitle}
            knowledgeBases={knowledgeBases}
            webSearch={webSearch}
            onWebSearchChange={setWebSearch}
            onOpenWorkspaceFolder={handleOpenWorkspaceFolder}
          />
        </CenterColumn>
      </Layout>
    </AppShellProviders>
  );
};
