import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { I18nProvider } from '../../../../../packages/ide/src/features/yuna/panelEntry';
import { usePetDesktopFocusThread } from '../../../../apis/ai/petDesktop';
import { Theme } from '../../../../consts/theme';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { Radius } from '../../../../styles/Radius';
import { YunaScope } from '../../../ai/yunaScope/YunaScope';
import { usePetTasks } from './hooks/usePetTasks';
import { TaskList } from './TaskList';

/** 详情列懒加载：详情含 markdown 渲染链路，仅在任务面板真正打开后才拉取 */
const TaskDetail = lazy(() =>
  import('./TaskDetail').then((mod) => ({ default: mod.TaskDetail })),
);

/** 面板尺寸（与主进程 PET_TASKS_PANEL 保持一致） */
const PANEL_WIDTH = 880;
const PANEL_HEIGHT = 560;

/** 面板外壳（主进程铺放坐标定位；no-drag 覆盖根容器继承；data-pet-hit 纳入穿透命中区） */
const PanelShell = styled.div<{ $x: number; $y: number }>`
  position: absolute;
  left: ${({ $x }) => $x}px;
  top: ${({ $y }) => $y}px;
  width: ${PANEL_WIDTH}px;
  height: ${PANEL_HEIGHT}px;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  padding: 14px 16px 16px;
  pointer-events: auto;
  border: 1px solid var(--void-border-soft);
  border-radius: var(--void-radius-lg);
  background: color-mix(in srgb, var(--void-bg-1) 96%, transparent);
  box-shadow: var(--shadow-floating);
  backdrop-filter: blur(18px) saturate(140%);
  z-index: 100;
  -webkit-app-region: no-drag;
`;

/** 面板头部 */
const PanelHeader = styled.div`
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 10px;
  padding-bottom: 10px;
  margin-bottom: 10px;
  border-bottom: 1px solid var(--void-border-soft);
`;

/** 面板标题 */
const PanelTitle = styled.span`
  color: var(--void-fg-0);
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.SemiBold};
`;

/** 运行中统计徽标 */
const RunningBadge = styled.span`
  padding: 2px 8px;
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Full};
  background: var(--void-accent-soft);
  color: var(--void-accent-cool);
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
`;

/** 头部右侧占位（把操作按钮推到末尾） */
const HeaderSpacer = styled.span`
  flex: 1 1 auto;
`;

/** 头部操作按钮 */
const HeaderButton = styled.button`
  padding: 4px 10px;
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Small};
  background: var(--surface-control-bg);
  color: var(--void-fg-1);
  font-size: ${FontSize.Small};
  cursor: pointer;

  &:hover:not(:disabled) {
    background: var(--surface-control-bg-hover);
    color: var(--void-fg-0);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

/** 头部错误提示 */
const HeaderError = styled.span`
  color: var(--void-status-danger);
  font-size: ${FontSize.XSmall};
`;

/** 主内容区（左列表 + 右详情） */
const PanelBody = styled.div`
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  overflow: hidden;
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Medium};
  background: color-mix(in srgb, var(--void-bg-0) 42%, transparent);
`;

/** 任务面板入参 */
export type TaskPanelProps = {
  /** 面板窗口内左上角坐标（主进程铺放推送） */
  x: number;
  /** 面板窗口内左上角坐标（主进程铺放推送） */
  y: number;
  /** 关闭面板 */
  onClose: () => void;
};

/** 桌宠任务面板（跨工作区会话列表 + 只读详情 + 打开 ide / 终止会话） */
export const TaskPanel: React.FC<TaskPanelProps> = ({ x, y, onClose }) => {
  /** 列表轮询 + 详情 + 终止控制器 */
  const tasks = usePetTasks(true);
  /** ide 跳转请求 */
  const [, fetchFocus] = usePetDesktopFocusThread();
  /** 打开 ide 进行中 */
  const [opening, setOpening] = useState(false);
  /** 打开 ide 错误 */
  const [openError, setOpenError] = useState<string | null>(null);
  /** 打开请求防重复 */
  const openingRef = useRef(false);

  /** 在 ide 中打开指定会话（显式按钮触发，面板保持打开） */
  const handleOpenIde = useCallback(
    (threadId: string): void => {
      if (openingRef.current) {
        return;
      }
      openingRef.current = true;
      setOpening(true);
      setOpenError(null);
      void fetchFocus({ data: { threadId } })
        .then((response) => {
          const result = response?.data;
          if (!result?.ok) {
            setOpenError(result?.error ?? '打开会话失败');
          }
        })
        .catch(() => {
          setOpenError('打开会话失败');
        })
        .finally(() => {
          openingRef.current = false;
          setOpening(false);
        });
    },
    [fetchFocus],
  );

  /** 手动刷新列表 */
  const handleRefresh = useCallback(() => {
    void tasks.refresh();
  }, [tasks]);

  /** 切换选中会话时清除上一个会话的打开失败提示 */
  useEffect(() => {
    setOpenError(null);
  }, [tasks.selectedThreadId]);

  return (
    <YunaScope theme={Theme.Dark}>
      <I18nProvider>
        <PanelShell $x={x} $y={y} data-pet-hit>
        <PanelHeader>
          <PanelTitle>任务列表</PanelTitle>
          {tasks.runningCount > 0 && (
            <RunningBadge>{tasks.runningCount} 个运行中</RunningBadge>
          )}
          {openError && <HeaderError>{openError}</HeaderError>}
          <HeaderSpacer />
          <HeaderButton type="button" disabled={tasks.listLoading} onClick={handleRefresh}>
            {tasks.listLoading ? '刷新中…' : '刷新'}
          </HeaderButton>
          <HeaderButton type="button" onClick={onClose}>
            关闭
          </HeaderButton>
        </PanelHeader>
        <PanelBody>
          <TaskList
            groups={tasks.groups}
            loading={tasks.listLoading}
            error={tasks.listError}
            selectedThreadId={tasks.selectedThreadId}
            onSelect={tasks.selectThread}
          />
          <Suspense fallback={null}>
            <TaskDetail
              key={tasks.selectedThreadId ?? 'empty'}
              thread={tasks.selectedThread}
              messages={tasks.messages}
              loading={tasks.messagesLoading}
              error={tasks.messagesError}
              aborting={tasks.abortingThreadId !== null}
              abortError={tasks.abortError}
              opening={opening}
              onOpenIde={handleOpenIde}
              onAbort={tasks.abortThread}
              onClearAbortError={tasks.clearAbortError}
            />
          </Suspense>
        </PanelBody>
        </PanelShell>
      </I18nProvider>
    </YunaScope>
  );
};
